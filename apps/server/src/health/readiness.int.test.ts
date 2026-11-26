import type { NestExpressApplication } from '@nestjs/platform-express';
import { type StartedValkeyContainer, ValkeyContainer } from '@testcontainers/valkey';
import { Redis } from 'ioredis';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { createApp } from '#src/app.js';
import { CACHE_MS } from '#src/health/health.service.js';
import { REDIS } from '#src/redis/redis.module.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { stubIntegrationEnv, testServices } from '#src/testing/integration/services.js';
import { stubTestEnv } from '#src/testing/test-env.js';

// Real services answer slower on a cold CI runner than Vitest's default of one second.
const SERVICE_WAIT = { timeout: 10_000, interval: 100 };

let app: NestExpressApplication | undefined;
let ownValkey: StartedValkeyContainer | undefined;

beforeEach(() => {
  // Only Date: sockets and timers stay real, and moving the clock skips the readiness cache.
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  await ownValkey?.stop();
  ownValkey = undefined;
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function start(): Promise<string> {
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  return app.getUrl();
}

// A Valkey server of the test's own, which it may stop or clear of clients.
async function startOwnValkey(): Promise<string> {
  ownValkey = await new ValkeyContainer(inject('services').valkey.image).start();
  return ownValkey.getConnectionUrl();
}

function redisClient(): Redis {
  const redis = app?.get<Redis>(REDIS);
  if (redis === undefined) {
    throw new Error('The application has no Redis client');
  }
  return redis;
}

// The Redis client connects after startup; a check before that would cache "down".
async function redisReady(): Promise<void> {
  await vi.waitFor(() => {
    expect(redisClient().status).toBe('ready');
  }, SERVICE_WAIT);
}

function skipCache(): void {
  vi.setSystemTime(Date.now() + CACHE_MS);
}

async function readiness(base: string): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${base}/readyz`);
  return { status: response.status, body: await response.json() };
}

const up = { status: 200, body: { ready: true, checks: { postgres: 'ok', redis: 'ok' } } };

describe('readiness against real services', () => {
  it('answers 200 while PostgreSQL and Valkey are up', async () => {
    stubIntegrationEnv();
    const base = await start();
    await redisReady();
    await expect(readiness(base)).resolves.toEqual(up);
  });

  it('answers 503 with Redis down once its server stops', async () => {
    stubIntegrationEnv();
    vi.stubEnv('REDIS_URL', await startOwnValkey());
    const base = await start();
    await redisReady();
    await expect(readiness(base)).resolves.toEqual(up);

    await ownValkey?.stop();
    await vi.waitFor(() => {
      expect(redisClient().status).not.toBe('ready');
    }, SERVICE_WAIT);
    skipCache();
    await expect(readiness(base)).resolves.toEqual({
      status: 503,
      body: { ready: false, checks: { postgres: 'ok', redis: 'down' } },
    });
  });

  it('starts and answers /healthz while both services are unreachable', async () => {
    stubTestEnv();
    const base = await start();
    const response = await fetch(`${base}/healthz`);
    expect(response.status).toBe(200);
    await expect(readiness(base)).resolves.toMatchObject({ status: 503 });
  });

  it('recovers after the servers close its connections', async () => {
    const logs = captureLogs();
    try {
      stubIntegrationEnv();
      const valkeyUrl = await startOwnValkey();
      vi.stubEnv('REDIS_URL', valkeyUrl);
      const base = await start();
      await redisReady();
      // Opens a PostgreSQL connection, which then waits idle in the pool.
      await expect(readiness(base)).resolves.toEqual(up);

      const database = new URL(testServices().databaseUrl).pathname.slice(1);
      const admin = new Client({ connectionString: inject('services').postgres.adminUrl });
      await admin.connect();
      try {
        await admin.query(
          'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          [database],
        );
      } finally {
        await admin.end();
      }
      const reconnecting = new Promise((resolve) => redisClient().once('reconnecting', resolve));
      // CLIENT KILL skips the client that sends it.
      const killer = new Redis(valkeyUrl);
      try {
        await killer.call('CLIENT', 'KILL', 'TYPE', 'normal');
      } finally {
        await killer.quit();
      }
      await reconnecting;

      await vi.waitFor(() => {
        expect(logs.lines()).toContainEqual(
          expect.objectContaining({ level: 'warn', msg: 'Lost an idle PostgreSQL connection' }),
        );
      }, SERVICE_WAIT);
      await redisReady();
      skipCache();
      await expect(readiness(base)).resolves.toEqual(up);
    } finally {
      logs.restore();
    }
  });
});
