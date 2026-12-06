import { flagSchema } from '@flaglab/contracts';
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

async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Reply> {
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
