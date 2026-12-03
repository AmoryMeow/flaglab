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

const problem = { schema: { $ref: '#/components/schemas/Problem' } };

describe('the projects API in the OpenAPI document', () => {
  it('describes creating a project, with its request, response and 409', () => {
    const post = doc.paths['/api/v1/projects']?.post;
    expect(post?.requestBody).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateProject' } } },
    });
    expect(post?.responses['201']).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Project' } } },
    });
    expect(post?.responses['409']).toMatchObject({
      content: { 'application/problem+json': problem },
    });
  });

  it('describes reading projects and environments, with their 404', () => {
    expect(doc.paths['/api/v1/projects']?.get?.responses['200']).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/ProjectList' } } },
    });
    for (const [path, list] of [
      ['/api/v1/projects/{key}', 'Project'],
      ['/api/v1/projects/{key}/environments', 'EnvironmentList'],
    ] as const) {
      const responses = doc.paths[path]?.get?.responses;
      expect(responses?.['200']).toMatchObject({
        content: { 'application/json': { schema: { $ref: `#/components/schemas/${list}` } } },
      });
      expect(responses?.['404']).toMatchObject({
        content: { 'application/problem+json': problem },
      });
    }
  });

  it('lists the reserved project keys, which JSON Schema cannot express', () => {
    expect(doc.components?.schemas?.['ProjectKey']).toMatchObject({
      description: expect.stringContaining('settings'),
    });
  });
});
