import {
  flagConfigSchema,
  flagListSchema,
  flagSchema,
  flagVersionListSchema,
} from '@flaglab/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { createApp } from '#src/app.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { stubIntegrationEnv, testServices } from '#src/testing/integration/services.js';

let app: NestExpressApplication | undefined;
let base: string;
let logs: ReturnType<typeof captureLogs>;

type Reply = { status: number; headers: Headers; body: unknown };
type Flag = z.output<typeof flagSchema>;

async function call(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
  path: string,
  body?: unknown,
): Promise<Reply> {
  const response = await fetch(`${base}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const text = await response.text();
  const parsed: unknown = text === '' ? undefined : JSON.parse(text);
  return { status: response.status, headers: response.headers, body: parsed };
}

const flagsPath = (project = 'cartly'): string => `/projects/${project}/flags`;

async function create(body: Record<string, unknown>, project = 'cartly'): Promise<Flag> {
  const reply = await call('POST', flagsPath(project), body);
  expect(reply.status).toBe(201);
  return flagSchema.parse(reply.body);
}

const timestamp = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);

const stringFlag = {
  type: 'string',
  key: 'checkout-layout',
  name: 'Checkout layout',
  variants: [
    { key: 'one-page', value: 'One page' },
    { key: 'steps', value: 'Steps' },
  ],
  offVariant: 'one-page',
  defaultOutcome: {
    kind: 'rollout',
    bucketingKey: 'userId',
    splits: [
      { variant: 'one-page', weight: 5000 },
      { variant: 'steps', weight: 5000 },
    ],
  },
};

beforeAll(async () => {
  stubIntegrationEnv();
  logs = captureLogs();
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  for (const key of ['cartly', 'other']) {
    const { status } = await call('POST', '/projects', { key, name: key });
    if (status !== 201) {
      throw new Error(`Creating the project ${key} answered ${status}`);
    }
  }
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

// The tests share this file's database and run in order.
describe('the flags API', () => {
  it('creates a boolean flag, disabled everywhere, with generated variants', async () => {
    const reply = await call('POST', flagsPath(), {
      type: 'boolean',
      key: 'new-checkout',
      name: '  New checkout  ',
      description: 'Replaces the old checkout.\nOwned by payments.',
      owner: 'Payments',
    });
    expect(reply.status).toBe(201);
    expect(reply.headers.get('location')).toBe('/api/v1/projects/cartly/flags/new-checkout');
    const disabled = {
      enabled: false,
      killedAt: null,
      defaultOutcome: { kind: 'variant', variant: 'true' },
      version: 1,
      rules: [],
    };
    expect(reply.body).toEqual({
      key: 'new-checkout',
      name: 'New checkout',
      description: 'Replaces the old checkout.\nOwned by payments.',
      owner: 'Payments',
      type: 'boolean',
      source: 'admin',
      variants: [
        { key: 'true', value: true },
        { key: 'false', value: false },
      ],
      offVariant: 'false',
      archivedAt: null,
      createdAt: timestamp,
      environments: [
        { key: 'dev', ...disabled },
        { key: 'staging', ...disabled },
        { key: 'production', ...disabled },
      ],
    });
  });

  it('publishes version 1 of a new flag in every environment and raises each revision once', async () => {
    const versions = await select(
      `SELECT e.key AS environment, e.revision, v.version, v.change, v.snapshot
       FROM flag_versions v
       JOIN environments e ON e.id = v.environment_id
       JOIN flags f ON f.id = v.flag_id
       WHERE f.key = 'new-checkout' AND f.project_id = e.project_id
       ORDER BY e.position`,
    );
    const salts = await select(`SELECT salt FROM flags WHERE key = 'new-checkout'`);
    expect(versions).toEqual(
      ['dev', 'staging', 'production'].map((environment) => ({
        environment,
        revision: 1,
        version: 1,
        change: 'create',
        snapshot: {
          key: 'new-checkout',
          type: 'boolean',
          variants: [
            { key: 'true', value: true },
            { key: 'false', value: false },
          ],
          offVariant: 'false',
          salt: salts[0]?.salt,
          enabled: false,
          rules: [],
          defaultOutcome: { kind: 'variant', variant: 'true' },
          minFormatVersion: 1,
        },
      })),
    );
    for (const { snapshot } of versions) {
      expect(flagConfigSchema.parse(snapshot)).toEqual(snapshot);
    }
  });

  it('reads a flag exactly as it was created', async () => {
    const created = await create({ type: 'boolean', key: 'dark-mode', name: 'Dark mode' });
    const reply = await call('GET', `${flagsPath()}/dark-mode`);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual(created);
  });

  it('creates a string flag with its variants, off variant and a rollout as default outcome', async () => {
    const created = await create(stringFlag);
    expect(created).toMatchObject({
      type: 'string',
      description: null,
      owner: null,
      variants: stringFlag.variants,
      offVariant: 'one-page',
    });
    expect(created.environments.map(({ defaultOutcome }) => defaultOutcome)).toEqual([
      stringFlag.defaultOutcome,
      stringFlag.defaultOutcome,
      stringFlag.defaultOutcome,
    ]);
  });

  // The salt is not in the admin response yet, so it is read from the database.
  it('gives every flag its own random salt', async () => {
    await create({ type: 'boolean', key: 'salt-a', name: 'Salt A' });
    await create({ type: 'boolean', key: 'salt-b', name: 'Salt B' });
    const client = new Client({ connectionString: testServices().databaseUrl });
    await client.connect();
    try {
      const { rows } = await client.query<{ salt: string }>(
        `SELECT salt FROM flags WHERE key IN ('salt-a', 'salt-b')`,
      );
      expect(rows).toHaveLength(2);
      for (const { salt } of rows) {
        expect(salt).toMatch(/^[A-Za-z0-9_-]{22}$/);
      }
      expect(rows[0]?.salt).not.toBe(rows[1]?.salt);
    } finally {
      await client.end();
    }
  });

  it('reads a flag with a dotted key from its path', async () => {
    await create({ type: 'boolean', key: 'checkout.split-payment', name: 'Split payment' });
    const reply = await call('GET', `${flagsPath()}/checkout.split-payment`);
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ key: 'checkout.split-payment' });
  });

  it('answers 409 FLAG_KEY_TAKEN for a key the project already has, whatever the type', async () => {
    const reply = await call('POST', flagsPath(), { ...stringFlag, key: 'new-checkout' });
    expect(reply.status).toBe(409);
    expect(reply.headers.get('content-type')).toMatch(/^application\/problem\+json/);
    expect(reply.body).toMatchObject({ status: 409, code: 'FLAG_KEY_TAKEN' });
  });

  it('creates one of two concurrent requests with the same key and answers 409 to the other', async () => {
    const body = { type: 'boolean', key: 'race', name: 'Race' };
    const replies = await Promise.all([
      call('POST', flagsPath(), body),
      call('POST', flagsPath(), body),
    ]);
    expect(replies.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([201, 409]);
    const reply = await call('GET', `${flagsPath()}/race`);
    expect(flagSchema.parse(reply.body).environments).toHaveLength(3);
  });

  it('keeps flags of different projects apart', async () => {
    const other = await create({ type: 'boolean', key: 'new-checkout', name: 'Other' }, 'other');
    expect(other.name).toBe('Other');
    expect((await call('GET', `${flagsPath('other')}/dark-mode`)).status).toBe(404);
  });

  it('answers 400 VALIDATION_FAILED for an invalid body and creates nothing', async () => {
    const reply = await call('POST', flagsPath(), {
      type: 'boolean',
      key: 'invalid',
      name: 'Invalid',
      enabled: true,
    });
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect((await call('GET', `${flagsPath()}/invalid`)).status).toBe(404);
  });

  it.each([
    ['an unknown project', '/projects/nope/flags/new-checkout', 'PROJECT_NOT_FOUND'],
    ['an unknown flag', '/projects/cartly/flags/nope', 'FLAG_NOT_FOUND'],
    ['a flag key outside the key format', '/projects/cartly/flags/New-Checkout', 'FLAG_NOT_FOUND'],
  ])('answers 404 for %s', async (_label, path, code) => {
    const reply = await call('GET', path);
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code });
  });

  it('answers 404 PROJECT_NOT_FOUND when creating a flag in an unknown project', async () => {
    const reply = await call('POST', flagsPath('nope'), {
      type: 'boolean',
      key: 'x',
      name: 'X',
    });
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'PROJECT_NOT_FOUND' });
  });
});

const layout = (key: string) => ({
  type: 'string',
  key,
  name: 'Layout',
  variants: [
    { key: 'a', value: 'A' },
    { key: 'b', value: 'B' },
    { key: 'c', value: 'C' },
  ],
  offVariant: 'a',
  defaultOutcome: { kind: 'variant', variant: 'b' },
});

const patch = (key: string, body: unknown): Promise<Reply> =>
  call('PATCH', `${flagsPath()}/${key}`, body);

const keysOf = (flag: Flag): string[] => flag.variants.map((variant) => variant.key);

async function query(text: string): Promise<void> {
  const client = new Client({ connectionString: testServices().databaseUrl });
  await client.connect();
  try {
    await client.query(text);
  } finally {
    await client.end();
  }
}

async function select(text: string): Promise<Record<string, unknown>[]> {
  const client = new Client({ connectionString: testServices().databaseUrl });
  await client.connect();
  try {
    return (await client.query<Record<string, unknown>>(text)).rows;
  } finally {
    await client.end();
  }
}

describe('updating a flag', () => {
  it('changes the fields it is sent, clears the ones sent as null and keeps the others', async () => {
    await create({
      type: 'boolean',
      key: 'patch-fields',
      name: 'Fields',
      description: 'Text',
      owner: 'Team',
    });
    const reply = await patch('patch-fields', { name: '  Renamed  ', description: null });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ name: 'Renamed', description: null, owner: 'Team' });
    expect((await call('GET', `${flagsPath()}/patch-fields`)).body).toEqual(reply.body);
  });

  it('replaces the variants of a string flag: a new value, a new variant, an unused one removed', async () => {
    await create(layout('patch-variants'));
    const variants = [
      { key: 'a', value: 'A2' },
      { key: 'b', value: 'B' },
      { key: 'd', value: 'D' },
    ];
    const reply = await patch('patch-variants', { variants, offVariant: 'd' });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ variants, offVariant: 'd' });
  });

  it('removes the old off variant when the request names a new one', async () => {
    await create(layout('patch-off'));
    const reply = await patch('patch-off', {
      variants: layout('').variants.slice(1),
      offVariant: 'c',
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ offVariant: 'c' });
  });

  it('answers 409 VARIANT_IN_USE for a variant a default outcome uses, and changes nothing', async () => {
    await create(layout('patch-outcome'));
    const reply = await patch('patch-outcome', {
      name: 'Renamed',
      variants: [layout('').variants[0], layout('').variants[2]],
    });
    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({
      code: 'VARIANT_IN_USE',
      detail: expect.stringMatching(
        /^Variant b is the default outcome in (dev|staging|production)$/,
      ),
    });
    const flag = flagSchema.parse((await call('GET', `${flagsPath()}/patch-outcome`)).body);
    expect({ name: flag.name, variants: keysOf(flag) }).toEqual({
      name: 'Layout',
      variants: ['a', 'b', 'c'],
    });
  });

  it('answers 409 VARIANT_IN_USE for the off variant when the request keeps it', async () => {
    await create(layout('patch-keep-off'));
    const reply = await patch('patch-keep-off', { variants: layout('').variants.slice(1) });
    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({
      code: 'VARIANT_IN_USE',
      detail: 'Variant a is the off variant',
    });
  });

  it('answers 400 UNKNOWN_VARIANT for an off variant the flag does not declare', async () => {
    await create(layout('patch-unknown'));
    const reply = await patch('patch-unknown', { offVariant: 'z' });
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'UNKNOWN_VARIANT' });
  });

  it('changes the off variant of a boolean flag but never its variants', async () => {
    await create({ type: 'boolean', key: 'patch-boolean', name: 'Boolean' });
    expect((await patch('patch-boolean', { offVariant: 'true' })).body).toMatchObject({
      offVariant: 'true',
    });
    expect((await patch('patch-boolean', { offVariant: 'off' })).body).toMatchObject({
      status: 400,
      code: 'UNKNOWN_VARIANT',
    });
    expect(
      (await patch('patch-boolean', { variants: layout('').variants.slice(0, 2) })).body,
    ).toMatchObject({ status: 400, code: 'BOOLEAN_VARIANTS_FIXED' });
  });

  it.each([
    ['an empty body', {}],
    ['a key', { key: 'renamed' }],
    ['a type', { type: 'string' }],
  ])('answers 400 VALIDATION_FAILED for %s', async (_label, body) => {
    const reply = await patch('new-checkout', body);
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it.each([
    ['an unknown project', '/projects/nope/flags/new-checkout', 'PROJECT_NOT_FOUND'],
    ['an unknown flag', '/projects/cartly/flags/nope', 'FLAG_NOT_FOUND'],
    ['a flag key outside the key format', '/projects/cartly/flags/New-Checkout', 'FLAG_NOT_FOUND'],
  ])('answers 404 for %s', async (_label, path, code) => {
    const reply = await call('PATCH', path, { name: 'Renamed' });
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code });
  });

  it('answers 409 FLAG_ARCHIVED for an archived flag', async () => {
    await create({ type: 'boolean', key: 'patch-archived', name: 'Archived' });
    expect((await call('POST', `${flagsPath()}/patch-archived/archive`)).status).toBe(200);
    const reply = await patch('patch-archived', { name: 'Renamed' });
    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({ code: 'FLAG_ARCHIVED' });
  });

  // Each request alone is valid; together they would leave an off variant that is not declared.
  it('never lets concurrent updates leave an undeclared off variant', async () => {
    for (const round of [1, 2, 3, 4, 5]) {
      const key = `patch-race-${String(round)}`;
      await create(layout(key));
      const replies = await Promise.all([
        patch(key, { variants: layout('').variants.slice(0, 2) }),
        patch(key, { offVariant: 'c' }),
      ]);
      expect(replies.filter(({ status }) => status === 200)).toHaveLength(1);
      const flag = flagSchema.parse((await call('GET', `${flagsPath()}/${key}`)).body);
      expect(keysOf(flag)).toContain(flag.offVariant);
    }
  });
});

const action = (key: string, path: string, body?: unknown): Promise<Reply> =>
  call('POST', `${flagsPath()}/${key}/${path}`, body);

type Environment = Flag['environments'][number];

function states(reply: Reply): Record<string, Pick<Environment, 'enabled' | 'killedAt'>> {
  expect(reply.status).toBe(200);
  return Object.fromEntries(
    flagSchema
      .parse(reply.body)
      .environments.map(({ key, enabled, killedAt }) => [key, { enabled, killedAt }]),
  );
}

const on = { enabled: true, killedAt: null };
const off = { enabled: false, killedAt: null };
const killed = { enabled: false, killedAt: timestamp };

describe('changing the state of a flag', () => {
  it('turns a flag on and off in one environment and answers 200 with the flag', async () => {
    await create({ type: 'boolean', key: 'state-toggle', name: 'Toggle' });
    expect(states(await action('state-toggle', 'environments/staging/enable'))).toEqual({
      dev: off,
      staging: on,
      production: off,
    });
    expect(states(await action('state-toggle', 'environments/staging/disable'))).toEqual({
      dev: off,
      staging: off,
      production: off,
    });
  });

  it('kills a flag where it is on, keeps the time when it is turned off, and clears it when turned on', async () => {
    await create({ type: 'boolean', key: 'state-kill', name: 'Kill' });
    await action('state-kill', 'environments/staging/enable');
    await action('state-kill', 'environments/production/enable');
    const reply = await action('state-kill', 'kill', { environments: ['dev', 'production'] });
    expect(states(reply)).toEqual({ dev: off, staging: on, production: killed });

    const killedAt = states(reply)['production']?.killedAt;
    const disabled = await action('state-kill', 'environments/production/disable');
    expect(states(disabled)['production']).toEqual({ enabled: false, killedAt });
    const enabled = await action('state-kill', 'environments/production/enable');
    expect(states(enabled)['production']).toEqual(on);
  });

  it('kills a flag in every environment where it is on', async () => {
    await create({ type: 'boolean', key: 'state-kill-all', name: 'Kill all' });
    await action('state-kill-all', 'environments/dev/enable');
    await action('state-kill-all', 'environments/production/enable');
    const reply = await action('state-kill-all', 'kill', { allEnvironments: true });
    expect(states(reply)).toEqual({ dev: killed, staging: off, production: killed });
  });

  it('answers 400 UNKNOWN_ENVIRONMENT for an environment the project lacks, and kills nothing', async () => {
    await create({ type: 'boolean', key: 'state-kill-unknown', name: 'Kill unknown' });
    await action('state-kill-unknown', 'environments/dev/enable');
    const reply = await action('state-kill-unknown', 'kill', { environments: ['dev', 'qa'] });
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({
      code: 'UNKNOWN_ENVIRONMENT',
      detail: 'Environment qa does not exist',
    });
    expect(states(await call('GET', `${flagsPath()}/state-kill-unknown`))['dev']).toEqual(on);
  });

  it.each([
    ['an empty body', {}],
    ['both environments and allEnvironments', { environments: ['dev'], allEnvironments: true }],
    ['an empty list of environments', { environments: [] }],
    ['allEnvironments set to false', { allEnvironments: false }],
  ])('answers 400 VALIDATION_FAILED to a kill with %s', async (_label, body) => {
    const reply = await action('new-checkout', 'kill', body);
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('archives a flag once, and brings it back off everywhere', async () => {
    await create({ type: 'boolean', key: 'state-archive', name: 'Archive' });
    await action('state-archive', 'environments/dev/enable');
    await action('state-archive', 'environments/production/enable');
    await action('state-archive', 'kill', { environments: ['production'] });

    const archived = flagSchema.parse((await action('state-archive', 'archive')).body);
    expect(archived.archivedAt).toEqual(timestamp);
    const again = flagSchema.parse((await action('state-archive', 'archive')).body);
    expect(again.archivedAt).toBe(archived.archivedAt);

    const restored = await action('state-archive', 'unarchive');
    expect(flagSchema.parse(restored.body).archivedAt).toBeNull();
    expect(states(restored)).toEqual({ dev: off, staging: off, production: off });
  });

  it('leaves an active flag as it is when asked to unarchive it', async () => {
    await create({ type: 'boolean', key: 'state-unarchive-active', name: 'Active' });
    await action('state-unarchive-active', 'environments/dev/enable');
    const reply = await action('state-unarchive-active', 'unarchive');
    expect(states(reply)).toEqual({ dev: on, staging: off, production: off });
  });

  it.each([
    ['turning on', 'environments/dev/enable', undefined],
    ['turning off', 'environments/dev/disable', undefined],
    ['killing', 'kill', { allEnvironments: true }],
  ])('answers 409 FLAG_ARCHIVED to %s an archived flag', async (_label, path, body) => {
    const key = `state-archived-${path.split('/').join('-')}`;
    await create({ type: 'boolean', key, name: 'Archived' });
    await action(key, 'archive');
    const reply = await action(key, path, body);
    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({ code: 'FLAG_ARCHIVED' });
  });

  it.each([
    ['an unknown project', '/projects/nope/flags/new-checkout/archive', 'PROJECT_NOT_FOUND'],
    ['an unknown flag', '/projects/cartly/flags/nope/archive', 'FLAG_NOT_FOUND'],
    ['an unknown flag', '/projects/cartly/flags/nope/environments/dev/enable', 'FLAG_NOT_FOUND'],
    [
      'a flag key outside the key format',
      '/projects/cartly/flags/New-Checkout/unarchive',
      'FLAG_NOT_FOUND',
    ],
    [
      'an unknown environment',
      '/projects/cartly/flags/new-checkout/environments/qa/enable',
      'ENVIRONMENT_NOT_FOUND',
    ],
    [
      'an environment key outside the key format',
      '/projects/cartly/flags/new-checkout/environments/Dev/disable',
      'ENVIRONMENT_NOT_FOUND',
    ],
  ])('answers 404 for %s', async (_label, path, code) => {
    const reply = await call('POST', path);
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code });
  });

  it('answers 404 FLAG_NOT_FOUND to a kill of an unknown flag', async () => {
    const reply = await action('nope', 'kill', { allEnvironments: true });
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'FLAG_NOT_FOUND' });
  });
});

const list = async (search = ''): Promise<Reply> => call('GET', `/projects/listing/flags${search}`);

async function keys(search = ''): Promise<string[]> {
  const reply = await list(search);
  expect(reply.status).toBe(200);
  return flagListSchema.parse(reply.body).items.map(({ key }) => key);
}

describe('listing flags', () => {
  beforeAll(async () => {
    const { status } = await call('POST', '/projects', { key: 'listing', name: 'Listing' });
    if (status !== 201) {
      throw new Error(`Creating the project listing answered ${String(status)}`);
    }
    const flagsToCreate = [
      ['alpha', 'Alpha'],
      ['beta', 'Beta'],
      ['checkout', 'Checkout'],
      ['new-checkout', 'New CHECKOUT'],
      ['new.checkout', 'Dotted'],
      ['new_checkout', 'Underscore'],
      ['sale', '50% off'],
      ['sale-2', '50 percent off'],
      ['old', 'Old'],
      ['synced', 'Synced'],
    ];
    for (const [key, name] of flagsToCreate) {
      await create({ type: 'boolean', key, name }, 'listing');
    }
    await query(`UPDATE flags SET archived_at = now() WHERE key = 'old'`);
    await query(`UPDATE flags SET source = 'code' WHERE key = 'synced'`);
    await query(
      `UPDATE flag_environments SET enabled = true, killed_at = now()
       WHERE flag_id = (SELECT f.id FROM flags f JOIN projects p ON p.id = f.project_id
                        WHERE p.key = 'listing' AND f.key = 'alpha')`,
    );
  });

  it('lists the active flags of the project in byte order of their keys', async () => {
    expect(await keys()).toEqual([
      'alpha',
      'beta',
      'checkout',
      'new-checkout',
      'new.checkout',
      'new_checkout',
      'sale',
      'sale-2',
      'synced',
    ]);
  });

  it('shows each flag in short form, with its state in every environment', async () => {
    const reply = await list('?limit=1');
    expect(reply.body).toEqual({
      items: [
        {
          key: 'alpha',
          name: 'Alpha',
          owner: null,
          type: 'boolean',
          source: 'admin',
          archivedAt: null,
          createdAt: timestamp,
          environments: ['dev', 'staging', 'production'].map((key) => ({
            key,
            enabled: true,
            killedAt: timestamp,
          })),
        },
      ],
      nextCursor: expect.any(String),
    });
  });

  it('pages through every flag once, with no nextCursor on the last page', async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    let last: Reply;
    do {
      last = await list(`?limit=3${cursor === undefined ? '' : `&cursor=${cursor}`}`);
      const page = flagListSchema.parse(last.body);
      seen.push(...page.items.map(({ key }) => key));
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    expect(last.body).not.toHaveProperty('nextCursor');
    expect(seen).toEqual(await keys());
  });

  it('keeps the next page in place when a flag is added before the cursor', async () => {
    const first = flagListSchema.parse((await list('?limit=2')).body);
    await create({ type: 'boolean', key: 'aaa', name: 'Added' }, 'listing');
    try {
      const second = flagListSchema.parse(
        (await list(`?limit=2&cursor=${first.nextCursor ?? ''}`)).body,
      );
      expect(second.items.map(({ key }) => key)).toEqual(['checkout', 'new-checkout']);
    } finally {
      await query(
        `DELETE FROM flag_versions WHERE flag_id IN (SELECT id FROM flags WHERE key = 'aaa')`,
      );
      await query(
        `DELETE FROM flag_environments WHERE flag_id IN (SELECT id FROM flags WHERE key = 'aaa')`,
      );
      await query(`DELETE FROM flags WHERE key = 'aaa'`);
    }
  });

  it.each([
    ['the key', '?search=checkout', ['checkout', 'new-checkout', 'new.checkout', 'new_checkout']],
    ['the name, in any case', '?search=dOTTED', ['new.checkout']],
    ['a % in the text as itself', '?search=50%25', ['sale']],
    ['a _ in the text as itself', '?search=w_c', ['new_checkout']],
  ])('searches %s', async (_label, search, expected) => {
    expect(await keys(search)).toEqual(expected);
  });

  it('lists only archived flags when asked', async () => {
    expect(await keys('?archived=true')).toEqual(['old']);
  });

  it('filters by source', async () => {
    expect(await keys('?source=code')).toEqual(['synced']);
  });

  it.each([
    ['a cursor it did not issue', '?cursor=bm90IGEga2V5', 'INVALID_CURSOR'],
    ['a limit above 200', '?limit=201', 'VALIDATION_FAILED'],
    ['an unknown parameter', '?page=2', 'VALIDATION_FAILED'],
  ])('answers 400 for %s', async (_label, search, code) => {
    const reply = await list(search);
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code });
  });

  it('answers 404 PROJECT_NOT_FOUND for an unknown project', async () => {
    const reply = await call('GET', '/projects/nope/flags');
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'PROJECT_NOT_FOUND' });
  });
});

const revisionsOf = async (project: string): Promise<Record<string, unknown>[]> =>
  select(
    `SELECT e.key, e.revision FROM environments e JOIN projects p ON p.id = e.project_id
     WHERE p.key = '${project}' ORDER BY e.position`,
  );

// The versions of a flag as `environment:version:change`, in the order they were published.
async function historyOf(project: string, flag: string): Promise<string[]> {
  const rows = await select(
    `SELECT e.key, v.version, v.change FROM flag_versions v
     JOIN environments e ON e.id = v.environment_id
     JOIN flags f ON f.id = v.flag_id
     JOIN projects p ON p.id = f.project_id
     WHERE p.key = '${project}' AND f.key = '${flag}'
     ORDER BY v.published_at, e.position`,
  );
  return rows.map(
    ({ key, version, change }) => `${String(key)}:${String(version)}:${String(change)}`,
  );
}

describe('publishing', () => {
  it('publishes each change of #13 where the configuration changed, and nothing for the rest', async () => {
    expect(
      (await call('POST', '/projects', { key: 'publishing', name: 'Publishing' })).status,
    ).toBe(201);
    await create({ type: 'boolean', key: 'flag', name: 'Flag' }, 'publishing');
    const path = `${flagsPath('publishing')}/flag`;
    const steps: ['POST' | 'PATCH', string, unknown?][] = [
      ['POST', '/environments/dev/enable'],
      ['POST', '/environments/dev/enable'],
      ['POST', '/kill', { allEnvironments: true }],
      ['POST', '/environments/dev/disable'],
      ['POST', '/environments/staging/enable'],
      ['POST', '/environments/staging/disable'],
      ['PATCH', '', { name: 'Renamed', description: 'Text', owner: 'Team' }],
      ['PATCH', '', { offVariant: 'false' }],
      ['PATCH', '', { offVariant: 'true' }],
    ];
    for (const [method, suffix, body] of steps) {
      expect((await call(method, `${path}${suffix}`, body)).status).toBe(200);
    }
    expect(await historyOf('publishing', 'flag')).toEqual([
      'dev:1:create',
      'staging:1:create',
      'production:1:create',
      'dev:2:enable',
      'dev:3:kill',
      'staging:2:enable',
      'staging:3:disable',
      'dev:4:variants',
      'staging:4:variants',
      'production:2:variants',
    ]);
    expect(await revisionsOf('publishing')).toEqual([
      { key: 'dev', revision: 4 },
      { key: 'staging', revision: 4 },
      { key: 'production', revision: 2 },
    ]);

    expect((await call('POST', `${path}/archive`)).status).toBe(200);
    expect((await call('POST', `${path}/archive`)).status).toBe(200);
    expect(await revisionsOf('publishing')).toEqual([
      { key: 'dev', revision: 5 },
      { key: 'staging', revision: 5 },
      { key: 'production', revision: 3 },
    ]);
    const unarchived = flagSchema.parse((await call('POST', `${path}/unarchive`)).body);
    expect(unarchived.environments.map(({ key, version }) => `${key}:${String(version)}`)).toEqual([
      'dev:5',
      'staging:5',
      'production:3',
    ]);
    expect((await historyOf('publishing', 'flag')).slice(-3)).toEqual([
      'dev:5:unarchive',
      'staging:5:unarchive',
      'production:3:unarchive',
    ]);
  });

  it('keeps the latest version of every environment equal to its current state', async () => {
    expect(
      (await call('POST', `${flagsPath('publishing')}/flag/environments/production/enable`)).status,
    ).toBe(200);
    const mismatched = await select(
      `SELECT e.key FROM flag_environments s
       JOIN environments e ON e.id = s.environment_id
       JOIN flags f ON f.id = s.flag_id
       JOIN projects p ON p.id = f.project_id
       LEFT JOIN flag_versions v ON v.flag_id = s.flag_id AND v.environment_id = s.environment_id
         AND v.version = s.version
       WHERE p.key = 'publishing' AND f.key = 'flag' AND (
         v.snapshot IS NULL
         OR (v.snapshot->'enabled') IS DISTINCT FROM to_jsonb(s.enabled)
         OR (v.snapshot->'defaultOutcome') IS DISTINCT FROM s.default_outcome
         OR (v.snapshot->'rules') IS DISTINCT FROM s.rules
         OR (v.snapshot->'variants') IS DISTINCT FROM f.variants
         OR (v.snapshot->>'offVariant') IS DISTINCT FROM f.off_variant
         OR (v.snapshot->>'salt') IS DISTINCT FROM f.salt)`,
    );
    expect(mismatched).toEqual([]);
  });

  it('creates flags concurrently without a deadlock and counts every one in each revision', async () => {
    const { status } = await call('POST', '/projects', { key: 'concurrent', name: 'Concurrent' });
    expect(status).toBe(201);
    const flagKeys = Array.from({ length: 20 }, (_, index) => `flag-${index}`);
    const replies = await Promise.all(
      flagKeys.map((key) =>
        call('POST', flagsPath('concurrent'), { type: 'boolean', key, name: key }),
      ),
    );
    expect(replies.map((reply) => reply.status)).toEqual(flagKeys.map(() => 201));
    const revisions = await select(
      `SELECT e.key, e.revision FROM environments e JOIN projects p ON p.id = e.project_id
       WHERE p.key = 'concurrent' ORDER BY e.position`,
    );
    expect(revisions).toEqual([
      { key: 'dev', revision: 20 },
      { key: 'staging', revision: 20 },
      { key: 'production', revision: 20 },
    ]);
  });

  it('never deadlocks when flags are created and killed at the same time, and counts every publish', async () => {
    const existing = Array.from({ length: 10 }, (_, index) => `kill-${index}`);
    for (const key of existing) {
      await create({ type: 'boolean', key, name: key }, 'concurrent');
      for (const environment of ['dev', 'staging', 'production']) {
        await call('POST', `${flagsPath('concurrent')}/${key}/environments/${environment}/enable`);
      }
    }
    const before = await revisionsOf('concurrent');
    const replies = await Promise.all([
      ...existing.map((key) =>
        call('POST', `${flagsPath('concurrent')}/${key}/kill`, { allEnvironments: true }),
      ),
      ...Array.from({ length: 10 }, (_, index) =>
        call('POST', flagsPath('concurrent'), {
          type: 'boolean',
          key: `new-${index}`,
          name: `New ${index}`,
        }),
      ),
    ]);
    expect(replies.map(({ status }) => status)).toEqual([
      ...existing.map(() => 200),
      ...existing.map(() => 201),
    ]);
    expect(await revisionsOf('concurrent')).toEqual(
      before.map(({ key, revision }) => ({ key, revision: Number(revision) + 20 })),
    );
  });
});

const targetingPath = (flag: string, environment = 'production', project = 'targeting'): string =>
  `${flagsPath(project)}/${flag}/environments/${environment}/targeting`;

const environmentOf = (flag: Flag, key = 'production') =>
  flag.environments.find((environment) => environment.key === key);

const saveDefault = (variant: string): Promise<Reply> =>
  call('PUT', targetingPath('checkout-layout'), {
    baseVersion: 3,
    rules: [],
    defaultOutcome: { kind: 'variant', variant },
  });

describe('saving the targeting of a flag', () => {
  const germany = {
    condition: [{ attribute: 'country', operator: 'in', value: ['DE', 'AT'] }],
    outcome: { kind: 'variant', variant: 'steps' },
  };
  const pro = {
    condition: [{ attribute: 'plan', operator: 'equals', value: 'pro' }],
    outcome: { kind: 'variant', variant: 'one-page' },
  };

  it('publishes new rules with ids from the server, and keeps those ids when they are reordered', async () => {
    expect((await call('POST', '/projects', { key: 'targeting', name: 'Targeting' })).status).toBe(
      201,
    );
    await create(stringFlag, 'targeting');
    const first = await call('PUT', targetingPath('checkout-layout'), {
      baseVersion: 1,
      rules: [germany, pro],
      defaultOutcome: { kind: 'variant', variant: 'one-page' },
    });
    expect(first.status).toBe(200);
    const saved = environmentOf(flagSchema.parse(first.body));
    expect(saved).toMatchObject({
      version: 2,
      defaultOutcome: { kind: 'variant', variant: 'one-page' },
      rules: [
        { id: expect.stringMatching(/^r_/), ...germany },
        { id: expect.stringMatching(/^r_/), ...pro },
      ],
    });
    const [germanyId, proId] = saved?.rules.map(({ id }) => id) ?? [];
    expect(germanyId).not.toBe(proId);

    const reordered = await call('PUT', targetingPath('checkout-layout'), {
      baseVersion: 2,
      rules: [
        { id: proId, ...pro },
        { id: germanyId, ...germany },
      ],
      defaultOutcome: { kind: 'variant', variant: 'one-page' },
    });
    expect(environmentOf(flagSchema.parse(reordered.body))).toMatchObject({
      version: 3,
      rules: [{ id: proId }, { id: germanyId }],
    });
    expect(await historyOf('targeting', 'checkout-layout')).toEqual([
      'dev:1:create',
      'staging:1:create',
      'production:1:create',
      'production:2:targeting',
      'production:3:targeting',
    ]);
    const [latest] = await select(
      `SELECT v.snapshot FROM flag_versions v JOIN flags f ON f.id = v.flag_id
       JOIN environments e ON e.id = v.environment_id
       WHERE f.key = 'checkout-layout' AND e.key = 'production' AND v.version = 3
         AND e.project_id = f.project_id
         AND f.project_id = (SELECT id FROM projects WHERE key = 'targeting')`,
    );
    expect(latest?.snapshot).toMatchObject({
      rules: [
        { id: proId, ...pro },
        { id: germanyId, ...germany },
      ],
      minFormatVersion: 1,
    });
  });

  it('answers 200 and publishes nothing when the targeting stays as it is', async () => {
    const before = environmentOf(
      flagSchema.parse((await call('GET', `${flagsPath('targeting')}/checkout-layout`)).body),
    );
    const reply = await call('PUT', targetingPath('checkout-layout'), {
      baseVersion: 3,
      rules: before?.rules,
      defaultOutcome: before?.defaultOutcome,
    });
    expect(reply.status).toBe(200);
    expect(environmentOf(flagSchema.parse(reply.body))?.version).toBe(3);
  });

  it('answers 409 VERSION_CONFLICT with the current version for an older base', async () => {
    const reply = await call('PUT', targetingPath('checkout-layout'), {
      baseVersion: 2,
      rules: [],
      defaultOutcome: { kind: 'variant', variant: 'steps' },
    });
    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({ code: 'VERSION_CONFLICT', currentVersion: 3 });
  });

  it.each([
    [
      'an id the current version does not have',
      { rules: [{ id: 'r_unknown', ...pro }] },
      400,
      'UNKNOWN_RULE',
    ],
    [
      'a variant the flag does not have',
      { rules: [{ ...pro, outcome: { kind: 'variant', variant: 'modal' } }] },
      400,
      'UNKNOWN_VARIANT',
    ],
    [
      'an id sent twice',
      {
        rules: [
          { id: 'r_1', ...pro },
          { id: 'r_1', ...pro },
        ],
      },
      400,
      'VALIDATION_FAILED',
    ],
    [
      'a value longer than 256 characters',
      {
        rules: [
          {
            ...pro,
            condition: [{ attribute: 'plan', operator: 'equals', value: 'x'.repeat(257) }],
          },
        ],
      },
      400,
      'VALIDATION_FAILED',
    ],
    [
      'a U+0000 in a value, which PostgreSQL cannot store',
      {
        rules: [
          { ...pro, condition: [{ attribute: 'plan', operator: 'equals', value: 'a\u0000b' }] },
        ],
      },
      400,
      'VALIDATION_FAILED',
    ],
  ])('answers %s with %i %s and publishes nothing', async (_label, input, status, code) => {
    const reply = await call('PUT', targetingPath('checkout-layout'), {
      baseVersion: 3,
      defaultOutcome: { kind: 'variant', variant: 'steps' },
      ...input,
    });
    expect(reply.status).toBe(status);
    expect(reply.body).toMatchObject({ code });
    expect((await historyOf('targeting', 'checkout-layout')).length).toBe(5);
  });

  it('answers 404 for an unknown environment and 409 FLAG_ARCHIVED for an archived flag', async () => {
    const body = {
      baseVersion: 1,
      rules: [],
      defaultOutcome: { kind: 'variant', variant: 'steps' },
    };
    const unknown = await call('PUT', targetingPath('checkout-layout', 'qa'), body);
    expect(unknown.body).toMatchObject({ status: 404, code: 'ENVIRONMENT_NOT_FOUND' });
    await create({ type: 'boolean', key: 'archived', name: 'Archived' }, 'targeting');
    await call('POST', `${flagsPath('targeting')}/archived/archive`);
    const archived = await call('PUT', targetingPath('archived'), {
      ...body,
      defaultOutcome: { kind: 'variant', variant: 'true' },
    });
    expect(archived.body).toMatchObject({ status: 409, code: 'FLAG_ARCHIVED' });
  });

  it('refuses to remove a variant a rule uses', async () => {
    const variants = [
      { key: 'one-page', value: 'One page' },
      { key: 'steps', value: 'Steps' },
      { key: 'modal', value: 'Modal' },
    ];
    await create(
      {
        type: 'string',
        key: 'rule-variant',
        name: 'Rule variant',
        variants,
        offVariant: 'one-page',
        defaultOutcome: { kind: 'variant', variant: 'one-page' },
      },
      'targeting',
    );
    const saved = await call('PUT', targetingPath('rule-variant'), {
      baseVersion: 1,
      rules: [{ ...pro, outcome: { kind: 'variant', variant: 'modal' } }],
      defaultOutcome: { kind: 'variant', variant: 'one-page' },
    });
    expect(saved.status).toBe(200);
    const reply = await call('PATCH', `${flagsPath('targeting')}/rule-variant`, {
      variants: variants.slice(0, 2),
    });
    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({
      code: 'VARIANT_IN_USE',
      detail: expect.stringMatching(/^Variant modal is used by rule r_.+ in production$/),
    });
  });

  it('publishes one of two saves with the same base and answers 409 to the other', async () => {
    const replies = await Promise.all([saveDefault('steps'), saveDefault('one-page')]);
    expect(replies.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([200, 409]);
    expect(replies.find(({ status }) => status === 409)?.body).toMatchObject({
      currentVersion: 4,
    });
    expect((await historyOf('targeting', 'checkout-layout')).slice(-1)).toEqual([
      'production:4:targeting',
    ]);
  });

  it('never deadlocks when flags are created, killed and targeted at the same time', async () => {
    const environmentKeys = ['dev', 'staging', 'production'];
    const killedKeys = Array.from({ length: 8 }, (_, index) => `killed-${index}`);
    const targeted = Array.from({ length: 8 }, (_, index) => `targeted-${index}`);
    for (const key of [...killedKeys, ...targeted]) {
      await create({ type: 'boolean', key, name: key }, 'targeting');
    }
    for (const key of killedKeys) {
      for (const environment of environmentKeys) {
        await call('POST', `${flagsPath('targeting')}/${key}/environments/${environment}/enable`);
      }
    }
    const before = await revisionsOf('targeting');
    const replies = await Promise.all([
      ...killedKeys.map((key) =>
        call('POST', `${flagsPath('targeting')}/${key}/kill`, { allEnvironments: true }),
      ),
      ...targeted.flatMap((key) =>
        environmentKeys.map((environment) =>
          call('PUT', targetingPath(key, environment), {
            baseVersion: 1,
            rules: [{ condition: [], outcome: { kind: 'variant', variant: 'false' } }],
            defaultOutcome: { kind: 'variant', variant: 'true' },
          }),
        ),
      ),
      ...killedKeys.map((key) =>
        call('POST', flagsPath('targeting'), { type: 'boolean', key: `${key}-new`, name: key }),
      ),
    ]);
    expect(replies.map(({ status }) => status)).toEqual([
      ...killedKeys.map(() => 200),
      ...targeted.flatMap(() => environmentKeys.map(() => 200)),
      ...killedKeys.map(() => 201),
    ]);
    // Per environment: 8 kills, 8 saves and 8 creations.
    expect(await revisionsOf('targeting')).toEqual(
      before.map(({ key, revision }) => ({ key, revision: Number(revision) + 8 + 8 + 8 })),
    );
  });
});

const historyPath = (flag: string, environment = 'production'): string =>
  `${flagsPath('history')}/${flag}/environments/${environment}/versions`;

const currentSalts = async (): Promise<unknown[]> =>
  (
    await select(
      `SELECT DISTINCT v.snapshot->>'salt' AS salt FROM flag_versions v
       JOIN flags f ON f.id = v.flag_id
       WHERE f.key = 'layout'
         AND f.project_id = (SELECT id FROM projects WHERE key = 'history')
         AND v.version = (SELECT version FROM flag_environments s
                          WHERE s.flag_id = v.flag_id AND s.environment_id = v.environment_id)`,
    )
  ).map(({ salt }) => salt);

describe('the history of a flag', () => {
  const rollbackPath = (flag: string, version: number | string, environment = 'production') =>
    `${historyPath(flag, environment)}/${String(version)}/rollback`;
  const variants = [
    { key: 'one-page', value: 'One page' },
    { key: 'steps', value: 'Steps' },
    { key: 'modal', value: 'Modal' },
  ];
  const toModal = {
    condition: [{ attribute: 'plan', operator: 'equals', value: 'pro' }],
    outcome: { kind: 'variant', variant: 'modal' },
  };
  const versionsOf = async (flag: string, search = '') =>
    flagVersionListSchema.parse((await call('GET', `${historyPath(flag)}${search}`)).body);

  it('lists the versions of an environment newest first, with their content and no salt', async () => {
    expect((await call('POST', '/projects', { key: 'history', name: 'History' })).status).toBe(201);
    // A second flag, so a query that forgets the flag finds versions it must not.
    await create({ type: 'boolean', key: 'other', name: 'Other' }, 'history');
    await create(
      {
        type: 'string',
        key: 'layout',
        name: 'Layout',
        variants,
        offVariant: 'one-page',
        defaultOutcome: { kind: 'variant', variant: 'one-page' },
      },
      'history',
    );
    const targeting = `${flagsPath('history')}/layout/environments/production/targeting`;
    expect(
      (
        await call('PUT', targeting, {
          baseVersion: 1,
          rules: [toModal],
          defaultOutcome: { kind: 'variant', variant: 'steps' },
        })
      ).status,
    ).toBe(200);
    expect(
      (await call('POST', `${flagsPath('history')}/layout/environments/production/enable`)).status,
    ).toBe(200);

    const { items, nextCursor } = await versionsOf('layout');
    expect(nextCursor).toBeUndefined();
    expect(
      items.map(({ version, change, restoredVersion }) => [version, change, restoredVersion]),
    ).toEqual([
      [3, 'enable', null],
      [2, 'targeting', null],
      [1, 'create', null],
    ]);
    expect(items[0]).toEqual({
      version: 3,
      publishedAt: timestamp,
      change: 'enable',
      restoredVersion: null,
      content: {
        key: 'layout',
        type: 'string',
        variants,
        offVariant: 'one-page',
        enabled: true,
        rules: [{ id: expect.stringMatching(/^r_/), ...toModal }],
        defaultOutcome: { kind: 'variant', variant: 'steps' },
        minFormatVersion: 1,
      },
    });
    expect(JSON.stringify(items)).not.toContain('salt');
  });

  it('pages through the history with a cursor', async () => {
    const first = await versionsOf('layout', '?limit=2');
    expect(first.items.map(({ version }) => version)).toEqual([3, 2]);
    const second = await versionsOf('layout', `?limit=2&cursor=${first.nextCursor ?? ''}`);
    expect(second.items.map(({ version }) => version)).toEqual([1]);
    expect(second.nextCursor).toBeUndefined();
  });

  it('does not roll back to a version of another environment', async () => {
    const reply = await call('POST', rollbackPath('layout', 2, 'dev'), { baseVersion: 1 });
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'VERSION_NOT_FOUND' });
  });

  it('rolls back the rules and the default outcome and keeps the on/off state', async () => {
    const reply = await call('POST', rollbackPath('layout', 1), { baseVersion: 3 });
    expect(reply.status).toBe(200);
    const production = flagSchema
      .parse(reply.body)
      .environments.find(({ key }) => key === 'production');
    expect(production).toMatchObject({
      version: 4,
      enabled: true,
      rules: [],
      defaultOutcome: { kind: 'variant', variant: 'one-page' },
    });
    const [latest] = (await versionsOf('layout')).items;
    expect(latest).toMatchObject({
      version: 4,
      change: 'rollback',
      restoredVersion: 1,
      content: { enabled: true, rules: [] },
    });
  });

  it('keeps the ids of the rules it restores', async () => {
    const before = (await versionsOf('layout')).items.find(({ version }) => version === 2);
    await call('POST', rollbackPath('layout', 2), { baseVersion: 4 });
    const [latest] = (await versionsOf('layout')).items;
    expect(latest?.content.rules).toEqual(before?.content.rules);
  });

  it.each([
    ['an older base version', 5, { baseVersion: 4 }, 409, 'VERSION_CONFLICT'],
    ['an unknown version', 99, { baseVersion: 5 }, 404, 'VERSION_NOT_FOUND'],
    ['a version that is not a number', 'latest', { baseVersion: 5 }, 404, 'VERSION_NOT_FOUND'],
    ['a body without a base version', 1, {}, 400, 'VALIDATION_FAILED'],
  ])('answers a rollback to %s with %i %s', async (_label, version, body, status, code) => {
    const reply = await call('POST', rollbackPath('layout', version), body);
    expect(reply.status).toBe(status);
    expect(reply.body).toMatchObject({ code });
  });

  it('answers 409 VARIANT_REMOVED for a version that uses a variant the flag no longer has', async () => {
    expect((await call('POST', rollbackPath('layout', 1), { baseVersion: 5 })).status).toBe(200);
    expect(
      (await call('PATCH', `${flagsPath('history')}/layout`, { variants: variants.slice(0, 2) }))
        .status,
    ).toBe(200);
    const reply = await call('POST', rollbackPath('layout', 2), { baseVersion: 7 });
    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({
      code: 'VARIANT_REMOVED',
      detail: 'Version 2 uses variant modal, which the flag no longer has',
    });
  });

  it('reshuffles the salt and publishes it in every environment', async () => {
    const [before] = await currentSalts();
    const reply = await call('POST', `${flagsPath('history')}/layout/reshuffle-salt`);
    expect(reply.status).toBe(200);
    expect(reply.body).not.toHaveProperty('salt');
    const after = await currentSalts();
    expect(after).toHaveLength(1);
    expect(after[0]).not.toBe(before);
    expect((await historyOf('history', 'layout')).slice(-3)).toEqual([
      'dev:3:salt',
      'staging:3:salt',
      'production:8:salt',
    ]);
  });

  it('reads the history of an archived flag, but refuses to change it', async () => {
    await call('POST', `${flagsPath('history')}/layout/archive`);
    expect((await versionsOf('layout')).items[0]?.version).toBe(8);
    for (const [path, body] of [
      [rollbackPath('layout', 1), { baseVersion: 8 }],
      [`${flagsPath('history')}/layout/reshuffle-salt`, undefined],
    ] as const) {
      expect((await call('POST', path, body)).body).toMatchObject({
        status: 409,
        code: 'FLAG_ARCHIVED',
      });
    }
  });

  it.each([
    ['a cursor it did not issue', `${historyPath('layout')}?cursor=MA`, 400, 'INVALID_CURSOR'],
    ['an unknown flag', historyPath('nope'), 404, 'FLAG_NOT_FOUND'],
    ['an unknown environment', historyPath('layout', 'qa'), 404, 'ENVIRONMENT_NOT_FOUND'],
  ])('answers a history request for %s with %i %s', async (_label, path, status, code) => {
    const reply = await call('GET', path);
    expect(reply.status).toBe(status);
    expect(reply.body).toMatchObject({ code });
  });
});
