import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '#src/app.js';

let app: NestExpressApplication;
let base: string;

beforeAll(async () => {
  // The configuration is read from process.env; a developer's own PORT must not break the tests.
  vi.stubEnv('PORT', '3000');
  vi.stubEnv('LOG_LEVEL', 'info');
  app = await createApp();
  // Port 0 lets the OS pick a free port, so test files can run in parallel.
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

afterAll(async () => {
  await app.close();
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

  it('GET /readyz answers ready', async () => {
    const response = await fetch(`${base}/readyz`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ready: true });
  });
});
