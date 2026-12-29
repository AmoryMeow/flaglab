import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { generateApiKey } from '#src/api-keys/api-key-secret.js';
import { ApiKeysService } from '#src/api-keys/api-keys.service.js';
import type { SdkClient } from '#src/sdk/sdk-client.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { createTestApp } from '#src/testing/create-test-app.js';
import { SdkTestModule } from '#src/testing/sdk-test-routes.js';
import { stubTestEnv } from '#src/testing/test-env.js';

const CLIENT: SdkClient = {
  keyId: '00000000-0000-4000-8000-000000000003',
  projectId: '00000000-0000-4000-8000-000000000001',
  environmentId: '00000000-0000-4000-8000-000000000002',
  keyType: 'client',
};

let app: NestExpressApplication | undefined;
let base: string;
let logs: ReturnType<typeof captureLogs>;

beforeAll(async () => {
  stubTestEnv();
  logs = captureLogs();
  app = await createTestApp({ modules: [SdkTestModule] });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

const ORIGIN = 'https://shop.example';
const SDK = '/api/v1/sdk/test/client';
const ADMIN = '/api/v1/test/outside-sdk/client';

const preflight = (path: string): Promise<Response> =>
  fetch(`${base}${path}`, {
    method: 'OPTIONS',
    headers: {
      origin: ORIGIN,
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'authorization, if-none-match',
    },
  });

const get = (path: string, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(`${base}${path}`, { headers: { origin: ORIGIN, ...headers } });

function keyLookup() {
  if (app === undefined) {
    throw new Error('The app did not start');
  }
  return vi.spyOn(app.get(ApiKeysService), 'findActiveByHash');
}

const bearer = (type: 'client' | 'server'): Record<string, string> => ({
  authorization: `Bearer ${generateApiKey(type).key}`,
});

const corsHeaders = (response: Response): Record<string, string> =>
  Object.fromEntries([...response.headers].filter(([name]) => name.startsWith('access-control-')));

describe('CORS on SDK endpoints', () => {
  it('answers a preflight without a key with 204 and the allowed request', async () => {
    const response = await preflight(SDK);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(corsHeaders(response)).toEqual({
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET',
      'access-control-allow-headers': 'Authorization, If-None-Match',
      'access-control-max-age': '7200',
    });
    expect(response.headers.get('x-request-id')).not.toBeNull();
  });

  it('lets a browser read a 401, its scheme and its request ID', async () => {
    const response = await get(SDK);
    expect(response.status).toBe(401);
    expect(corsHeaders(response)).toEqual({
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'ETag, Retry-After, X-Request-Id',
    });
  });

  it('lets a browser read a 403 for a server key', async () => {
    const lookup = keyLookup().mockResolvedValue({ ...CLIENT, keyType: 'server' });
    try {
      const response = await get(SDK, bearer('server'));
      expect(response.status).toBe(403);
      expect(response.headers.get('access-control-allow-origin')).toBe('*');
    } finally {
      lookup.mockRestore();
    }
  });

  it('allows any origin on a successful request, without credentials', async () => {
    const lookup = keyLookup().mockResolvedValue(CLIENT);
    try {
      const response = await get(SDK, bearer('client'));
      expect(response.status).toBe(200);
      expect(corsHeaders(response)).toEqual({
        'access-control-allow-origin': '*',
        'access-control-expose-headers': 'ETag, Retry-After, X-Request-Id',
      });
    } finally {
      lookup.mockRestore();
    }
  });
});

describe('CORS outside SDK endpoints', () => {
  it('adds no CORS header to a preflight or a request with an origin', async () => {
    expect(corsHeaders(await preflight(ADMIN))).toEqual({});
    expect(corsHeaders(await get(ADMIN))).toEqual({});
  });
});
