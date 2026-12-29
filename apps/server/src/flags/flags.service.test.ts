import { drizzle } from 'drizzle-orm/node-postgres';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';
import { DatabaseError, Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { ProblemException } from '#src/errors/problem.js';
import {
  type CreateFlagInput,
  FlagsService,
  type UpdateTargetingInput,
} from '#src/flags/flags.service.js';
import { RevisionAnnouncer } from '#src/revisions/revision-announcer.js';

const PROJECT_ID = '00000000-0000-4000-8000-000000000001';
const FLAG_ID = '00000000-0000-4000-8000-000000000005';
const ENVIRONMENT_IDS = [
  '00000000-0000-4000-8000-00000000000a',
  '00000000-0000-4000-8000-00000000000b',
];
const ENVIRONMENT_KEYS = ['dev', 'production'];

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

// A state row in the order of the select in find(): environment key, enabled, killedAt, outcome,
// version, rules.
const STATE_ROWS = [
  ['dev', false, null, OUTCOME, 1, []],
  ['production', false, null, OUTCOME, 1, []],
];

// The rows that UPDATE flag_environments ... RETURNING gives back when a publish raises the versions.
const statesWith = (outcome: unknown) =>
  ENVIRONMENT_IDS.map((id) => [FLAG_ID, id, false, null, outcome, [], 1]);

type Answers = {
  inserted?: unknown[];
  found?: unknown[];
  outcomes?: unknown[];
  pageStates?: unknown[];
  changed?: string[];
  published?: unknown[];
  versions?: unknown[];
  failure?: Error;
};

function uniqueViolation(constraint: string): DatabaseError {
  return Object.assign(new DatabaseError('duplicate key value', 0, 'error'), {
    code: '23505',
    constraint,
  });
}

// The environments announced after the transaction committed, in order.
function announcedAfterCommit(statements: { text: string }[]): string[] {
  const commit = statements.findIndex(({ text }) => text === 'commit');
  return statements
    .slice(commit + 1)
    .filter(({ text }) => text.startsWith('publish revisions:'))
    .map(({ text }) => text.slice('publish revisions:'.length));
}

// A pool that answers each statement by the table it reads or writes and records what ran, with
// the parameters of each; Drizzle runs both plain queries and transactions on it.
function serviceAnswering({
  inserted = [FLAG_ROW],
  found = [FLAG_ROW],
  outcomes = [],
  pageStates = [],
  changed = [],
  published = statesWith(OUTCOME),
  versions = [],
  failure,
}: Answers): {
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
      : text.includes('from "flag_versions"')
        ? versions
        : text.startsWith('update "flag_environments" set "version"')
          ? published
          : text.startsWith('update "flag_environments" set "enabled"')
            ? changed.map((id) => [id])
            : text.startsWith('select "environment_id" from "flag_environments"')
              ? ENVIRONMENT_IDS.map((id) => [id])
              : text.startsWith('update "environments" set "revision"')
                ? ENVIRONMENT_IDS.map((id) => [id, 2])
                : text.includes('from "environments"')
                  ? ENVIRONMENT_IDS.map((id, index) => [id, ENVIRONMENT_KEYS[index]])
                  : text.includes('from "flag_environments"')
                    ? text.includes(' in (')
                      ? pageStates
                      : text.includes('"enabled"')
                        ? STATE_ROWS
                        : outcomes
                    : text.includes('from "flags"')
                      ? found
                      : [];
    return Promise.resolve({ rows, fields: [] });
  };
  const client = { query, release: () => undefined };
  const pool = Object.assign(new Pool(), { query, connect: () => Promise.resolve(client) });
  const db = drizzle(pool);
  const redis = Object.assign(new Redis({ lazyConnect: true }), {
    publish: (channel: string, message: string) => {
      statements.push({ text: `publish ${channel}`, values: [message] });
      return Promise.resolve(1);
    },
  });
  const announcer = new RevisionAnnouncer(db, redis, new PinoLogger({}));
  return { service: new FlagsService(db, announcer), statements };
}

const insertInto = (statements: { text: string; values: unknown[] }[], table: string) =>
  statements.find(({ text }) => text.startsWith(`insert into "${table}"`));

describe('creating a flag', () => {
  it('inserts the flag and one state per environment, then returns it as find() does', async () => {
    const { service, statements } = serviceAnswering({});
    const created = await service.create(PROJECT_ID, BOOLEAN_INPUT);
    expect(created.flag).toMatchObject({ id: FLAG_ID, key: 'new-checkout' });
    expect(created.states).toEqual([
      {
        environment: 'dev',
        enabled: false,
        killedAt: null,
        defaultOutcome: OUTCOME,
        version: 1,
        rules: [],
      },
      {
        environment: 'production',
        enabled: false,
        killedAt: null,
        defaultOutcome: OUTCOME,
        version: 1,
        rules: [],
      },
    ]);
    const states = insertInto(statements, 'flag_environments');
    for (const id of ENVIRONMENT_IDS) {
      expect(states?.values).toContain(id);
    }
  });

  it('publishes a version in every environment and raises their revisions', async () => {
    const { service, statements } = serviceAnswering({});
    await service.create(PROJECT_ID, BOOLEAN_INPUT);
    const versions = insertInto(statements, 'flag_versions')?.values ?? [];
    for (const id of ENVIRONMENT_IDS) {
      expect(versions).toContain(id);
    }
    expect(versions.filter((value) => value === 'create')).toHaveLength(ENVIRONMENT_IDS.length);
    const revisions = statements.find(({ text }) => text.startsWith('update "environments"'));
    expect(revisions?.values).toEqual(ENVIRONMENT_IDS);
    expect(announcedAfterCommit(statements)).toEqual(ENVIRONMENT_IDS);
  });

  it('announces the revisions an archive raises once it commits', async () => {
    const { service, statements } = serviceAnswering({});
    await service.archive(PROJECT_ID, 'new-checkout');
    expect(announcedAfterCommit(statements)).toEqual(ENVIRONMENT_IDS);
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

const STRING_ROW = [
  FLAG_ID,
  PROJECT_ID,
  'layout',
  'Layout',
  null,
  null,
  'string',
  'admin',
  [
    { key: 'a', value: 'A' },
    { key: 'b', value: 'B' },
    { key: 'c', value: 'C' },
  ],
  'a',
  'Jm3x0pQe5kq9VZb1n2sT4w',
  null,
  '2026-12-06 10:00:00+00',
];

const variantsWithout = (removed: string) =>
  [
    { key: 'a', value: 'A' },
    { key: 'b', value: 'B' },
    { key: 'c', value: 'C' },
  ].filter(({ key }) => key !== removed);

const updated = (statements: { text: string }[]): string | undefined =>
  statements.find(({ text }) => text.startsWith('update "flags"'))?.text;

describe('updating a flag', () => {
  it('locks the flag before it checks anything, and writes only the fields it was sent', async () => {
    const { service, statements } = serviceAnswering({ found: [STRING_ROW] });
    await service.update(PROJECT_ID, 'layout', { name: 'Renamed' });
    const lock = statements.findIndex(({ text }) => text.endsWith('for update'));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(statements.findIndex(({ text }) => text.startsWith('update "flags"'))).toBeGreaterThan(
      lock,
    );
    expect(updated(statements)).toMatch(/set "name" = \$1 where/);
  });

  it('returns undefined and writes nothing when the project has no such flag', async () => {
    const { service, statements } = serviceAnswering({ found: [] });
    await expect(service.update(PROJECT_ID, 'nope', { name: 'X' })).resolves.toBeUndefined();
    expect(updated(statements)).toBeUndefined();
  });

  it.each([
    [
      'an archived flag',
      [...STRING_ROW.slice(0, 11), '2026-12-06 11:00:00+00', STRING_ROW[12]],
      { name: 'X' },
      new ProblemException(409, 'FLAG_ARCHIVED'),
    ],
    [
      'variants for a boolean flag',
      FLAG_ROW,
      { variants: variantsWithout('c') },
      new ProblemException(400, 'BOOLEAN_VARIANTS_FIXED'),
    ],
    [
      'an off variant the flag does not declare',
      STRING_ROW,
      { offVariant: 'z' },
      new ProblemException(400, 'UNKNOWN_VARIANT', 'Variant z is not declared'),
    ],
    [
      'removing the off variant it keeps',
      STRING_ROW,
      { variants: variantsWithout('a') },
      new ProblemException(409, 'VARIANT_IN_USE', 'Variant a is the off variant'),
    ],
  ])('refuses %s and writes nothing', async (_label, row, input, problem) => {
    const { service, statements } = serviceAnswering({ found: [row] });
    await expect(service.update(PROJECT_ID, 'layout', input)).rejects.toEqual(problem);
    expect(updated(statements)).toBeUndefined();
  });

  it('refuses to remove a variant a rollout in some environment uses, even at weight 0', async () => {
    const rollout = {
      kind: 'rollout',
      bucketingKey: 'userId',
      splits: [
        { variant: 'b', weight: 10000 },
        { variant: 'c', weight: 0 },
      ],
    };
    const { service, statements } = serviceAnswering({
      found: [STRING_ROW],
      outcomes: [
        ['dev', { kind: 'variant', variant: 'b' }, []],
        ['production', rollout, []],
      ],
    });
    await expect(
      service.update(PROJECT_ID, 'layout', { variants: variantsWithout('c') }),
    ).rejects.toEqual(
      new ProblemException(409, 'VARIANT_IN_USE', 'Variant c is the default outcome in production'),
    );
    expect(updated(statements)).toBeUndefined();
  });

  it('refuses to remove a variant a rule uses', async () => {
    const rule = { id: 'r_1', condition: [], outcome: { kind: 'variant', variant: 'c' } };
    const { service, statements } = serviceAnswering({
      found: [STRING_ROW],
      outcomes: [['production', { kind: 'variant', variant: 'b' }, [rule]]],
    });
    await expect(
      service.update(PROJECT_ID, 'layout', { variants: variantsWithout('c') }),
    ).rejects.toEqual(
      new ProblemException(409, 'VARIANT_IN_USE', 'Variant c is used by rule r_1 in production'),
    );
    expect(updated(statements)).toBeUndefined();
  });

  it('removes the old off variant when the request names a new one', async () => {
    const { service, statements } = serviceAnswering({
      found: [STRING_ROW],
      outcomes: [['production', { kind: 'variant', variant: 'b' }, []]],
      published: statesWith({ kind: 'variant', variant: 'b' }),
    });
    await service.update(PROJECT_ID, 'layout', { variants: variantsWithout('a'), offVariant: 'c' });
    expect(updated(statements)).toMatch(/set "variants" = \$1, "off_variant" = \$2 where/);
  });

  it.each([
    ['new variants', { variants: variantsWithout('c') }],
    ['a new off variant', { offVariant: 'b' }],
  ])('publishes %s in every environment', async (_label, input) => {
    const { service, statements } = serviceAnswering({
      found: [STRING_ROW],
      published: statesWith({ kind: 'variant', variant: 'b' }),
    });
    await service.update(PROJECT_ID, 'layout', input);
    expect(publishedIn(statements)).toEqual(ENVIRONMENT_IDS);
    expect(publishedChange(statements)).toBe('variants');
    expect(revisionsRaised(statements)).toEqual(ENVIRONMENT_IDS);
  });

  it.each([
    ['only the name', { name: 'Renamed', description: 'Text', owner: 'Team' }],
    ['the same variants and off variant', { variants: variantsWithout('none'), offVariant: 'a' }],
  ])('publishes nothing when it changes %s', async (_label, input) => {
    const { service, statements } = serviceAnswering({ found: [STRING_ROW] });
    await service.update(PROJECT_ID, 'layout', input);
    expect(publishedIn(statements)).toBeUndefined();
    expect(revisionsRaised(statements)).toBeUndefined();
  });
});

const ARCHIVED_ROW = [...FLAG_ROW.slice(0, 11), '2026-12-06 11:00:00+00', FLAG_ROW[12]];

const writes = (statements: { text: string; values: unknown[] }[]) =>
  statements.filter(({ text }) => text.startsWith('update '));

const publishedIn = (statements: { text: string; values: unknown[] }[]) =>
  statements
    .find(({ text }) => text.startsWith('update "flag_environments" set "version"'))
    ?.values.slice(1);

const publishedChange = (statements: { text: string; values: unknown[] }[]) =>
  insertInto(statements, 'flag_versions')?.values[3];

const revisionsRaised = (statements: { text: string; values: unknown[] }[]) =>
  statements.find(({ text }) => text.startsWith('update "environments"'))?.values;

describe('changing the state of a flag', () => {
  it('turns a flag on where it is off, clears the time it was killed and publishes there', async () => {
    const id = ENVIRONMENT_IDS[1] ?? '';
    const { service, statements } = serviceAnswering({ changed: [id] });
    await service.setEnabled(PROJECT_ID, 'new-checkout', id, true);
    expect(writes(statements)[0]).toEqual({
      text: expect.stringMatching(
        /^update "flag_environments" set "enabled" = \$1, "killed_at" = \$2 where \("flag_environments"\."flag_id" = \$3 and "flag_environments"\."environment_id" = \$4 and "flag_environments"\."enabled" = \$5\) returning "environment_id"$/,
      ),
      values: [true, null, FLAG_ID, id, false],
    });
    expect(publishedIn(statements)).toEqual([id]);
    expect(publishedChange(statements)).toBe('enable');
    expect(revisionsRaised(statements)).toEqual([id]);
  });

  it('turns a flag off where it is on, keeps the time it was killed and publishes there', async () => {
    const id = ENVIRONMENT_IDS[0] ?? '';
    const { service, statements } = serviceAnswering({ changed: [id] });
    await service.setEnabled(PROJECT_ID, 'new-checkout', id, false);
    expect(writes(statements)[0]).toEqual({
      text: expect.stringMatching(/^update "flag_environments" set "enabled" = \$1 where/),
      values: [false, FLAG_ID, id, true],
    });
    expect(publishedChange(statements)).toBe('disable');
  });

  it.each([
    ['turning on a flag that is on', true],
    ['turning off a flag that is off', false],
  ])('publishes nothing when %s', async (_label, enabled) => {
    const { service, statements } = serviceAnswering({});
    await service.setEnabled(PROJECT_ID, 'new-checkout', ENVIRONMENT_IDS[0] ?? '', enabled);
    expect(publishedIn(statements)).toBeUndefined();
    expect(revisionsRaised(statements)).toBeUndefined();
  });

  it.each([
    [
      'turning on',
      (service: FlagsService) =>
        service.setEnabled(PROJECT_ID, 'new-checkout', ENVIRONMENT_IDS[0] ?? '', true),
    ],
    [
      'killing',
      (service: FlagsService) =>
        service.kill(PROJECT_ID, 'new-checkout', { allEnvironments: true }),
    ],
    ['archiving', (service: FlagsService) => service.archive(PROJECT_ID, 'new-checkout')],
  ])('locks the flag before %s it', async (_label, run) => {
    const { service, statements } = serviceAnswering({ changed: ENVIRONMENT_IDS });
    await run(service);
    const lock = statements.findIndex(({ text }) => text.endsWith('for update'));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(statements.findIndex(({ text }) => text.startsWith('update '))).toBeGreaterThan(lock);
  });

  it('locks the environments in the order of their ids before it raises their revisions', async () => {
    const { service, statements } = serviceAnswering({});
    await service.archive(PROJECT_ID, 'new-checkout');
    const lock = statements.findIndex(({ text }) =>
      /from "environments" where .* order by "environments"\."id" for no key update$/.test(text),
    );
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(
      statements.findIndex(({ text }) => text.startsWith('update "environments"')),
    ).toBeGreaterThan(lock);
  });

  it.each([
    ['the named environments', { environments: ['production'] }, [ENVIRONMENT_IDS[1]]],
    ['every environment', { allEnvironments: true as const }, ENVIRONMENT_IDS],
  ])('kills a flag in %s where it is on', async (_label, input, ids) => {
    const { service, statements } = serviceAnswering({});
    await service.kill(PROJECT_ID, 'new-checkout', input);
    const [kill] = writes(statements);
    expect(kill?.text).toMatch(
      /^update "flag_environments" set "enabled" = \$1, "killed_at" = \$2 where .* in \(.*\) and "flag_environments"\."enabled" = \$\d+\) returning "environment_id"$/,
    );
    expect(kill?.values).toEqual([false, expect.any(String), FLAG_ID, ...ids, true]);
  });

  it('publishes a kill only where the flag was on', async () => {
    const id = ENVIRONMENT_IDS[1] ?? '';
    const { service, statements } = serviceAnswering({ changed: [id] });
    await service.kill(PROJECT_ID, 'new-checkout', { allEnvironments: true });
    expect(publishedIn(statements)).toEqual([id]);
    expect(publishedChange(statements)).toBe('kill');
    expect(revisionsRaised(statements)).toEqual([id]);
  });

  it('publishes nothing when the flag is off everywhere it is killed', async () => {
    const { service, statements } = serviceAnswering({});
    await service.kill(PROJECT_ID, 'new-checkout', { allEnvironments: true });
    expect(publishedIn(statements)).toBeUndefined();
    expect(revisionsRaised(statements)).toBeUndefined();
  });

  it('refuses to kill in an environment the project lacks, and writes nothing', async () => {
    const { service, statements } = serviceAnswering({});
    await expect(
      service.kill(PROJECT_ID, 'new-checkout', { environments: ['dev', 'qa'] }),
    ).rejects.toEqual(
      new ProblemException(400, 'UNKNOWN_ENVIRONMENT', 'Environment qa does not exist'),
    );
    expect(writes(statements)).toEqual([]);
  });

  it('archives an active flag and raises every revision without a new version', async () => {
    const { service, statements } = serviceAnswering({});
    await service.archive(PROJECT_ID, 'new-checkout');
    expect(writes(statements)[0]).toEqual({
      text: expect.stringMatching(/^update "flags" set "archived_at" = \$1 where/),
      values: [expect.any(String), FLAG_ID],
    });
    expect(publishedIn(statements)).toBeUndefined();
    expect(revisionsRaised(statements)).toEqual(ENVIRONMENT_IDS);
  });

  it('brings an archived flag back, off and not killed everywhere, and publishes it everywhere', async () => {
    const { service, statements } = serviceAnswering({ found: [ARCHIVED_ROW] });
    await service.unarchive(PROJECT_ID, 'new-checkout');
    expect(writes(statements).slice(0, 2)).toEqual([
      {
        text: expect.stringMatching(/^update "flags" set "archived_at" = \$1 where/),
        values: [null, FLAG_ID],
      },
      {
        text: expect.stringMatching(
          /^update "flag_environments" set "enabled" = \$1, "killed_at" = \$2 where "flag_environments"\."flag_id" = \$3$/,
        ),
        values: [false, null, FLAG_ID],
      },
    ]);
    expect(publishedIn(statements)).toEqual(ENVIRONMENT_IDS);
    expect(publishedChange(statements)).toBe('unarchive');
  });

  it.each([
    ['archives a flag that is archived already', ARCHIVED_ROW, 'archive'],
    ['unarchives a flag that is active', FLAG_ROW, 'unarchive'],
  ] as const)('writes nothing when it %s', async (_label, row, method) => {
    const { service, statements } = serviceAnswering({ found: [row] });
    await expect(service[method](PROJECT_ID, 'new-checkout')).resolves.toMatchObject({
      flag: { id: FLAG_ID },
    });
    expect(writes(statements)).toEqual([]);
  });

  it('refuses to change the state of an archived flag', async () => {
    const { service, statements } = serviceAnswering({ found: [ARCHIVED_ROW] });
    await expect(
      service.setEnabled(PROJECT_ID, 'new-checkout', ENVIRONMENT_IDS[0] ?? '', true),
    ).rejects.toEqual(new ProblemException(409, 'FLAG_ARCHIVED'));
    expect(writes(statements)).toEqual([]);
  });

  it('returns undefined and writes nothing when the project has no such flag', async () => {
    const { service, statements } = serviceAnswering({ found: [] });
    await expect(service.archive(PROJECT_ID, 'nope')).resolves.toBeUndefined();
    expect(writes(statements)).toEqual([]);
  });
});

const savedTargeting = (statements: { text: string; values: unknown[] }[]) =>
  statements.find(({ text }) =>
    text.startsWith('update "flag_environments" set "default_outcome" = $1, "rules" = $2'),
  );

describe('saving the targeting of a flag', () => {
  type RuleInput = UpdateTargetingInput['rules'][number];
  const RULE: RuleInput & { id: string } = {
    id: 'r_kept',
    condition: [{ attribute: 'country', operator: 'equals', value: 'DE' }],
    outcome: { kind: 'variant', variant: 'false' },
  };
  const NEW_RULE: RuleInput = {
    condition: [{ attribute: 'plan', operator: 'in', value: ['pro'] }],
    outcome: { kind: 'variant', variant: 'true' },
  };
  const environmentId = ENVIRONMENT_IDS[1] ?? '';
  const save = (service: FlagsService, input: Partial<UpdateTargetingInput> = {}) =>
    service.setTargeting(PROJECT_ID, 'new-checkout', environmentId, {
      baseVersion: 3,
      rules: [RULE, NEW_RULE],
      defaultOutcome: OUTCOME,
      ...input,
    });
  // The current state in the environment: version, rules, default outcome.
  const current = [[3, [RULE], OUTCOME]];

  it('keeps the ids of kept rules, gives new rules an id and publishes the environment', async () => {
    const { service, statements } = serviceAnswering({ outcomes: current });
    await save(service);
    const rules: unknown = JSON.parse(String(savedTargeting(statements)?.values[1]));
    expect(rules).toEqual([RULE, { ...NEW_RULE, id: expect.stringMatching(/^r_[\w-]{8}$/) }]);
    expect(publishedIn(statements)).toEqual([environmentId]);
    expect(publishedChange(statements)).toBe('targeting');
    expect(revisionsRaised(statements)).toEqual([environmentId]);
  });

  it('locks the flag before it reads the current version', async () => {
    const { service, statements } = serviceAnswering({ outcomes: current });
    await save(service);
    const lock = statements.findIndex(({ text }) => text.endsWith('for update'));
    const read = statements.findIndex(({ text }) => text.startsWith('select "version"'));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(read).toBeGreaterThan(lock);
  });

  it.each<[string, Partial<UpdateTargetingInput>, ProblemException]>([
    [
      'a base version other than the current one',
      { baseVersion: 2 },
      new ProblemException(409, 'VERSION_CONFLICT', 'Version 2 is not the current version', {
        currentVersion: 3,
      }),
    ],
    [
      'an id the current version does not have',
      { rules: [{ ...RULE, id: 'r_gone' }] },
      new ProblemException(400, 'UNKNOWN_RULE', 'Rule r_gone does not exist'),
    ],
    [
      'a rule that names an undeclared variant',
      { rules: [{ ...NEW_RULE, outcome: { kind: 'variant', variant: 'maybe' } }] },
      new ProblemException(400, 'UNKNOWN_VARIANT', 'Variant maybe is not declared'),
    ],
    [
      'a default outcome that names an undeclared variant',
      {
        defaultOutcome: {
          kind: 'rollout',
          bucketingKey: 'userId',
          splits: [
            { variant: 'true', weight: 9000 },
            { variant: 'maybe', weight: 1000 },
          ],
        },
      },
      new ProblemException(400, 'UNKNOWN_VARIANT', 'Variant maybe is not declared'),
    ],
  ])('refuses %s and writes nothing', async (_label, input, problem) => {
    const { service, statements } = serviceAnswering({ outcomes: current });
    await expect(save(service, input)).rejects.toEqual(problem);
    expect(writes(statements)).toEqual([]);
  });

  it('refuses an archived flag', async () => {
    const { service } = serviceAnswering({ found: [ARCHIVED_ROW], outcomes: current });
    await expect(save(service)).rejects.toEqual(new ProblemException(409, 'FLAG_ARCHIVED'));
  });

  it('publishes nothing when the rules and the default outcome stay as they are', async () => {
    const { service, statements } = serviceAnswering({ outcomes: current });
    await save(service, { rules: [RULE] });
    expect(writes(statements)).toEqual([]);
  });

  it('publishes a new order of the same rules', async () => {
    const second = { ...RULE, id: 'r_second' };
    const { service, statements } = serviceAnswering({ outcomes: [[3, [RULE, second], OUTCOME]] });
    await save(service, { rules: [second, RULE] });
    expect(publishedChange(statements)).toBe('targeting');
  });
});

describe('rolling back a flag', () => {
  const OLD_RULE = {
    id: 'r_old',
    condition: [{ attribute: 'country', operator: 'equals', value: 'DE' }],
    outcome: { kind: 'variant', variant: 'false' },
  };
  const snapshotWith = (outcome: unknown) => ({
    key: 'new-checkout',
    type: 'boolean',
    variants: [
      { key: 'true', value: true },
      { key: 'false', value: false },
    ],
    offVariant: 'false',
    salt: 'old-salt',
    enabled: false,
    rules: [{ ...OLD_RULE, outcome }],
    defaultOutcome: OUTCOME,
    minFormatVersion: 1,
  });
  const environmentId = ENVIRONMENT_IDS[1] ?? '';
  // The current state: version 5, no rules, the default outcome.
  const current = [[5, [], OUTCOME]];
  const rollback = (service: FlagsService, version = 2, baseVersion = 5) =>
    service.rollback(PROJECT_ID, 'new-checkout', environmentId, version, baseVersion);

  it('restores the rules and the default outcome and records the restored version', async () => {
    const { service, statements } = serviceAnswering({
      outcomes: current,
      versions: [[snapshotWith(OLD_RULE.outcome)]],
    });
    await rollback(service);
    const saved = savedTargeting(statements);
    expect(JSON.parse(String(saved?.values[1]))).toEqual([OLD_RULE]);
    expect(publishedIn(statements)).toEqual([environmentId]);
    expect(publishedChange(statements)).toBe('rollback');
    // flag_id, environment_id, version, change, snapshot, restored_version
    expect(insertInto(statements, 'flag_versions')?.values[5]).toBe(2);
  });

  it.each<[string, Answers, number, ProblemException]>([
    [
      'a stale base version',
      { versions: [[snapshotWith(OLD_RULE.outcome)]] },
      4,
      new ProblemException(409, 'VERSION_CONFLICT', 'Version 4 is not the current version', {
        currentVersion: 5,
      }),
    ],
    ['an unknown version', { versions: [] }, 5, new ProblemException(404, 'VERSION_NOT_FOUND')],
    [
      'a version whose default outcome is a variant the flag no longer has',
      {
        versions: [
          [
            {
              ...snapshotWith(OLD_RULE.outcome),
              defaultOutcome: { kind: 'variant', variant: 'gone' },
            },
          ],
        ],
      },
      5,
      new ProblemException(
        409,
        'VARIANT_REMOVED',
        'Version 2 uses variant gone, which the flag no longer has',
      ),
    ],
    [
      'a version that uses a variant the flag no longer has',
      { versions: [[snapshotWith({ kind: 'variant', variant: 'gone' })]] },
      5,
      new ProblemException(
        409,
        'VARIANT_REMOVED',
        'Version 2 uses variant gone, which the flag no longer has',
      ),
    ],
  ])('refuses %s and writes nothing', async (_label, answers, baseVersion, problem) => {
    const { service, statements } = serviceAnswering({ outcomes: current, ...answers });
    await expect(rollback(service, 2, baseVersion)).rejects.toEqual(problem);
    expect(writes(statements)).toEqual([]);
  });

  it('publishes nothing when the version has the current rules and default outcome', async () => {
    const { service, statements } = serviceAnswering({
      outcomes: [[5, [OLD_RULE], OUTCOME]],
      versions: [[snapshotWith(OLD_RULE.outcome)]],
    });
    await rollback(service);
    expect(writes(statements)).toEqual([]);
  });
});

describe('reshuffling the salt of a flag', () => {
  it('stores a new random salt and publishes it in every environment', async () => {
    const { service, statements } = serviceAnswering({});
    await service.reshuffleSalt(PROJECT_ID, 'new-checkout');
    expect(writes(statements)[0]).toEqual({
      text: expect.stringMatching(/^update "flags" set "salt" = \$1 where/),
      values: [expect.stringMatching(/^[\w-]{22}$/), FLAG_ID],
    });
    expect(publishedIn(statements)).toEqual(ENVIRONMENT_IDS);
    expect(publishedChange(statements)).toBe('salt');
  });

  it('refuses an archived flag', async () => {
    const { service } = serviceAnswering({ found: [ARCHIVED_ROW] });
    await expect(service.reshuffleSalt(PROJECT_ID, 'new-checkout')).rejects.toEqual(
      new ProblemException(409, 'FLAG_ARCHIVED'),
    );
  });
});

const versionRow = (version: number): unknown[] => [
  FLAG_ID,
  ENVIRONMENT_IDS[0],
  version,
  'targeting',
  { key: 'new-checkout', salt: 'secret', variants: [], rules: [] },
  null,
  '2026-12-06 10:00:00+00',
];

describe('listing the versions of a flag', () => {
  it('reads one more version than the limit, newest first, and leaves out the salt', async () => {
    const { service, statements } = serviceAnswering({
      versions: [versionRow(5), versionRow(4), versionRow(3)],
    });
    const found = await service.listVersions(PROJECT_ID, 'new-checkout', ENVIRONMENT_IDS[0] ?? '', {
      limit: 2,
      before: 6,
    });
    const read = statements.find(({ text }) => text.includes('from "flag_versions"'));
    expect(read?.text).toMatch(
      /"version" < \$3\) order by "flag_versions"\."version" desc limit \$4$/,
    );
    expect(read?.values).toEqual([FLAG_ID, ENVIRONMENT_IDS[0], 6, 3]);
    expect(found?.more).toBe(true);
    expect(found?.page.map(({ version }) => version)).toEqual([5, 4]);
    expect(found?.page[0]).toEqual({
      version: 5,
      publishedAt: '2026-12-06T10:00:00.000Z',
      change: 'targeting',
      restoredVersion: null,
      content: { key: 'new-checkout', variants: [], rules: [] },
    });
  });

  it('returns undefined when the project has no such flag', async () => {
    const { service } = serviceAnswering({ found: [] });
    await expect(
      service.listVersions(PROJECT_ID, 'nope', ENVIRONMENT_IDS[0] ?? '', {
        limit: 50,
        before: undefined,
      }),
    ).resolves.toBeUndefined();
  });
});

const SECOND_ID = '00000000-0000-4000-8000-000000000006';
const SECOND_ROW = [SECOND_ID, ...FLAG_ROW.slice(1, 2), 'beta', ...FLAG_ROW.slice(3)];

const QUERY = {
  search: undefined,
  archived: false,
  source: undefined,
  limit: 50,
  after: undefined,
};

const listed = (statements: { text: string; values: unknown[] }[]) =>
  statements.find(({ text }) => text.includes('from "flags"'));

describe('listing flags', () => {
  it('reads active flags of the project by key, one more than the limit', async () => {
    const { service, statements } = serviceAnswering({ found: [] });
    await service.list(PROJECT_ID, { ...QUERY, limit: 2 });
    const statement = listed(statements);
    expect(statement?.text).toMatch(/"archived_at" is null/);
    expect(statement?.text).toMatch(/order by "flags"."key" COLLATE "C" limit \$\d+$/);
    expect(statement?.values).toEqual([PROJECT_ID, 3]);
  });

  it('adds the archived, source, search and cursor filters it is given', async () => {
    const { service, statements } = serviceAnswering({ found: [] });
    await service.list(PROJECT_ID, {
      search: '50%',
      archived: true,
      source: 'code',
      limit: 50,
      after: 'beta',
    });
    const statement = listed(statements);
    expect(statement?.text).toMatch(/"archived_at" is not null/);
    expect(statement?.text).toMatch(/"flags"."key" ilike \$\d+ or "flags"."name" ilike \$\d+/);
    expect(statement?.text).toMatch(/"flags"."key" COLLATE "C" > \$\d+/);
    expect(statement?.values).toEqual([PROJECT_ID, 'code', '%50\\%%', '%50\\%%', 'beta', 51]);
  });

  it('returns an empty page without reading states', async () => {
    const { service, statements } = serviceAnswering({ found: [] });
    await expect(service.list(PROJECT_ID, QUERY)).resolves.toEqual({ page: [], more: false });
    expect(statements.some(({ text }) => text.includes('from "flag_environments"'))).toBe(false);
  });

  it('keeps the extra flag for the next page and gives every flag its own states', async () => {
    const { service, statements } = serviceAnswering({
      found: [FLAG_ROW, SECOND_ROW, [...FLAG_ROW]],
      pageStates: [
        [FLAG_ID, 'dev', true, null, OUTCOME, 2],
        [SECOND_ID, 'dev', false, null, OUTCOME, 1],
        [FLAG_ID, 'production', false, null, OUTCOME, 1],
      ],
    });
    const { page, more } = await service.list(PROJECT_ID, { ...QUERY, limit: 2 });
    expect(more).toBe(true);
    expect(
      page.map(({ flag, states }) => [flag.key, states.map((state) => state.environment)]),
    ).toEqual([
      ['new-checkout', ['dev', 'production']],
      ['beta', ['dev']],
    ]);
    expect(page[0]?.states[0]).toEqual({
      environment: 'dev',
      enabled: true,
      killedAt: null,
      defaultOutcome: OUTCOME,
      version: 2,
    });
    const states = statements.find(({ text }) => text.includes(' in ('));
    expect(states?.values).toEqual([FLAG_ID, SECOND_ID]);
  });

  it('says no page follows when the extra flag does not come back', async () => {
    const { service } = serviceAnswering({ found: [FLAG_ROW] });
    await expect(service.list(PROJECT_ID, { ...QUERY, limit: 1 })).resolves.toMatchObject({
      more: false,
    });
  });
});
