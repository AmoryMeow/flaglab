import { drizzle } from 'drizzle-orm/node-postgres';
import { DatabaseError, Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { ProblemException } from '#src/errors/problem.js';
import { type CreateFlagInput, FlagsService } from '#src/flags/flags.service.js';

const PROJECT_ID = '00000000-0000-4000-8000-000000000001';
const FLAG_ID = '00000000-0000-4000-8000-000000000005';
const ENVIRONMENT_IDS = [
  '00000000-0000-4000-8000-00000000000a',
  '00000000-0000-4000-8000-00000000000b',
];

const OUTCOME = { kind: 'variant', variant: 'true' } as const;

const BOOLEAN_INPUT: CreateFlagInput = {
  type: 'boolean',
  key: 'new-checkout',
  name: 'New checkout',
  offVariant: 'false',
  defaultOutcome: OUTCOME,
};

const STRING_VARIANTS = [
  { key: 'one-page', value: 'One page' },
  { key: 'steps', value: 'Steps' },
];

const STRING_INPUT: CreateFlagInput = {
  type: 'string',
  key: 'checkout-layout',
  name: 'Checkout layout',
  variants: STRING_VARIANTS,
  offVariant: 'one-page',
  defaultOutcome: { kind: 'variant', variant: 'steps' },
};

// A flags row as pg returns it to Drizzle: values in column order.
const FLAG_ROW = [
  FLAG_ID,
  PROJECT_ID,
  'new-checkout',
  'New checkout',
  null,
  null,
  'boolean',
  'admin',
  [
    { key: 'true', value: true },
    { key: 'false', value: false },
  ],
  'false',
  'Jm3x0pQe5kq9VZb1n2sT4w',
  null,
  '2026-12-06 10:00:00+00',
];

// A state row in the order of the select in find(): environment key, enabled, killedAt, outcome.
const STATE_ROWS = [
  ['dev', false, null, OUTCOME],
  ['production', false, null, OUTCOME],
];

type Answers = { inserted?: unknown[]; found?: unknown[]; failure?: Error };

function uniqueViolation(constraint: string): DatabaseError {
  return Object.assign(new DatabaseError('duplicate key value', 0, 'error'), {
    code: '23505',
    constraint,
  });
}

// A pool that answers each statement by the table it reads or writes and records what ran, with
// the parameters of each; Drizzle runs both plain queries and transactions on it.
function serviceAnswering({ inserted = [FLAG_ROW], found = [FLAG_ROW], failure }: Answers): {
  service: FlagsService;
  statements: { text: string; values: unknown[] }[];
} {
  const statements: { text: string; values: unknown[] }[] = [];
  const query = (config: { text: string; values?: unknown[] } | string, params?: unknown[]) => {
    const text = typeof config === 'string' ? config : config.text;
    const values = params ?? (typeof config === 'string' ? [] : (config.values ?? []));
    statements.push({ text, values });
    if (failure !== undefined && text.startsWith('insert into "flags"')) {
      return Promise.reject(failure);
    }
    const rows = text.startsWith('insert into "flags"')
      ? inserted
      : text.includes('from "environments"')
        ? ENVIRONMENT_IDS.map((id) => [id])
        : text.includes('from "flag_environments"')
          ? STATE_ROWS
          : text.includes('from "flags"')
            ? found
            : [];
    return Promise.resolve({ rows, fields: [] });
  };
  const client = { query, release: () => undefined };
  const pool = Object.assign(new Pool(), { query, connect: () => Promise.resolve(client) });
  return { service: new FlagsService(drizzle(pool)), statements };
}

const insertInto = (statements: { text: string; values: unknown[] }[], table: string) =>
  statements.find(({ text }) => text.startsWith(`insert into "${table}"`));

describe('creating a flag', () => {
  it('inserts the flag and one state per environment, then returns it as find() does', async () => {
    const { service, statements } = serviceAnswering({});
    const created = await service.create(PROJECT_ID, BOOLEAN_INPUT);
    expect(created.flag).toMatchObject({ id: FLAG_ID, key: 'new-checkout' });
    expect(created.states).toEqual([
      { environment: 'dev', enabled: false, killedAt: null, defaultOutcome: OUTCOME },
      { environment: 'production', enabled: false, killedAt: null, defaultOutcome: OUTCOME },
    ]);
    const states = insertInto(statements, 'flag_environments');
    for (const id of ENVIRONMENT_IDS) {
      expect(states?.values).toContain(id);
    }
  });

  it('gives a boolean flag the variants true and false, the source admin and a random salt', async () => {
    const { service, statements } = serviceAnswering({});
    await service.create(PROJECT_ID, BOOLEAN_INPUT);
    const values = insertInto(statements, 'flags')?.values ?? [];
    expect(values).toContain(
      JSON.stringify([
        { key: 'true', value: true },
        { key: 'false', value: false },
      ]),
    );
    expect(values).toContain('admin');
    expect(values.some((value) => typeof value === 'string' && /^[\w-]{22}$/.test(value))).toBe(
      true,
    );
  });

  it('stores the variants of a string flag from the request', async () => {
    const { service, statements } = serviceAnswering({});
    await service.create(PROJECT_ID, STRING_INPUT);
    expect(insertInto(statements, 'flags')?.values).toContain(JSON.stringify(STRING_VARIANTS));
  });

  it('answers 409 FLAG_KEY_TAKEN when the key is taken in the project', async () => {
    const { service } = serviceAnswering({
      failure: uniqueViolation('flags_project_id_key_unique'),
    });
    await expect(service.create(PROJECT_ID, BOOLEAN_INPUT)).rejects.toEqual(
      new ProblemException(409, 'FLAG_KEY_TAKEN'),
    );
  });

  it('passes on any other database error', async () => {
    const failure = uniqueViolation('flags_pkey');
    const { service } = serviceAnswering({ failure });
    await expect(service.create(PROJECT_ID, BOOLEAN_INPUT)).rejects.toMatchObject({
      cause: failure,
    });
  });

  it('fails when the insert returns no row', async () => {
    const { service } = serviceAnswering({ inserted: [] });
    await expect(service.create(PROJECT_ID, BOOLEAN_INPUT)).rejects.toThrow('returned no row');
  });

  it('fails when the flag it created cannot be read back', async () => {
    const { service } = serviceAnswering({ found: [] });
    await expect(service.create(PROJECT_ID, BOOLEAN_INPUT)).rejects.toThrow('was not found');
  });
});

describe('finding a flag', () => {
  it('returns undefined and reads no states when the project has no such flag', async () => {
    const { service, statements } = serviceAnswering({ found: [] });
    await expect(service.find(PROJECT_ID, 'nope')).resolves.toBeUndefined();
    expect(statements.some(({ text }) => text.includes('from "flag_environments"'))).toBe(false);
  });
});
