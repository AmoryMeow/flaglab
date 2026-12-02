import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testServices } from '#src/testing/integration/services.js';

let pool: Pool;

beforeAll(() => {
  pool = new Pool({ connectionString: testServices().databaseUrl });
});

afterAll(async () => {
  await pool.end();
});

describe('the migrated schema', () => {
  // Errors from PostgreSQL are logged and mapped to API errors by constraint name.
  it('names the constraints of projects and environments', async () => {
    const { rows } = await pool.query<{ name: string; type: string }>(
      `SELECT conname AS name, contype AS type FROM pg_constraint
       WHERE conrelid IN ('projects'::regclass, 'environments'::regclass)
         AND contype IN ('p', 'u', 'f')
       ORDER BY conname`,
    );
    expect(rows).toEqual([
      { name: 'environments_pkey', type: 'p' },
      { name: 'environments_project_id_fkey', type: 'f' },
      { name: 'environments_project_id_key_unique', type: 'u' },
      { name: 'projects_key_unique', type: 'u' },
      { name: 'projects_pkey', type: 'p' },
    ]);
  });
});
