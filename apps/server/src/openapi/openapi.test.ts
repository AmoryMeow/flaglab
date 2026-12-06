import { Body, Controller, Module, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createZodDto } from 'nestjs-zod';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApp } from '#src/app.js';
import { buildOpenApiDocument, OPERATION_METHODS } from '#src/openapi/openapi.js';
import { OpenApiDocument } from '#src/openapi/openapi-document.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { createTestApp } from '#src/testing/create-test-app.js';
import { stubTestEnv } from '#src/testing/test-env.js';

class ThingDto extends createZodDto(z.strictObject({ name: z.string().min(1) })) {}

@Controller('test/things')
class ThingsController {
  @Post()
  create(@Body() body: ThingDto): ThingDto {
    return body;
  }
}

@Module({ controllers: [ThingsController] })
class ThingsModule {}

let app: NestExpressApplication | undefined;
let base: string;
let logs: ReturnType<typeof captureLogs>;

beforeAll(async () => {
  stubTestEnv();
  logs = captureLogs();
  app = await createTestApp({ modules: [ThingsModule] });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

function running(): NestExpressApplication {
  if (app === undefined) {
    throw new Error('The app did not start');
  }
  return app;
}

const served = async (): Promise<unknown> => {
  const response = await fetch(`${base}/api/v1/openapi.json`);
  expect(response.status).toBe(200);
  return response.json();
};

describe('the OpenAPI document', () => {
  it('gives every operation a default Problem Details response', () => {
    const doc = buildOpenApiDocument(running());
    const operations = Object.entries(doc.paths).flatMap(([path, item]) =>
      OPERATION_METHODS.flatMap((method) => {
        const operation = item[method];
        return operation === undefined ? [] : [{ path, method, operation }];
      }),
    );
    expect(operations.length).toBeGreaterThan(10);
    for (const { path, method, operation } of operations) {
      expect({ path, method, default: operation.responses['default'] }).toEqual({
        path,
        method,
        default: {
          description: expect.any(String),
          content: {
            'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } },
          },
        },
      });
    }
  });

  it('is built without a listening server', async () => {
    const idle = await createApp();
    try {
      expect(buildOpenApiDocument(idle)).toHaveProperty(['components', 'schemas', 'Problem']);
    } finally {
      await idle.close();
    }
  });

  it('is served under /api/v1 and logged like any request', async () => {
    const response = await fetch(`${base}/api/v1/openapi.json`, {
      headers: { 'x-request-id': 'openapi-1' },
    });
    expect(response.status).toBe(200);
    await vi.waitFor(() => {
      expect(logs.text()).toContain('openapi-1');
    });
  });

  it('describes a route from its Zod DTO', async () => {
    expect(await served()).toMatchObject({
      paths: {
        '/api/v1/test/things': {
          post: {
            requestBody: {
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ThingDto' } },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          ThingDto: { properties: { name: { type: 'string', minLength: 1 } }, required: ['name'] },
        },
      },
    });
  });

  it('leaves out the health endpoints and the document itself', async () => {
    const document = await served();
    expect(document).not.toHaveProperty(['paths', '/healthz']);
    expect(document).not.toHaveProperty(['paths', '/readyz']);
    expect(document).not.toHaveProperty(['paths', '/api/v1/openapi.json']);
  });

  it('describes Problem Details and warns that codes grow', async () => {
    const document = await served();
    expect(document).toMatchObject({
      components: {
        schemas: {
          Problem: {
            required: ['type', 'title', 'status', 'code', 'requestId'],
            properties: {
              errors: {
                type: 'array',
                items: { required: ['pointer', 'code', 'detail'] },
              },
            },
            description: expect.stringContaining('a client must handle a code it does not know'),
          },
        },
      },
    });
  });
});

describe('OpenApiDocument', () => {
  it('refuses to serve a document that was never built', () => {
    expect(() => new OpenApiDocument().get()).toThrow('not built');
  });
});
