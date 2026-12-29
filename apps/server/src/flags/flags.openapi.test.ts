import type { NestExpressApplication } from '@nestjs/platform-express';
import type { OpenAPIObject } from '@nestjs/swagger';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildOpenApiDocument } from '#src/openapi/openapi.js';
import { createTestApp } from '#src/testing/create-test-app.js';
import { stubTestEnv } from '#src/testing/test-env.js';

let app: NestExpressApplication | undefined;
let doc: OpenAPIObject;

beforeAll(async () => {
  stubTestEnv();
  app = await createTestApp();
  doc = buildOpenApiDocument(app);
});

afterAll(async () => {
  await app?.close();
  vi.unstubAllEnvs();
});

const problem = {
  content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
};
const flag = { content: { 'application/json': { schema: { $ref: '#/components/schemas/Flag' } } } };

describe('the flags API in the OpenAPI document', () => {
  it('describes creating a flag, with its request, response and errors', () => {
    const post = doc.paths['/api/v1/projects/{key}/flags']?.post;
    expect(post?.requestBody).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateFlag' } } },
    });
    expect(post?.responses['201']).toMatchObject(flag);
    for (const status of ['400', '404', '409']) {
      expect(post?.responses[status]).toMatchObject(problem);
    }
  });

  // The body is a union, so it has no DTO class in the parameter metadata; @ApiBody describes it.
  it('describes both kinds of flag in the request, closed to unknown fields, with their defaults', () => {
    expect(doc.components?.schemas?.['CreateFlag']).toMatchObject({
      oneOf: [
        {
          additionalProperties: false,
          properties: {
            type: { enum: ['boolean'] },
            offVariant: { default: 'false' },
            defaultOutcome: { default: { kind: 'variant', variant: 'true' } },
          },
          required: ['key', 'name', 'type'],
        },
        {
          additionalProperties: false,
          properties: { type: { enum: ['string'] } },
          required: ['key', 'name', 'type', 'variants', 'offVariant', 'defaultOutcome'],
        },
      ],
    });
  });

  it('describes reading a flag, with its 404', () => {
    const responses = doc.paths['/api/v1/projects/{key}/flags/{flag}']?.get?.responses;
    expect(responses?.['200']).toMatchObject(flag);
    expect(responses?.['404']).toMatchObject(problem);
  });

  it('describes type and source as open strings, not enums', () => {
    expect(doc.components?.schemas?.['Flag']).toMatchObject({
      properties: {
        type: { type: 'string', description: expect.stringContaining('New values may be added') },
        source: { type: 'string', description: expect.stringContaining('New values may be added') },
      },
    });
  });

  it('describes updating a flag, with its request, response and errors', () => {
    const operation = doc.paths['/api/v1/projects/{key}/flags/{flag}']?.patch;
    expect(operation?.requestBody).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateFlag' } } },
    });
    expect(operation?.responses['200']).toMatchObject(flag);
    for (const status of ['400', '404', '409']) {
      expect(operation?.responses[status]).toMatchObject(problem);
    }
    expect(doc.components?.schemas?.['UpdateFlag']).toMatchObject({
      additionalProperties: false,
      description: expect.stringContaining('null clears'),
    });
  });

  it('describes listing flags, with its query parameters, response and errors', () => {
    const operation = doc.paths['/api/v1/projects/{key}/flags']?.get;
    expect(
      operation?.parameters?.map((parameter) => 'name' in parameter && parameter.name),
    ).toEqual(expect.arrayContaining(['key', 'search', 'archived', 'source', 'limit', 'cursor']));
    expect(operation?.responses['200']).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/FlagList' } } },
    });
    for (const status of ['400', '404']) {
      expect(operation?.responses[status]).toMatchObject(problem);
    }
  });

  it.each([
    ['/environments/{environment}/enable', ['404', '409']],
    ['/environments/{environment}/disable', ['404', '409']],
    ['/kill', ['400', '404', '409']],
    ['/archive', ['404']],
    ['/unarchive', ['404']],
  ])('describes %s as a POST answering 200 with the flag, and its errors', (path, statuses) => {
    const operation = doc.paths[`/api/v1/projects/{key}/flags/{flag}${path}`]?.post;
    expect(operation?.responses['200']).toMatchObject(flag);
    expect(operation?.responses).not.toHaveProperty('201');
    for (const status of statuses) {
      expect(operation?.responses[status]).toMatchObject(problem);
    }
  });

  it('describes the kill request, closed to unknown fields', () => {
    const operation = doc.paths['/api/v1/projects/{key}/flags/{flag}/kill']?.post;
    expect(operation?.requestBody).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/KillFlag' } } },
    });
    expect(doc.components?.schemas?.['KillFlag']).toMatchObject({
      oneOf: [
        {
          additionalProperties: false,
          properties: { environments: { type: 'array', minItems: 1 } },
          required: ['environments'],
        },
        {
          additionalProperties: false,
          properties: { allEnvironments: { type: 'boolean', enum: [true] } },
          required: ['allEnvironments'],
        },
      ],
    });
  });

  it('describes saving the targeting, with its limits, response and errors', () => {
    const operation =
      doc.paths['/api/v1/projects/{key}/flags/{flag}/environments/{environment}/targeting']?.put;
    expect(operation?.requestBody).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/UpdateTargeting' } },
      },
    });
    expect(operation?.responses['200']).toMatchObject(flag);
    for (const status of ['400', '404', '409']) {
      expect(operation?.responses[status]).toMatchObject(problem);
    }
    expect(doc.components?.schemas?.['UpdateTargeting']).toMatchObject({
      additionalProperties: false,
      required: ['baseVersion', 'rules', 'defaultOutcome'],
      properties: { rules: { maxItems: 200 } },
    });
    expect(doc.components?.schemas?.['RuleRequest']).toMatchObject({
      additionalProperties: false,
      required: ['condition', 'outcome'],
      properties: { condition: { maxItems: 20 } },
    });
  });

  it('shows the rules of each environment in the flag', () => {
    expect(doc.components?.schemas?.['Flag']).toMatchObject({
      properties: {
        environments: { items: { required: expect.arrayContaining(['rules', 'version']) } },
      },
    });
  });

  it('describes the history of an environment, with its query, response and errors', () => {
    const operation =
      doc.paths['/api/v1/projects/{key}/flags/{flag}/environments/{environment}/versions']?.get;
    expect(
      operation?.parameters?.map((parameter) => 'name' in parameter && parameter.name),
    ).toEqual(expect.arrayContaining(['key', 'flag', 'environment', 'limit', 'cursor']));
    expect(operation?.responses['200']).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/FlagVersionList' } },
      },
    });
    for (const status of ['400', '404']) {
      expect(operation?.responses[status]).toMatchObject(problem);
    }
    expect(JSON.stringify(doc.components?.schemas?.['FlagVersionList'])).not.toContain('salt');
  });

  it('describes a rollback, with its request, response and errors', () => {
    const operation =
      doc.paths[
        '/api/v1/projects/{key}/flags/{flag}/environments/{environment}/versions/{version}/rollback'
      ]?.post;
    expect(operation?.requestBody).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Rollback' } } },
    });
    expect(operation?.responses['200']).toMatchObject(flag);
    for (const status of ['400', '404', '409']) {
      expect(operation?.responses[status]).toMatchObject(problem);
    }
  });

  it('describes reshuffling the salt as a POST answering 200 with the flag', () => {
    const operation = doc.paths['/api/v1/projects/{key}/flags/{flag}/reshuffle-salt']?.post;
    expect(operation?.responses['200']).toMatchObject(flag);
    for (const status of ['404', '409']) {
      expect(operation?.responses[status]).toMatchObject(problem);
    }
  });
});

describe('the SDK configuration in the OpenAPI document', () => {
  it('describes GET /api/v1/sdk/config with bearer authentication, its ETag, 304 and errors', () => {
    const operation = doc.paths['/api/v1/sdk/config']?.get;
    expect(operation?.security).toEqual([{ bearer: [] }]);
    expect(doc.components?.securitySchemes?.['bearer']).toMatchObject({
      type: 'http',
      scheme: 'bearer',
    });
    expect(operation?.responses['200']).toMatchObject({
      headers: { ETag: { schema: { type: 'string' } } },
      content: { 'application/json': { schema: { $ref: '#/components/schemas/SdkConfig' } } },
    });
    expect(operation?.responses).toHaveProperty('304');
    for (const status of ['401', '403']) {
      expect(operation?.responses[status]).toMatchObject(problem);
    }
    expect(doc.components?.schemas?.['SdkConfig']).toMatchObject({
      required: expect.arrayContaining(['formatVersion', 'revision', 'flags']),
    });
  });

  it('describes GET /api/v1/sdk/stream as server-sent events with its errors', () => {
    const operation = doc.paths['/api/v1/sdk/stream']?.get;
    expect(operation?.security).toEqual([{ bearer: [] }]);
    expect(operation?.responses['200']).toMatchObject({
      description: expect.stringContaining('`config` event'),
      content: { 'text/event-stream': { schema: { type: 'string' } } },
    });
    for (const status of ['401', '403', '503']) {
      expect(operation?.responses[status]).toMatchObject(problem);
    }
  });
});
