import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { SdkConfigService } from '#src/sdk/sdk-config.service.js';

const ENVIRONMENT_ID = '00000000-0000-4000-8000-00000000000a';
const SNAPSHOT = { key: 'checkout', minFormatVersion: 1 };

// A pool that answers every statement with the given rows (values in select order) and records it.
function serviceAnswering(rows: unknown[][]): {
  service: SdkConfigService;
  statements: string[];
} {
  const statements: string[] = [];
  const query = (config: { text: string } | string) => {
    statements.push(typeof config === 'string' ? config : config.text);
    return Promise.resolve({ rows, fields: [] });
  };
  const pool = Object.assign(new Pool(), { query });
  return { service: new SdkConfigService(drizzle(pool)), statements };
}

describe('the SDK configuration service', () => {
  it('reads the revision and the flags in one statement, so they come from one snapshot', async () => {
    const { service, statements } = serviceAnswering([
      [4, 'checkout', SNAPSHOT],
      [4, null, null],
    ]);
    await expect(service.config(ENVIRONMENT_ID)).resolves.toEqual({
      formatVersion: 1,
      revision: 4,
      flags: { checkout: SNAPSHOT },
    });
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/"flags"\."archived_at" is null/);
  });

  it('answers an environment without flags with no flags', async () => {
    const { service } = serviceAnswering([[0, null, null]]);
    await expect(service.config(ENVIRONMENT_ID)).resolves.toEqual({
      formatVersion: 1,
      revision: 0,
      flags: {},
    });
  });

  it('reads only the revision for a conditional request', async () => {
    const { service, statements } = serviceAnswering([[9]]);
    await expect(service.revision(ENVIRONMENT_ID)).resolves.toBe(9);
    expect(statements[0]).toMatch(/^select "revision" from "environments"/);
  });

  it.each([
    ['config', (service: SdkConfigService) => service.config(ENVIRONMENT_ID)],
    ['revision', (service: SdkConfigService) => service.revision(ENVIRONMENT_ID)],
  ])('fails in %s when the environment of the key is gone', async (_label, run) => {
    const { service } = serviceAnswering([]);
    await expect(run(service)).rejects.toThrow(
      'The environment of an active API key was not found',
    );
  });
});
