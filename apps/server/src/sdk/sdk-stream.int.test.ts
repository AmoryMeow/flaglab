import { createdApiKeySchema, sdkConfigSchema } from '@flaglab/contracts';
import { once } from 'node:events';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type StartedValkeyContainer, ValkeyContainer } from '@testcontainers/valkey';
import { Redis } from 'ioredis';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { createApp } from '#src/app.js';
import { REDIS_SUBSCRIBER } from '#src/revisions/revision-subscriber.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { stubIntegrationEnv, testServices } from '#src/testing/integration/services.js';
import { openSse, type SseClient } from '#src/testing/sse-client.js';

// Two instances share PostgreSQL and a Valkey of this file's own, which a test may clear of
// clients without disturbing other files.
let valkey: StartedValkeyContainer | undefined;
let writer: NestExpressApplication | undefined;
let reader: NestExpressApplication | undefined;
let admin: string;
let sdk: string;
let key: string;
let environmentId: string;
let logs: ReturnType<typeof captureLogs>;
const clients: SseClient[] = [];

// Real services answer slower on a cold CI runner than Vitest's default of one second.
const SERVICE_WAIT = { timeout: 10_000, interval: 100 };

async function send(method: 'POST', path: string, body?: unknown): Promise<Response> {
  const response = await fetch(`${admin}${path}`, {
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

async function stream(base = sdk, headers: Record<string, string> = {}): Promise<SseClient> {
  const client = await openSse(`${base}/sdk/stream`, {
    authorization: `Bearer ${key}`,
    ...headers,
  });
  clients.push(client);
  return client;
}

// The stream is open once its first comment arrives; the SDK fetches the configuration then.
async function connected(client: SseClient): Promise<void> {
  expect(await client.next()).toEqual({ comment: 'connected' });
}

async function revision(): Promise<number> {
  const response = await fetch(`${sdk}/sdk/config`, {
    headers: { authorization: `Bearer ${key}` },
  });
  return sdkConfigSchema.parse(await response.json()).revision;
}

function valkeyAdmin(): Redis {
  if (valkey === undefined) {
    throw new Error('Valkey did not start');
  }
  return new Redis(valkey.getConnectionUrl());
}

async function subscribersOf(id: string): Promise<number> {
  const redis = valkeyAdmin();
  try {
    const counts = await redis.pubsub('NUMSUB', `revisions:${id}`);
    return Number(counts[1]);
  } finally {
    await redis.quit();
  }
}

async function startApp(): Promise<{ app: NestExpressApplication; base: string }> {
  const app = await createApp();
  await app.listen(0, '127.0.0.1');
  return { app, base: `${await app.getUrl()}/api/v1` };
}

beforeAll(async () => {
  valkey = await new ValkeyContainer(inject('services').valkey.image).start();
  stubIntegrationEnv();
  vi.stubEnv('REDIS_URL', valkey.getConnectionUrl());
  logs = captureLogs();
  const first = await startApp();
  const second = await startApp();
  writer = first.app;
  admin = first.base;
  reader = second.app;
  sdk = second.base;

  await send('POST', '/projects', { key: 'live', name: 'Live' });
  await send('POST', '/projects/live/flags', { type: 'boolean', key: 'banner', name: 'Banner' });
  const created = await send('POST', '/projects/live/environments/production/api-keys', {
    type: 'client',
    name: 'web',
  });
  key = createdApiKeySchema.parse(await created.json()).key;
  const db = new Client({ connectionString: testServices().databaseUrl });
  await db.connect();
  try {
    const { rows } = await db.query<{ id: string }>(
      `SELECT e.id FROM environments e JOIN projects p ON p.id = e.project_id
       WHERE p.key = 'live' AND e.key = 'production'`,
    );
    environmentId = rows[0]?.id ?? '';
  } finally {
    await db.end();
  }
}, 60_000);

afterAll(async () => {
  clients.forEach((client) => {
    client.close();
  });
  await writer?.close();
  await reader?.close();
  await valkey?.stop();
  logs.restore();
  vi.unstubAllEnvs();
}, 60_000);

describe('GET /api/v1/sdk/stream', () => {
  it('sends the stream headers once it is subscribed, with CORS and without compression', async () => {
    const client = await stream(sdk, { origin: 'https://shop.example', 'accept-encoding': 'gzip' });
    const { status, headers } = client.response;
    expect(status).toBe(200);
    expect(headers.get('content-type')).toBe('text/event-stream');
    expect(headers.get('cache-control')).toContain('no-cache');
    expect(headers.get('cache-control')).toContain('no-transform');
    expect(headers.get('x-accel-buffering')).toBe('no');
    expect(headers.get('content-encoding')).toBeNull();
    expect(headers.get('access-control-allow-origin')).toBe('*');
    await connected(client);
    client.close();
  });

  it('delivers a publish on another instance, made right after the headers arrive', async () => {
    await send('POST', '/projects/live/flags/banner/environments/production/disable');
    const client = await stream();
    await connected(client);
    const before = await revision();
    await send('POST', '/projects/live/flags/banner/environments/production/enable');

    const event = await client.next();
    expect(event).toMatchObject({ type: 'config', id: String(before + 1) });
    const config = sdkConfigSchema.parse('data' in event ? JSON.parse(event.data) : undefined);
    expect(config.revision).toBe(before + 1);
    expect(config.flags['banner']).toMatchObject({ enabled: true });
    client.close();
  });

  it('delivers an archive and sends every stream of the environment the same configuration', async () => {
    const first = await stream();
    const second = await stream();
    await connected(first);
    await connected(second);
    await send('POST', '/projects/live/flags', { type: 'boolean', key: 'old', name: 'Old' });
    await send('POST', '/projects/live/flags/old/archive');

    const latest = await revision();
    for (const client of [first, second]) {
      let config = sdkConfigSchema.parse(await client.nextConfig());
      while (config.revision < latest) {
        config = sdkConfigSchema.parse(await client.nextConfig());
      }
      expect(config.flags['old']).toBeUndefined();
      client.close();
    }
  });

  it('still delivers a publish made while its subscriber connection was down', async () => {
    await send('POST', '/projects/live/flags/banner/environments/production/enable');
    const client = await stream();
    await connected(client);
    const before = await revision();
    const subscriber = reader?.get<Redis>(REDIS_SUBSCRIBER);
    if (subscriber === undefined) {
      throw new Error('The reading instance did not start');
    }
    // Closed by hand, so ioredis does not reconnect before the announcement is lost.
    const closed = once(subscriber, 'end');
    subscriber.disconnect();
    await closed;
    await send('POST', '/projects/live/flags/banner/environments/production/disable');
    await subscriber.connect();

    const config = sdkConfigSchema.parse(await client.nextConfig(15_000));
    expect(config.revision).toBe(before + 1);
    expect(config.flags['banner']).toMatchObject({ enabled: false });
    client.close();
  }, 30_000);

  it('shares one subscription between the streams of an environment and releases it after the last', async () => {
    await vi.waitFor(async () => {
      expect(await subscribersOf(environmentId)).toBe(0);
    }, SERVICE_WAIT);
    const first = await stream();
    const second = await stream();
    await connected(first);
    await connected(second);
    expect(await subscribersOf(environmentId)).toBe(1);

    first.close();
    await first.ended;
    expect(await subscribersOf(environmentId)).toBe(1);
    second.close();
    await vi.waitFor(async () => {
      expect(await subscribersOf(environmentId)).toBe(0);
    }, SERVICE_WAIT);
  });

  it('answers 401 INVALID_API_KEY without a key', async () => {
    const response = await fetch(`${sdk}/sdk/stream`);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'INVALID_API_KEY' });
  });
});

describe('revoking the key of a stream', () => {
  const keys = '/projects/live/environments/production/api-keys';

  async function newKey(): Promise<{ id: string; key: string }> {
    const created = await send('POST', keys, { type: 'client', name: 'revoked soon' });
    return createdApiKeySchema.parse(await created.json());
  }

  it.each([
    ['revoking', (id: string) => `${keys}/${id}/revoke`],
    ['rotating', (id: string) => `${keys}/${id}/rotate`],
  ])(
    'closes the stream on the other instance when %s it, and the key then answers 401',
    async (_label, action) => {
      const doomed = await newKey();
      const client = await stream(sdk, { authorization: `Bearer ${doomed.key}` });
      const kept = await stream();
      await connected(client);
      await connected(kept);

      const started = performance.now();
      await send('POST', action(doomed.id));
      await client.ended;
      expect(performance.now() - started).toBeLessThan(1000);

      const again = await fetch(`${sdk}/sdk/stream`, {
        headers: { authorization: `Bearer ${doomed.key}` },
      });
      expect(again.status).toBe(401);
      await send('POST', '/projects/live/flags/banner/environments/production/enable');
      await send('POST', '/projects/live/flags/banner/environments/production/disable');
      expect(sdkConfigSchema.parse(await kept.nextConfig()).revision).toBeGreaterThan(0);
      kept.close();
    },
  );
});

describe('an instance at its stream limit', () => {
  it('answers 503 with Retry-After, and ends its streams when it closes', async () => {
    vi.stubEnv('SDK_STREAM_LIMIT', '1');
    const { app, base } = await startApp();
    let closed = false;
    try {
      const open = await stream(base);
      await connected(open);

      const refused = await fetch(`${base}/sdk/stream`, {
        headers: { authorization: `Bearer ${key}` },
      });
      expect(refused.status).toBe(503);
      expect(refused.headers.get('retry-after')).toBe('10');
      expect(await refused.json()).toMatchObject({ code: 'STREAM_UNAVAILABLE' });

      const started = performance.now();
      await app.close();
      closed = true;
      expect(performance.now() - started).toBeLessThan(5000);
      await open.ended;
    } finally {
      vi.stubEnv('SDK_STREAM_LIMIT', '10000');
      if (!closed) {
        await app.close();
      }
    }
  });
});
