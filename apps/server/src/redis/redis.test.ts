import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '#src/app.js';
import { REDIS } from '#src/redis/redis.module.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { stubTestEnv } from '#src/testing/test-env.js';

let app: NestExpressApplication | undefined;
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  stubTestEnv();
  logs = captureLogs();
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  logs.restore();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// The test environment points REDIS_URL at a closed port, so Redis is down in every test.
async function startWhileRedisIsDown(): Promise<Redis> {
  app = await createApp();
  const redis = app.get<Redis>(REDIS);
  await app.init();
  await vi.waitFor(() => {
    expect(redis.status).toBe('reconnecting');
  });
  return redis;
}

describe('the Redis client', () => {
  it('opens no connection when the application is created', async () => {
    app = await createApp();
    expect(app.get<Redis>(REDIS).status).toBe('wait');
  });

  it('lets the application start while Redis is down and keeps reconnecting', async () => {
    const redis = await startWhileRedisIsDown();
    expect(redis.status).toBe('reconnecting');
  });

  it('logs failed attempts through the logger without the password', async () => {
    vi.stubEnv('REDIS_URL', 'redis://:secret-1234@127.0.0.1:1');
    const consoleError = vi.spyOn(console, 'error');
    app = await createApp();
    // nestjs-pino keeps one root logger per process, with the level of the first application.
    const previous = PinoLogger.root.level;
    PinoLogger.root.level = 'debug';
    try {
      await app.init();
      await vi.waitFor(() => {
        expect(logs.lines()).toContainEqual(
          expect.objectContaining({ msg: 'Redis connection attempt failed' }),
        );
      });
    } finally {
      PinoLogger.root.level = previous;
    }
    expect(logs.text()).not.toContain('secret-1234');
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('is closed in under a second while Redis is down', async () => {
    const redis = await startWhileRedisIsDown();
    const started = performance.now();
    await app?.close();
    app = undefined;
    expect(performance.now() - started).toBeLessThan(1000);
    expect(redis.status).toBe('end');
  });
});
