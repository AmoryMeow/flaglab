import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Express } from 'express';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';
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
const SERVER: SdkClient = { ...CLIENT, keyType: 'server' };

let app: NestExpressApplication | undefined;
let base: string;
let logs: ReturnType<typeof captureLogs>;
let lookup: MockInstance<ApiKeysService['findActiveByHash']>;

function running(): NestExpressApplication {
  if (app === undefined) {
    throw new Error('The app did not start');
  }
  return app;
}

beforeAll(async () => {
  stubTestEnv();
  logs = captureLogs();
  app = await createTestApp({ modules: [SdkTestModule] });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

beforeEach(() => {
  lookup = vi.spyOn(running().get(ApiKeysService), 'findActiveByHash').mockResolvedValue(CLIENT);
  lookup.mockClear();
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

const client = (headers: Record<string, string> = {}): Promise<Response> =>
  fetch(`${base}/api/v1/sdk/test/client`, { headers });

const bearer = (key: string): Record<string, string> => ({ authorization: `Bearer ${key}` });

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

describe('the SDK guard', () => {
  it('attaches the client of a known key to the request', async () => {
    const { key, hash } = generateApiKey('client');
    const response = await client(bearer(key));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(CLIENT);
    expect(lookup).toHaveBeenCalledWith(hash);
  });

  it('matches the Bearer scheme in any case', async () => {
    const { key } = generateApiKey('client');
    for (const scheme of ['bearer', 'BEARER', 'BeArEr']) {
      expect((await client({ authorization: `${scheme} ${key}` })).status).toBe(200);
    }
  });

  it.each([
    ['no Authorization header', {}],
    ['another scheme', { authorization: `Basic ${generateApiKey('client').key}` }],
    ['a scheme without a key', { authorization: 'Bearer' }],
    ['a key outside the key format', bearer('flaglab_client_short')],
    ['two keys', bearer(`${generateApiKey('client').key} ${generateApiKey('client').key}`)],
  ])('answers 401 for %s without a lookup', async (_label, headers) => {
    expect(await reply(await client(headers))).toMatchObject(INVALID_KEY);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('answers 401 for a key it does not find', async () => {
    lookup.mockResolvedValue(undefined);
    expect(await reply(await client(bearer(generateApiKey('client').key)))).toMatchObject(
      INVALID_KEY,
    );
  });

  it.each([
    ['Origin', { origin: 'https://shop.example' }],
    ['Sec-Fetch-Site', { 'sec-fetch-site': 'same-site' }],
  ])('answers 403 SERVER_KEY_IN_BROWSER for a server key with %s', async (_label, headers) => {
    lookup.mockResolvedValue(SERVER);
    const response = await client({ ...bearer(generateApiKey('server').key), ...headers });
    expect(response.status).toBe(403);
    expect(response.headers.get('www-authenticate')).toBeNull();
    expect(await response.json()).toMatchObject({
      code: 'SERVER_KEY_IN_BROWSER',
      detail: expect.stringMatching(/rotate/i),
    });
  });

  it('accepts a client key from a browser', async () => {
    const response = await client({
      ...bearer(generateApiKey('client').key),
      origin: 'https://shop.example',
      'sec-fetch-site': 'cross-site',
    });
    expect(response.status).toBe(200);
  });

  it('accepts a server key with Sec-Fetch-Mode only, which Node fetch sends', async () => {
    lookup.mockResolvedValue(SERVER);
    const response = await client({
      ...bearer(generateApiKey('server').key),
      'sec-fetch-mode': 'cors',
    });
    expect(response.status).toBe(200);
  });

  // Express matches paths case-insensitively by default, which would let another spelling reach an
  // SDK route past the guard's prefix check.
  it.each(['/API/V1/SDK/test/client', '/api/v1/Sdk/test/client'])(
    'does not route %s, another spelling of the SDK prefix',
    async (path) => {
      await expect(fetch(`${base}${path}`)).resolves.toMatchObject({ status: 404 });
    },
  );

  it('answers 401 for an SDK path with a trailing slash', async () => {
    expect(await reply(await fetch(`${base}/api/v1/sdk/test/client/`))).toMatchObject(INVALID_KEY);
  });

  it('fails loudly when a route outside /api/v1/sdk/ reads the SDK client', async () => {
    const response = await fetch(`${base}/api/v1/test/outside-sdk/client`);
    expect(response.status).toBe(500);
    expect(logs.text()).toContain('CurrentSdkClient is used outside /api/v1/sdk/');
  });

  it('leaves routes outside /api/v1/sdk/ alone', async () => {
    const response = await fetch(`${base}/api/v1/projects`);
    expect(response.status).toBe(200);
    expect(lookup).not.toHaveBeenCalled();
  });

  // A route that skips the guard, for example through an exception added later, fails here.
  it('guards every registered route under /api/v1/sdk/', async () => {
    const express: Express = running().getHttpAdapter().getInstance();
    const routes = express.router.stack
      .flatMap((layer) =>
        layer.route === undefined
          ? []
          : layer.route.stack.map(({ method }) => ({ method, path: layer.route?.path ?? '' })),
      )
      .filter(({ path }) => path.startsWith('/api/v1/sdk/'));
    expect(routes.length).toBeGreaterThan(0);
    for (const { method, path } of routes) {
      const url = `${base}${path
        .split('/')
        .map((part) => (part.startsWith(':') ? 'x' : part))
        .join('/')}`;
      const response = await fetch(url, { method: method.toUpperCase() });
      expect({ method, path, status: response.status }).toEqual({ method, path, status: 401 });
    }
  });
});
