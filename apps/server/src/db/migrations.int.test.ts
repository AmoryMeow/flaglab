import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flagConfigSchema } from '@flaglab/contracts';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { z } from 'zod';

const MIGRATIONS = fileURLToPath(new URL('../../drizzle', import.meta.url));
const { postgres } = inject('services');
const database = `migrations_${Date.now()}`;
const databaseUrl = new URL(postgres.adminUrl);
databaseUrl.pathname = `/${database}`;

let earlier: string;
let tested: string;
let pool: Pool;

async function asAdmin(text: string): Promise<void> {
  const client = new Client({ connectionString: postgres.adminUrl });
  await client.connect();
  try {
    await client.query(text);
  } finally {
    await client.end();
  }
}

// A copy of the migrations folder whose journal ends with the given migration.
async function migrationsThrough(tag: string): Promise<string> {
  const folder = await mkdtemp(path.join(tmpdir(), 'flaglab-migrations-'));
  await cp(MIGRATIONS, folder, { recursive: true });
  const journalPath = path.join(folder, 'meta', '_journal.json');
  const journal = z
    .object({ entries: z.array(z.object({ tag: z.string() }).loose()) })
    .loose()
    .parse(JSON.parse(await readFile(journalPath, 'utf8')));
  const end = journal.entries.findIndex((entry) => entry.tag === tag) + 1;
  expect(end).toBeGreaterThan(0);
  await writeFile(
    journalPath,
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, end) }),
  );
  return folder;
}

beforeAll(async () => {
  await asAdmin(`CREATE DATABASE "${database}"`);
  pool = new Pool({ connectionString: databaseUrl.href });
  earlier = await migrationsThrough('0002_flags');
  tested = await migrationsThrough('0003_flag_versions');
});

afterAll(async () => {
  await pool.end();
  await rm(earlier, { recursive: true, force: true });
  await rm(tested, { recursive: true, force: true });
  await asAdmin(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
});

const ROLLOUT = {
  kind: 'rollout',
  bucketingKey: 'userId',
  splits: [
    { variant: 'one-page', weight: 5000 },
    { variant: 'steps', weight: 5000 },
  ],
};

describe('migration 0003_flag_versions', () => {
  it('publishes version 1 of every existing flag from its state and counts it in the revision', async () => {
    await migrate(drizzle(pool), { migrationsFolder: earlier });
    await pool.query(`
      INSERT INTO projects (id, key, name) VALUES
        ('00000000-0000-4000-8000-000000000001', 'cartly', 'Cartly'),
        ('00000000-0000-4000-8000-000000000002', 'empty', 'Empty');
      INSERT INTO environments (id, project_id, key, production, position) VALUES
        ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000001', 'dev', false, 0),
        ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-000000000001', 'production', true, 1),
        ('00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-000000000002', 'dev', false, 0);
      INSERT INTO flags (id, project_id, key, name, type, source, variants, off_variant, salt) VALUES
        ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001',
         'new-checkout', 'New checkout', 'boolean', 'admin',
         '[{"key":"true","value":true},{"key":"false","value":false}]', 'false', 'salt-one'),
        ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000001',
         'checkout-layout', 'Checkout layout', 'string', 'admin',
         '[{"key":"one-page","value":"One page"},{"key":"steps","value":"Steps"}]', 'one-page',
         'salt-two');
      INSERT INTO flag_environments (flag_id, environment_id, enabled, killed_at, default_outcome) VALUES
        ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000000a', true, null,
         '{"kind":"variant","variant":"true"}'),
        ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000000b', false, now(),
         '{"kind":"variant","variant":"true"}'),
        ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-00000000000a', false, null,
         '${JSON.stringify(ROLLOUT)}'),
        ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-00000000000b', true, null,
         '${JSON.stringify(ROLLOUT)}');
    `);

    await migrate(drizzle(pool), { migrationsFolder: tested });

    const versions = await pool.query<{
      flag: string;
      environment: string;
      version: number;
      change: string;
      snapshot: unknown;
    }>(`
      SELECT f.key AS flag, e.key AS environment, v.version, v.change, v.snapshot
      FROM flag_versions v
      JOIN flags f ON f.id = v.flag_id
      JOIN environments e ON e.id = v.environment_id
      ORDER BY f.key, e.position
    `);
    const boolean = {
      key: 'new-checkout',
      type: 'boolean',
      variants: [
        { key: 'true', value: true },
        { key: 'false', value: false },
      ],
      offVariant: 'false',
      salt: 'salt-one',
      rules: [],
      defaultOutcome: { kind: 'variant', variant: 'true' },
      minFormatVersion: 1,
    };
    const string = {
      key: 'checkout-layout',
      type: 'string',
      variants: [
        { key: 'one-page', value: 'One page' },
        { key: 'steps', value: 'Steps' },
      ],
      offVariant: 'one-page',
      salt: 'salt-two',
      rules: [],
      defaultOutcome: ROLLOUT,
      minFormatVersion: 1,
    };
    expect(versions.rows).toEqual([
      {
        flag: 'checkout-layout',
        environment: 'dev',
        version: 1,
        change: 'create',
        snapshot: { ...string, enabled: false },
      },
      {
        flag: 'checkout-layout',
        environment: 'production',
        version: 1,
        change: 'create',
        snapshot: { ...string, enabled: true },
      },
      {
        flag: 'new-checkout',
        environment: 'dev',
        version: 1,
        change: 'create',
        snapshot: { ...boolean, enabled: true },
      },
      {
        flag: 'new-checkout',
        environment: 'production',
        version: 1,
        change: 'create',
        snapshot: { ...boolean, enabled: false },
      },
    ]);
    for (const { snapshot } of versions.rows) {
      expect(flagConfigSchema.parse(snapshot)).toEqual(snapshot);
    }

    const states = await pool.query('SELECT DISTINCT version, rules FROM flag_environments');
    expect(states.rows).toEqual([{ version: 1, rules: [] }]);

    const revisions = await pool.query(
      'SELECT key, revision FROM environments ORDER BY project_id, position',
    );
    expect(revisions.rows).toEqual([
      { key: 'dev', revision: 2 },
      { key: 'production', revision: 2 },
      { key: 'dev', revision: 0 },
    ]);
  });
});
