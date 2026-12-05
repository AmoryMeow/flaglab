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

const keys = '/api/v1/projects/{key}/environments/{environment}/api-keys';
const problem = {
  content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
};
const json = (schema: string): object => ({
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${schema}` } } },
});

describe('the API keys API in the OpenAPI document', () => {
  it('describes creating a key, with its request, response, 404 and 409', () => {
    const post = doc.paths[keys]?.post;
    expect(post?.requestBody).toMatchObject(json('CreateApiKey'));
    expect(post?.responses).toMatchObject({
      '201': json('CreatedApiKey'),
      '400': problem,
      '404': problem,
      '409': problem,
    });
  });

  it('describes listing and reading keys, with their 404', () => {
    expect(doc.paths[keys]?.get?.responses).toMatchObject({
      '200': json('ApiKeyList'),
      '404': problem,
    });
    expect(doc.paths[`${keys}/{id}`]?.get?.responses).toMatchObject({
      '200': json('ApiKey'),
      '404': problem,
    });
  });

  it('describes rotating and revoking a key', () => {
    expect(doc.paths[`${keys}/{id}/rotate`]?.post?.responses).toMatchObject({
      '201': json('CreatedApiKey'),
      '404': problem,
      '409': problem,
    });
    const revoke = doc.paths[`${keys}/{id}/revoke`]?.post?.responses;
    expect(revoke).toMatchObject({ '204': {}, '404': problem });
    expect(revoke?.['201']).toBeUndefined();
  });

  it('documents the key type as open and revokedAt as nullable', () => {
    expect(doc.components?.schemas?.['ApiKey']).toMatchObject({
      properties: {
        type: { type: 'string', description: expect.stringContaining('New types may be added') },
        revokedAt: { type: 'string', nullable: true },
      },
      required: expect.arrayContaining(['revokedAt']),
    });
  });
});
