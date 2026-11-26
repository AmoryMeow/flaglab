import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Redis } from 'ioredis';
import { Pool } from 'pg';
import { getContainerRuntimeClient } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { composeImages } from '#src/testing/integration/global-setup.js';
import { testServices } from '#src/testing/integration/services.js';

let pool: Pool;
let redis: Redis;

beforeAll(() => {
  pool = new Pool({ connectionString: testServices().databaseUrl });
  redis = new Redis(testServices().redisUrl);
});

afterAll(async () => {
  await pool.end();
  await redis.quit();
});

describe('the integration harness', () => {
  it('runs the images pinned in compose.yaml', async () => {
    const client = await getContainerRuntimeClient();
    const images = await composeImages();
    const { postgres, valkey } = inject('services');
    for (const [image, service] of [
      [images.postgres, postgres],
      [images.valkey, valkey],
    ] as const) {
      expect(image).toMatch(/@sha256:[0-9a-f]{64}$/);
      const info = await client.container.inspect(client.container.getById(service.containerId));
      expect(info.Config.Image).toBe(image);
    }
  });

  it('gives the file a migrated database', async () => {
    const { rows } = await pool.query<{ table: string | null }>(
      "SELECT to_regclass('drizzle.__drizzle_migrations')::text AS table",
    );
    expect(rows).toEqual([{ table: 'drizzle.__drizzle_migrations' }]);
  });

  it('runs a query through Drizzle', async () => {
    const result = await drizzle(pool).execute<{ answer: number }>(sql`SELECT 42 AS answer`);
    expect(result.rows).toEqual([{ answer: 42 }]);
  });

  it('round-trips a value through Redis under the file prefix', async () => {
    const key = `${testServices().redisPrefix}greeting`;
    await redis.set(key, 'hello');
    await expect(redis.get(key)).resolves.toBe('hello');
  });
});
