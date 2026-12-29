import { createdApiKeySchema } from '@flaglab/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { captureLogs } from '#src/testing/capture-logs.js';
import { createIntegrationApp } from '#src/testing/integration/create-integration-app.js';
import { stubIntegrationEnv, testServices } from '#src/testing/integration/services.js';
import { SdkTestModule } from '#src/testing/sdk-test-routes.js';

let app: NestExpressApplication | undefined;
let base: string;
let logs: ReturnType<typeof captureLogs>;

// Every value the tests send as a key or an Authorization header, checked against the logs.
const secrets: string[] = [];

const keys = '/api/v1/projects/cartly/environments/production/api-keys';

async function post(path: string, body?: unknown): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: 'POST',
    ...(body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
}

async function createKey(type: 'client' | 'server'): Promise<{ id: string; key: string }> {
  const response = await post(keys, { type, name: `${type} key` });
  if (response.status !== 201) {
    throw new Error(`Creating a ${type} key answered ${response.status}`);
  }
  const { id, key } = createdApiKeySchema.parse(await response.json());
  secrets.push(key);
  return { id, key };
}

function sdkRequest(authorization?: string, headers: Record<string, string> = {}, query = '') {
  if (authorization !== undefined) {
    secrets.push(authorization);
  }
  return fetch(`${base}/api/v1/sdk/test/client${query}`, {
    headers: { ...(authorization === undefined ? {} : { authorization }), ...headers },
  });
}

async function reply(
  response: Response,
): Promise<{ status: number; scheme: string | null; type: string | null; body: unknown }> {
  const body: unknown = await response.json();
  return {
    status: response.status,
    scheme: response.headers.get('www-authenticate'),
    type: response.headers.get('content-type'),
    body,
  };
}

const INVALID_KEY = {
  status: 401,
  scheme: 'Bearer',
  type: expect.stringMatching(/^application\/problem\+json/),
  body: { status: 401, code: 'INVALID_API_KEY' },
};

async function idsOfProduction(): Promise<{ projectId: string; environmentId: string }> {
  const client = new Client({ connectionString: testServices().databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ projectId: string; environmentId: string }>(
      `SELECT p.id AS "projectId", e.id AS "environmentId"
       FROM projects p JOIN environments e ON e.project_id = p.id
       WHERE p.key = 'cartly' AND e.key = 'production'`,
    );
    const [ids] = rows;
    if (ids === undefined) {
      throw new Error('The production environment of cartly is missing');
    }
    return ids;
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  stubIntegrationEnv();
  logs = captureLogs();
  app = await createIntegrationApp({ modules: [SdkTestModule] });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  const response = await post('/api/v1/projects', { key: 'cartly', name: 'Cartly' });
  if (response.status !== 201) {
    throw new Error(`Creating the project answered ${response.status}`);
  }
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

describe('SDK authentication', () => {
  it.each(['client', 'server'] as const)(
    'attaches the key, project, environment and type of a %s key',
    async (type) => {
      const { id, key } = await createKey(type);
      const response = await sdkRequest(`Bearer ${key}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        keyId: id,
        ...(await idsOfProduction()),
        keyType: type,
      });
    },
  );

  it('accepts a server key sent with Node fetch, which adds Sec-Fetch-Mode', async () => {
    const { key } = await createKey('server');
    expect((await sdkRequest(`Bearer ${key}`)).status).toBe(200);
  });

  it('answers 401 without an Authorization header', async () => {
    expect(await reply(await sdkRequest())).toMatchObject(INVALID_KEY);
  });

  it('answers 401 for another scheme', async () => {
    const { key } = await createKey('client');
    expect(await reply(await sdkRequest(`Basic ${key}`))).toMatchObject(INVALID_KEY);
  });

  // That a malformed key is rejected without a lookup is checked in the guard's unit test.
  it('answers 401 for a malformed key', async () => {
    expect(await reply(await sdkRequest('Bearer flaglab_client_not-a-key'))).toMatchObject(
      INVALID_KEY,
    );
  });

  it('answers 401 for a key in the query string', async () => {
    const { key } = await createKey('client');
    expect(
      await reply(await sdkRequest(undefined, {}, `?key=${key}&api_key=${key}`)),
    ).toMatchObject(INVALID_KEY);
  });

  it('answers 401 for an unknown key', async () => {
    const { key } = await createKey('client');
    const unknown = `${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`;
    expect(await reply(await sdkRequest(`Bearer ${unknown}`))).toMatchObject(INVALID_KEY);
  });

  it('answers 401 for a revoked key', async () => {
    const { id, key } = await createKey('client');
    expect((await post(`${keys}/${id}/revoke`)).status).toBe(204);
    expect(await reply(await sdkRequest(`Bearer ${key}`))).toMatchObject(INVALID_KEY);
  });

  it('answers 401 for a rotated-out key and accepts the new one', async () => {
    const { id, key } = await createKey('client');
    const rotated = createdApiKeySchema.parse(await (await post(`${keys}/${id}/rotate`)).json());
    secrets.push(rotated.key);
    expect(await reply(await sdkRequest(`Bearer ${key}`))).toMatchObject(INVALID_KEY);
    expect((await sdkRequest(`Bearer ${rotated.key}`)).status).toBe(200);
  });

  it.each([
    ['Origin', { origin: 'https://shop.example' }],
    ['Sec-Fetch-Site', { 'sec-fetch-site': 'cross-site' }],
  ])('answers 403 SERVER_KEY_IN_BROWSER for a server key with %s', async (_label, headers) => {
    const { key } = await createKey('server');
    const response = await sdkRequest(`Bearer ${key}`, headers);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'SERVER_KEY_IN_BROWSER' });
  });

  it('answers 401, not 403, for an unknown key with the server prefix and Origin', async () => {
    const unknown = `flaglab_server_${'A'.repeat(43)}`;
    expect(
      await reply(await sdkRequest(`Bearer ${unknown}`, { origin: 'https://shop.example' })),
    ).toMatchObject(INVALID_KEY);
  });

  it('never logs a key or an Authorization value', () => {
    expect(secrets.length).toBeGreaterThan(10);
    const text = logs.text();
    for (const secret of secrets) {
      expect(text).not.toContain(secret);
    }
  });
});
