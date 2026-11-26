import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, inject } from 'vitest';
import { setTestServices } from '#src/testing/integration/services.js';

const { postgres, valkey } = inject('services');
const id = randomUUID().split('-').join('');
const database = `test_${id}`;

async function asAdmin(query: string): Promise<void> {
  const client = new Client({ connectionString: postgres.adminUrl });
  await client.connect();
  try {
    await client.query(query);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  await asAdmin(`CREATE DATABASE "${database}" TEMPLATE "${postgres.templateDatabase}"`);
  const databaseUrl = new URL(postgres.adminUrl);
  databaseUrl.pathname = `/${database}`;
  setTestServices({
    databaseUrl: databaseUrl.href,
    redisUrl: valkey.url,
    redisPrefix: `test:${id}:`,
  });
});

afterAll(async () => {
  await asAdmin(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
});
