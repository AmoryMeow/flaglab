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
  it('names the constraints of projects, environments, API keys and flags', async () => {
    const { rows } = await pool.query<{ name: string; type: string }>(
      `SELECT conname AS name, contype AS type FROM pg_constraint
       WHERE conrelid IN ('projects'::regclass, 'environments'::regclass, 'api_keys'::regclass,
                         'flags'::regclass, 'flag_environments'::regclass,
                         'flag_versions'::regclass)
         AND contype IN ('p', 'u', 'f', 'c')
       ORDER BY conname`,
    );
    expect(rows).toEqual([
      { name: 'api_keys_environment_id_fkey', type: 'f' },
      { name: 'api_keys_key_hash_unique', type: 'u' },
      { name: 'api_keys_pkey', type: 'p' },
      { name: 'api_keys_type_check', type: 'c' },
      { name: 'environments_pkey', type: 'p' },
      { name: 'environments_project_id_fkey', type: 'f' },
      { name: 'environments_project_id_key_unique', type: 'u' },
      { name: 'flag_environments_environment_id_fkey', type: 'f' },
      { name: 'flag_environments_flag_id_fkey', type: 'f' },
      { name: 'flag_environments_pkey', type: 'p' },
      { name: 'flag_versions_flag_environment_fkey', type: 'f' },
      { name: 'flag_versions_pkey', type: 'p' },
      { name: 'flag_versions_restored_version_check', type: 'c' },
      { name: 'flags_pkey', type: 'p' },
      { name: 'flags_project_id_fkey', type: 'f' },
      { name: 'flags_project_id_key_unique', type: 'u' },
      { name: 'flags_source_check', type: 'c' },
      { name: 'flags_type_check', type: 'c' },
      { name: 'projects_key_unique', type: 'u' },
      { name: 'projects_pkey', type: 'p' },
    ]);
  });
});
