import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PG_POOL } from '#src/db/database.module.js';
import { REDIS } from '#src/redis/redis.module.js';
import { createTestApp } from '#src/testing/create-test-app.js';
import { stubTestEnv } from '#src/testing/test-env.js';

const never = (): Promise<never> => new Promise(() => undefined);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('closing the application', () => {
  it('finishes in under a second while neither client finishes closing', async () => {
    stubTestEnv();
    const app: NestExpressApplication = await createTestApp();
    const disconnect = vi.fn<() => void>();
    Object.assign(app.get(PG_POOL), { end: never });
    Object.assign(app.get(REDIS), { quit: never, disconnect });
    await app.listen(0, '127.0.0.1');
    const started = performance.now();
    await app.close();
    expect(performance.now() - started).toBeLessThan(1000);
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
