import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { ApiKeysService } from '#src/api-keys/api-keys.service.js';
import { ProblemException } from '#src/errors/problem.js';

const ENVIRONMENT_ID = '00000000-0000-4000-8000-000000000002';
const KEY_ID = '00000000-0000-4000-8000-000000000003';

// An api_keys row as pg returns it to Drizzle: values in column order.
const ROW = [
  KEY_ID,
  ENVIRONMENT_ID,
  'server',
  'Backend',
  Buffer.alloc(32),
  'x9Qa',
  '2026-12-05 11:00:00+00',
  null,
];

type Answers = { count?: number; updated?: unknown[]; existing?: unknown[]; inserted?: unknown[] };

// A pool that answers each kind of statement with fixed rows and records what ran; Drizzle runs
// both plain queries and transactions on it.
function serviceAnswering({
  count = 0,
  updated = [ROW],
  existing = [ROW],
  inserted = [ROW],
}: Answers): { service: ApiKeysService; statements: string[] } {
  const statements: string[] = [];
  const query = (config: { text: string } | string) => {
    const text = typeof config === 'string' ? config : config.text;
    statements.push(text);
    const rows = text.startsWith('select count(*)')
      ? [{ count: String(count) }]
      : text.startsWith('update')
        ? updated
        : text.startsWith('insert')
          ? inserted
          : text.startsWith('select')
            ? existing
            : [];
    return Promise.resolve({ rows, fields: [] });
  };
  const client = { query, release: () => undefined };
  const pool = Object.assign(new Pool(), { query, connect: () => Promise.resolve(client) });
  return { service: new ApiKeysService(drizzle(pool)), statements };
}

const ran = (statements: string[], kind: string): boolean =>
  statements.some((text) => text.startsWith(kind));

describe('creating a key', () => {
  it('locks the environment, then inserts a key and returns its plaintext', async () => {
    const { service, statements } = serviceAnswering({ count: 9 });
    const created = await service.create(ENVIRONMENT_ID, { type: 'server', name: 'Backend' });
    expect(created.key).toMatch(/^flaglab_server_[A-Za-z0-9_-]{43}$/);
    expect(created.row).toMatchObject({ id: KEY_ID, revokedAt: null });
    const lock = statements.findIndex((text) => text.endsWith('for update'));
    const insert = statements.findIndex((text) => text.startsWith('insert'));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(lock).toBeLessThan(insert);
  });

  it('answers 409 API_KEY_LIMIT_REACHED at 10 keys and inserts nothing', async () => {
    const { service, statements } = serviceAnswering({ count: 10 });
    await expect(
      service.create(ENVIRONMENT_ID, { type: 'client', name: 'Web app' }),
    ).rejects.toEqual(new ProblemException(409, 'API_KEY_LIMIT_REACHED'));
    expect(ran(statements, 'insert')).toBe(false);
  });

  it('fails when the insert returns no row', async () => {
    const { service } = serviceAnswering({ inserted: [] });
    await expect(
      service.create(ENVIRONMENT_ID, { type: 'client', name: 'Web app' }),
    ).rejects.toThrow('returned no row');
  });
});

describe('revoking a key', () => {
  it('revokes a key that is not revoked without looking it up', async () => {
    const { service, statements } = serviceAnswering({});
    await expect(service.revoke(ENVIRONMENT_ID, KEY_ID)).resolves.toBeUndefined();
    expect(ran(statements, 'select')).toBe(false);
  });

  it('succeeds again for a key revoked before', async () => {
    const { service } = serviceAnswering({ updated: [] });
    await expect(service.revoke(ENVIRONMENT_ID, KEY_ID)).resolves.toBeUndefined();
  });

  it('answers 404 API_KEY_NOT_FOUND for a key that does not exist', async () => {
    const { service } = serviceAnswering({ updated: [], existing: [] });
    await expect(service.revoke(ENVIRONMENT_ID, KEY_ID)).rejects.toEqual(
      new ProblemException(404, 'API_KEY_NOT_FOUND'),
    );
  });
});

describe('rotating a key', () => {
  it('creates a key with the type and name of the revoked one', async () => {
    const { service, statements } = serviceAnswering({});
    const created = await service.rotate(ENVIRONMENT_ID, KEY_ID);
    expect(created.key).toMatch(/^flaglab_server_/);
    expect(ran(statements, 'insert')).toBe(true);
  });

  it('answers 409 API_KEY_REVOKED for a revoked key and creates nothing', async () => {
    const { service, statements } = serviceAnswering({ updated: [] });
    await expect(service.rotate(ENVIRONMENT_ID, KEY_ID)).rejects.toEqual(
      new ProblemException(409, 'API_KEY_REVOKED'),
    );
    expect(ran(statements, 'insert')).toBe(false);
  });

  it('answers 404 API_KEY_NOT_FOUND for a key that does not exist', async () => {
    const { service } = serviceAnswering({ updated: [], existing: [] });
    await expect(service.rotate(ENVIRONMENT_ID, KEY_ID)).rejects.toEqual(
      new ProblemException(404, 'API_KEY_NOT_FOUND'),
    );
  });

  it('fails when the insert returns no row', async () => {
    const { service } = serviceAnswering({ inserted: [] });
    await expect(service.rotate(ENVIRONMENT_ID, KEY_ID)).rejects.toThrow('returned no row');
  });
});

describe('finding the client of a key by its hash', () => {
  it('returns the project, environment and type of a key that is not revoked', async () => {
    const projectId = '00000000-0000-4000-8000-000000000001';
    const { service, statements } = serviceAnswering({
      existing: [[projectId, ENVIRONMENT_ID, 'client']],
    });
    await expect(service.findActiveByHash(Buffer.alloc(32))).resolves.toEqual({
      projectId,
      environmentId: ENVIRONMENT_ID,
      keyType: 'client',
    });
    expect(statements.at(-1)).toMatch(/"revoked_at" is null/);
  });

  it('returns undefined for a hash it does not find', async () => {
    const { service } = serviceAnswering({ existing: [] });
    await expect(service.findActiveByHash(Buffer.alloc(32))).resolves.toBeUndefined();
  });
});
