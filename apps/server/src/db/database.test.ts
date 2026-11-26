import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '#src/app.js';
import { PG_POOL } from '#src/db/database.module.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { stubTestEnv } from '#src/testing/test-env.js';

let app: NestExpressApplication | undefined;
let logs: ReturnType<typeof captureLogs>;

beforeEach(async () => {
  stubTestEnv();
  logs = captureLogs();
  app = await createApp();
});

afterEach(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

describe('the PostgreSQL pool', () => {
  it('opens no connection when the application is created', () => {
    const pool = app?.get<Pool>(PG_POOL);
    expect(pool?.totalCount).toBe(0);
  });

  it('logs a lost idle connection and keeps the process running', async () => {
    const pool = app?.get<Pool>(PG_POOL);
    pool?.emit('error', new Error('connection lost'));
    await vi.waitFor(() => {
      expect(logs.lines()).toContainEqual(
        expect.objectContaining({ level: 'warn', msg: 'Lost an idle PostgreSQL connection' }),
      );
    });
  });

  it('is closed in under a second while PostgreSQL refuses connections', async () => {
    const pool = app?.get<Pool>(PG_POOL);
    const query = pool?.query('SELECT 1').catch(() => undefined);
    const started = performance.now();
    await app?.close();
    app = undefined;
    await query;
    expect(performance.now() - started).toBeLessThan(1000);
    expect(pool?.ended).toBe(true);
  });

  it('is closed when the application closes', async () => {
    const pool = app?.get<Pool>(PG_POOL);
    await app?.close();
    app = undefined;
    expect(pool?.ended).toBe(true);
  });
});
