import { createdApiKeySchema, sdkConfigSchema } from '@flaglab/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '#src/app.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { stubIntegrationEnv } from '#src/testing/integration/services.js';

let app: NestExpressApplication | undefined;
let base: string;
let logs: ReturnType<typeof captureLogs>;
const keys: Record<string, string> = {};

async function send(method: 'POST' | 'PUT', path: string, body?: unknown): Promise<Response> {
  const response = await fetch(`${base}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (response.status >= 300) {
    throw new Error(`${method} ${path} answered ${String(response.status)}`);
  }
  return response;
}

async function createKey(project: string, environment: string, type: 'client' | 'server') {
  const response = await send('POST', `/projects/${project}/environments/${environment}/api-keys`, {
    type,
    name: `${environment} ${type}`,
  });
  return createdApiKeySchema.parse(await response.json()).key;
}

// Node's fetch, like the SDKs: it adds Cache-Control: no-cache to a request with If-None-Match.
const getConfig = (key: string, ifNoneMatch?: string): Promise<Response> =>
  fetch(`${base}/sdk/config`, {
    headers: {
      authorization: `Bearer ${key}`,
      ...(ifNoneMatch === undefined ? {} : { 'if-none-match': ifNoneMatch }),
    },
  });

async function configOf(key: string) {
  const response = await getConfig(key);
  expect(response.status).toBe(200);
  return {
    etag: response.headers.get('etag') ?? '',
    config: sdkConfigSchema.parse(await response.json()),
  };
}

const flag = (key: string) => ({ type: 'boolean', key, name: key });

beforeAll(async () => {
  stubIntegrationEnv();
  logs = captureLogs();
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  for (const project of ['shop', 'other', 'empty']) {
    await send('POST', '/projects', { key: project, name: project });
  }
  await send('POST', '/projects/shop/flags', flag('checkout'));
  await send('POST', '/projects/shop/flags', flag('banner'));
  await send('POST', '/projects/other/flags', flag('secret'));
  keys['client'] = await createKey('shop', 'production', 'client');
  keys['server'] = await createKey('shop', 'production', 'server');
  keys['staging'] = await createKey('shop', 'staging', 'client');
  keys['other'] = await createKey('other', 'production', 'client');
  keys['empty'] = await createKey('empty', 'production', 'client');
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

const key = (name: string): string => keys[name] ?? '';

describe('the SDK configuration', () => {
  it('gives client and server keys the published flags of their environment and its revision', async () => {
    const client = await configOf(key('client'));
    const server = await configOf(key('server'));
    expect(server).toEqual(client);
    expect(client.config).toMatchObject({ formatVersion: 1, revision: 2 });
    expect(Object.keys(client.config.flags).toSorted()).toEqual(['banner', 'checkout']);
    expect(client.config.flags['checkout']).toMatchObject({
      key: 'checkout',
      enabled: false,
      salt: expect.any(String),
      minFormatVersion: 1,
    });
  });

  it('never shows the flags of another project', async () => {
    expect(Object.keys((await configOf(key('other'))).config.flags)).toEqual(['secret']);
  });

  it('answers an environment without flags with revision 0 and no flags', async () => {
    expect((await configOf(key('empty'))).config).toEqual({
      formatVersion: 1,
      revision: 0,
      flags: {},
    });
  });

  it('answers 304 without a body to the current ETag, with the cache headers', async () => {
    const { etag } = await configOf(key('client'));
    const response = await getConfig(key('client'), etag);
    expect(response.status).toBe(304);
    expect(await response.text()).toBe('');
    for (const reply of [response, await getConfig(key('client'))]) {
      expect(reply.headers.get('etag')).toBe(etag);
      expect(reply.headers.get('cache-control')).toBe('private, no-cache');
      expect(reply.headers.get('vary')).toBe('Authorization');
    }
  });

  it.each([
    ['a weak tag', (etag: string) => `W/${etag}`],
    ['a list of tags', (etag: string) => `"0.old.1", ${etag}`],
    ['*', () => '*'],
  ])('answers 304 to %s', async (_label, header) => {
    const { etag } = await configOf(key('client'));
    expect((await getConfig(key('client'), header(etag))).status).toBe(304);
  });

  it('gives two environments at the same revision different ETags', async () => {
    const production = await configOf(key('client'));
    const staging = await configOf(key('staging'));
    expect(staging.config.revision).toBe(production.config.revision);
    expect(staging.etag).not.toBe(production.etag);
    expect((await getConfig(key('staging'), production.etag)).status).toBe(200);
  });

  it('leaves out an archived flag, and shows it again, disabled, once it is brought back', async () => {
    await send('POST', '/projects/shop/flags/banner/environments/production/enable');
    const before = await configOf(key('client'));
    expect(before.config.flags['banner']).toMatchObject({ enabled: true });
    expect((await configOf(key('staging'))).config.flags['banner']).toMatchObject({
      enabled: false,
    });

    await send('POST', '/projects/shop/flags/banner/archive');
    const archived = await configOf(key('client'));
    expect(Object.keys(archived.config.flags)).toEqual(['checkout']);
    expect(archived.etag).not.toBe(before.etag);
    expect((await getConfig(key('client'), before.etag)).status).toBe(200);

    await send('POST', '/projects/shop/flags/banner/unarchive');
    const back = await configOf(key('client'));
    expect(back.config.flags['banner']).toMatchObject({ enabled: false });
    expect(back.etag).not.toBe(archived.etag);
  });

  it('shows the rules and the default outcome of the latest version', async () => {
    const { config } = await configOf(key('client'));
    const version = config.revision;
    await send('PUT', '/projects/shop/flags/checkout/environments/production/targeting', {
      baseVersion: 1,
      rules: [
        {
          condition: [{ attribute: 'country', operator: 'in', value: ['DE'] }],
          outcome: { kind: 'variant', variant: 'false' },
        },
      ],
      defaultOutcome: { kind: 'variant', variant: 'true' },
    });
    const after = await configOf(key('client'));
    expect(after.config.revision).toBe(version + 1);
    expect(after.config.flags['checkout']).toMatchObject({
      rules: [
        {
          id: expect.stringMatching(/^r_/),
          condition: [{ attribute: 'country', operator: 'in', value: ['DE'] }],
          outcome: { kind: 'variant', variant: 'false' },
        },
      ],
      defaultOutcome: { kind: 'variant', variant: 'true' },
    });
  });

  it('answers 401 INVALID_API_KEY without a key', async () => {
    const response = await fetch(`${base}/sdk/config`);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'INVALID_API_KEY' });
  });

  it('answers 403 SERVER_KEY_IN_BROWSER to a server key sent by a browser', async () => {
    const response = await fetch(`${base}/sdk/config`, {
      headers: { authorization: `Bearer ${key('server')}`, origin: 'https://shop.example' },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'SERVER_KEY_IN_BROWSER' });
  });
});

describe('GET /api/v1/sdk/config from a browser on another origin', () => {
  const origin = 'https://shop.example';

  it('answers the preflight without a key', async () => {
    const response = await fetch(`${base}/sdk/config`, {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'authorization, if-none-match',
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-headers')).toBe(
      'Authorization, If-None-Match',
    );
  });

  it('lets the browser read the ETag', async () => {
    const response = await fetch(`${base}/sdk/config`, {
      headers: { authorization: `Bearer ${key('client')}`, origin },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-expose-headers')).toContain('ETag');
    expect(response.headers.get('etag')).not.toBeNull();
  });

  it('lets the browser read a 401', async () => {
    const response = await fetch(`${base}/sdk/config`, { headers: { origin } });
    expect(response.status).toBe(401);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('adds no CORS header to an admin endpoint', async () => {
    const preflight = await fetch(`${base}/projects`, {
      method: 'OPTIONS',
      headers: { origin, 'access-control-request-method': 'GET' },
    });
    const response = await fetch(`${base}/projects`, { headers: { origin } });
    for (const reply of [preflight, response]) {
      expect(
        [...reply.headers.keys()].filter((name) => name.startsWith('access-control-')),
      ).toEqual([]);
    }
  });
});
