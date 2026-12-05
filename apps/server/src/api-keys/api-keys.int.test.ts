import { randomUUID } from 'node:crypto';
import { apiKeyListSchema, apiKeySchema, createdApiKeySchema } from '@flaglab/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { ApiKeysService } from '#src/api-keys/api-keys.service.js';
import { createApp } from '#src/app.js';
import { PG_POOL } from '#src/db/database.module.js';
import { ProjectsService } from '#src/projects/projects.service.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { stubIntegrationEnv } from '#src/testing/integration/services.js';

let app: NestExpressApplication | undefined;
let base: string;
let logs: ReturnType<typeof captureLogs>;

function running(): NestExpressApplication {
  if (app === undefined) {
    throw new Error('The app did not start');
  }
  return app;
}

// Every plaintext key the tests receive, checked against the logs at the end.
const issued: string[] = [];

type Reply = { status: number; headers: Headers; body: unknown };

async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Reply> {
  const response = await fetch(`${base}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const text = await response.text();
  const parsed: unknown = text === '' ? undefined : JSON.parse(text);
  return { status: response.status, headers: response.headers, body: parsed };
}

const keysPath = (environment: string, project = 'cartly'): string =>
  `/projects/${project}/environments/${environment}/api-keys`;

async function createKey(
  environment: string,
  { project = 'cartly', type = 'client', name = 'Web app' } = {},
): Promise<z.output<typeof createdApiKeySchema>> {
  const reply = await call('POST', keysPath(environment, project), { type, name });
  expect(reply.status).toBe(201);
  const created = createdApiKeySchema.parse(reply.body);
  issued.push(created.key);
  return created;
}

async function rotate(environment: string, id: string, project = 'cartly'): Promise<Reply> {
  const reply = await call('POST', `${keysPath(environment, project)}/${id}/rotate`);
  if (reply.status === 201) {
    issued.push(createdApiKeySchema.parse(reply.body).key);
  }
  return reply;
}

async function list(environment: string, project = 'cartly'): Promise<ApiKey[]> {
  const reply = await call('GET', keysPath(environment, project));
  expect(reply.status).toBe(200);
  return apiKeyListSchema.parse(reply.body).items;
}

async function read(environment: string, id: string): Promise<ApiKey> {
  const reply = await call('GET', `${keysPath(environment)}/${id}`);
  expect(reply.status).toBe(200);
  return apiKeySchema.parse(reply.body);
}

const statuses = (replies: Reply[]): number[] =>
  replies.map(({ status }) => status).toSorted((a, b) => a - b);

const active = (keys: ApiKey[]): ApiKey[] => keys.filter(({ revokedAt }) => revokedAt === null);

type ApiKey = z.output<typeof apiKeySchema>;

const timestamp = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);

beforeAll(async () => {
  stubIntegrationEnv();
  logs = captureLogs();
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  for (const key of ['cartly', 'other']) {
    const { status } = await call('POST', '/projects', { key, name: key });
    if (status !== 201) {
      throw new Error(`Creating the project ${key} answered ${status}`);
    }
  }
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

// The tests share this file's database and run in order.
describe('the API keys API', () => {
  it('creates a key and shows its plaintext only in the creation response', async () => {
    const reply = await call('POST', keysPath('production'), {
      type: 'server',
      name: '  Backend  ',
    });
    expect(reply.status).toBe(201);
    expect(reply.headers.get('cache-control')).toBe('no-store');
    const created = createdApiKeySchema.parse(reply.body);
    issued.push(created.key);
    expect(reply.headers.get('location')).toBe(
      `/api/v1/projects/cartly/environments/production/api-keys/${created.id}`,
    );
    const { key, ...stored } = created;
    expect(key).toMatch(/^flaglab_server_[A-Za-z0-9_-]{43}$/);
    expect(stored).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      type: 'server',
      name: 'Backend',
      hint: key.slice(-4),
      createdAt: timestamp,
      revokedAt: null,
    });

    const readReply = await call('GET', `${keysPath('production')}/${created.id}`);
    expect(readReply.body).toEqual(stored);
    const listReply = await call('GET', keysPath('production'));
    expect(listReply.body).toEqual({ items: [stored] });
    expect(JSON.stringify([readReply.body, listReply.body])).not.toContain(key);
  });

  it('lists keys newest first, revoked ones included', async () => {
    const first = await createKey('dev', { name: 'First' });
    const second = await createKey('dev', { name: 'Second' });
    await call('POST', `${keysPath('dev')}/${first.id}/revoke`);
    expect((await list('dev')).map(({ id }) => id)).toEqual([second.id, first.id]);
  });

  it('rotates a key into a new key with the same type and name', async () => {
    const old = await createKey('production', { name: 'Mobile' });
    const reply = await rotate('production', old.id);
    expect(reply.status).toBe(201);
    expect(reply.headers.get('cache-control')).toBe('no-store');
    const rotated = createdApiKeySchema.parse(reply.body);
    expect(reply.headers.get('location')).toBe(
      `/api/v1/projects/cartly/environments/production/api-keys/${rotated.id}`,
    );
    expect(rotated).toMatchObject({ type: 'client', name: 'Mobile', revokedAt: null });
    expect(rotated.id).not.toBe(old.id);
    expect(rotated.key).not.toBe(old.key);
    expect(await read('production', old.id)).toMatchObject({ revokedAt: timestamp });
  });

  it('answers 409 API_KEY_REVOKED for rotating a revoked key', async () => {
    const key = await createKey('production', { name: 'Revoked' });
    await call('POST', `${keysPath('production')}/${key.id}/revoke`);
    const reply = await rotate('production', key.id);
    expect(reply.status).toBe(409);
    expect(reply.headers.get('content-type')).toMatch(/^application\/problem\+json/);
    expect(reply.body).toMatchObject({ status: 409, code: 'API_KEY_REVOKED' });
  });

  it('revokes a key once and answers 204 again without changing revokedAt', async () => {
    const key = await createKey('production', { name: 'Twice' });
    const path = `${keysPath('production')}/${key.id}/revoke`;
    await expect(call('POST', path)).resolves.toMatchObject({ status: 204, body: undefined });
    const { revokedAt } = await read('production', key.id);
    expect(revokedAt).toEqual(timestamp);
    await expect(call('POST', path)).resolves.toMatchObject({ status: 204 });
    expect(await read('production', key.id)).toMatchObject({ revokedAt });
    expect((await list('production')).map(({ id }) => id)).toContain(key.id);
  });

  it('answers 400 for an invalid request', async () => {
    const reply = await call('POST', keysPath('production'), { type: 'admin', name: 'Admin' });
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      errors: [{ pointer: '#/type' }],
    });
  });

  describe('404', () => {
    const unknownId = randomUUID();
    const body = { type: 'client', name: 'Web app' };

    it.each([
      ['an unknown project', 'GET', '/projects/unknown/environments/production/api-keys'],
      ['a malformed project key', 'POST', '/projects/Not_A_Key/environments/production/api-keys'],
      [
        'an unknown project before a malformed environment and ID',
        'POST',
        '/projects/unknown/environments/Not_A_Key/api-keys/not-a-uuid/revoke',
      ],
    ] as const)('PROJECT_NOT_FOUND for %s', async (_label, method, path) => {
      await expect(call(method, path, method === 'POST' ? body : undefined)).resolves.toMatchObject(
        { status: 404, body: { code: 'PROJECT_NOT_FOUND' } },
      );
    });

    it.each([
      ['an unknown environment', 'GET', keysPath('qa')],
      ['a malformed environment key', 'POST', keysPath('Not_A_Key')],
      ['an unknown environment before a malformed ID', 'GET', `${keysPath('qa')}/not-a-uuid`],
    ] as const)('ENVIRONMENT_NOT_FOUND for %s', async (_label, method, path) => {
      await expect(call(method, path, method === 'POST' ? body : undefined)).resolves.toMatchObject(
        { status: 404, body: { code: 'ENVIRONMENT_NOT_FOUND' } },
      );
    });

    it.each([
      ['GET', ''],
      ['POST', '/rotate'],
      ['POST', '/revoke'],
    ] as const)(
      'API_KEY_NOT_FOUND for %s …%s of an unknown or malformed ID',
      async (method, action) => {
        for (const id of [unknownId, 'not-a-uuid', `${unknownId}x`]) {
          await expect(
            call(method, `${keysPath('production')}/${id}${action}`),
          ).resolves.toMatchObject({ status: 404, body: { code: 'API_KEY_NOT_FOUND' } });
        }
      },
    );

    it.each([
      ['GET', ''],
      ['POST', '/rotate'],
      ['POST', '/revoke'],
    ] as const)(
      'API_KEY_NOT_FOUND for %s …%s of a key of another environment',
      async (method, action) => {
        const key = await createKey('staging', { name: 'Staging' });
        for (const path of [keysPath('production'), keysPath('staging', 'other')]) {
          await expect(call(method, `${path}/${key.id}${action}`)).resolves.toMatchObject({
            status: 404,
            body: { code: 'API_KEY_NOT_FOUND' },
          });
        }
        expect(await read('staging', key.id)).toMatchObject({ revokedAt: null });
      },
    );

    it('rejects a malformed value without a database query', async () => {
      const pool = running().get<Pool>(PG_POOL);
      const projects = running().get(ProjectsService);
      const apiKeys = running().get(ApiKeysService);
      const queries = [vi.spyOn(pool, 'query'), vi.spyOn(pool, 'connect')];
      const environmentLookup = vi.spyOn(projects, 'findEnvironment');
      const keyLookups = [
        vi.spyOn(apiKeys, 'find'),
        vi.spyOn(apiKeys, 'rotate'),
        vi.spyOn(apiKeys, 'revoke'),
      ];
      const spies = [...queries, environmentLookup, ...keyLookups];
      try {
        await call('GET', '/projects/Not_A_Key/environments/production/api-keys');
        for (const query of queries) {
          expect(query).not.toHaveBeenCalled();
        }

        await call('GET', keysPath('Not_A_Key'));
        expect(environmentLookup).not.toHaveBeenCalled();

        for (const action of ['', '/rotate', '/revoke']) {
          await call(
            action === '' ? 'GET' : 'POST',
            `${keysPath('production')}/not-a-uuid${action}`,
          );
        }
        for (const lookup of keyLookups) {
          expect(lookup).not.toHaveBeenCalled();
        }
      } finally {
        for (const spy of spies) {
          spy.mockRestore();
        }
      }
    });
  });

  describe('the limit of 10 keys that are not revoked', () => {
    it('answers 409 API_KEY_LIMIT_REACHED for an 11th key and counts only keys not revoked', async () => {
      const ids: string[] = [];
      for (let index = 0; index < 10; index += 1) {
        ids.push((await createKey('production', { project: 'other', name: `Key ${index}` })).id);
      }
      const [rotated = '', revoked = ''] = ids;
      const reply = await call('POST', keysPath('production', 'other'), {
        type: 'client',
        name: 'Eleventh',
      });
      expect(reply.status).toBe(409);
      expect(reply.body).toMatchObject({ status: 409, code: 'API_KEY_LIMIT_REACHED' });

      expect((await rotate('production', rotated, 'other')).status).toBe(201);
      expect(active(await list('production', 'other'))).toHaveLength(10);

      await call('POST', `${keysPath('production', 'other')}/${revoked}/revoke`);
      await createKey('production', { project: 'other', name: 'After a revoke' });
    });

    it('lets only one of two concurrent creations at 9 keys succeed', async () => {
      for (let index = 0; index < 9; index += 1) {
        await createKey('dev', { project: 'other', name: `Key ${index}` });
      }
      const replies = await Promise.all(
        ['Racer 1', 'Racer 2'].map((name) =>
          call('POST', keysPath('dev', 'other'), { type: 'client', name }),
        ),
      );
      for (const reply of replies.filter(({ status }) => status === 201)) {
        issued.push(createdApiKeySchema.parse(reply.body).key);
      }
      expect(statuses(replies)).toEqual([201, 409]);
      expect(active(await list('dev', 'other'))).toHaveLength(10);
    });
  });

  it('lets only one of two concurrent rotations of a key succeed', async () => {
    const key = await createKey('staging', { name: 'Rotated twice' });
    const replies = await Promise.all([rotate('staging', key.id), rotate('staging', key.id)]);
    expect(statuses(replies)).toEqual([201, 409]);
    const named = (await list('staging')).filter(({ name }) => name === 'Rotated twice');
    expect(named).toHaveLength(2);
    expect(active(named)).toHaveLength(1);
  });

  it('never logs a plaintext key', () => {
    expect(issued.length).toBeGreaterThan(20);
    const text = logs.text();
    for (const key of issued) {
      expect(text).not.toContain(key);
    }
  });
});
