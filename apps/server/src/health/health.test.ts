import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { REDIS } from '#src/redis/redis.module.js';
import { createTestApp } from '#src/testing/create-test-app.js';
import { stubTestEnv } from '#src/testing/test-env.js';

let app: NestExpressApplication | undefined;
let base: string;

beforeAll(async () => {
  stubTestEnv();
  app = await createTestApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

afterAll(async () => {
  await app?.close();
  vi.unstubAllEnvs();
});

describe('health endpoints', () => {
  it('GET /healthz answers ok', async () => {
    const response = await fetch(`${base}/healthz`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('does not announce the framework', async () => {
    const response = await fetch(`${base}/healthz`);
    expect(response.headers.has('x-powered-by')).toBe(false);
  });

  it('GET /readyz answers 200 with the checks and is never cached', async () => {
    const response = await fetch(`${base}/readyz`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ ready: true, checks: { postgres: 'ok', redis: 'ok' } });
  });

  it('GET /readyz answers 503 with the failed check and no error text', async () => {
    const down = await createTestApp();
    Object.assign(down.get(REDIS), { status: 'reconnecting' });
    await down.listen(0, '127.0.0.1');
    try {
      const response = await fetch(`${await down.getUrl()}/readyz`);
      expect(response.status).toBe(503);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('content-type')).toMatch(/^application\/json/);
      expect(await response.json()).toEqual({
        ready: false,
        checks: { postgres: 'ok', redis: 'down' },
      });
    } finally {
      await down.close();
    }
  });
});
