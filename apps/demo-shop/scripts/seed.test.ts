// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEMO_USERS } from '../src/users.ts';
import {
  FLAGS,
  isRecord,
  KEY_NAME,
  PROJECT_KEY,
  SeedError,
  sameJson,
  seed,
  withEnv,
} from './seed.ts';

type Json = Readonly<Record<string, unknown>>;

function record(value: unknown): Json {
  return isRecord(value) ? value : {};
}

function records(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function servedVariants({ rules, defaultOutcome }: Environment): unknown[] {
  return [...rules.map(({ outcome }) => outcome), defaultOutcome].flatMap((outcome) => {
    const { variant, splits } = record(outcome);
    return variant === undefined ? records(splits).map((split) => split['variant']) : [variant];
  });
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}

type Environment = {
  key: string;
  enabled: boolean;
  version: number;
  rules: Json[];
  defaultOutcome: Json;
};

type Flag = {
  key: string;
  type: string;
  variants: Json[];
  offVariant: string;
  archivedAt: string | null;
  environments: Environment[];
};

type ApiKey = { id: string; type: string; name: string; revokedAt: string | null; key: string };

const ENVIRONMENTS = ['dev', 'staging', 'production'];

/** The admin API routes the seed uses, over in-memory data. */
class FakeFlaglab {
  readonly requests: string[] = [];
  readonly projects = new Set<string>();
  readonly flags = new Map<string, Flag>();
  readonly keys = new Map<string, ApiKey[]>(ENVIRONMENTS.map((key) => [key, []]));
  private nextId = 1;

  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(urlOf(input));
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? record(JSON.parse(init.body)) : {};
    this.requests.push(`${method} ${url.pathname}`);
    return this.route(method, url.pathname.split('/').slice(3), body);
  };

  // `path` starts after /api/v1: projects, then the project key, then the section.
  private route(method: string, path: string[], body: Json): Response {
    const [, , section, id, ...rest] = path;
    if (method === 'POST' && path.length === 1) {
      if (this.projects.has(String(body['key']))) {
        return problem(409, 'PROJECT_KEY_TAKEN');
      }
      this.projects.add(String(body['key']));
      return json(201, {});
    }
    if (section === 'environments' && id === undefined) {
      return json(200, { items: ENVIRONMENTS.map((key) => ({ key })) });
    }
    if (section === 'environments' && id !== undefined && rest[0] === 'api-keys') {
      return this.routeKeys(method, id, rest.slice(1), body);
    }
    if (section === 'flags') {
      return id === undefined ? this.createFlag(body) : this.routeFlag(method, id, rest, body);
    }
    return problem(404, 'NOT_FOUND');
  }

  private createFlag(body: Json): Response {
    const key = String(body['key']);
    if (this.flags.has(key)) {
      return problem(409, 'FLAG_KEY_TAKEN');
    }
    const flag: Flag = {
      key,
      type: String(body['type']),
      variants:
        body['type'] === 'boolean'
          ? [
              { key: 'true', value: true },
              { key: 'false', value: false },
            ]
          : records(body['variants']),
      offVariant: String(body['offVariant']),
      archivedAt: null,
      environments: ENVIRONMENTS.map((environment) => ({
        key: environment,
        enabled: false,
        version: 1,
        rules: [],
        defaultOutcome: record(body['defaultOutcome']),
      })),
    };
    this.flags.set(key, flag);
    return json(201, flag);
  }

  private routeFlag(method: string, key: string, rest: string[], body: Json): Response {
    const flag = this.flags.get(key);
    if (flag === undefined) {
      return problem(404, 'FLAG_NOT_FOUND');
    }
    const action = `${method} ${rest.filter((_, index) => index !== 1).join('/')}`;
    const environment = flag.environments.find(({ key: envKey }) => envKey === rest[1]);
    if (action === 'GET ') {
      return json(200, flag);
    }
    if (action === 'POST unarchive') {
      flag.archivedAt = null;
      return json(200, flag);
    }
    if (flag.archivedAt !== null) {
      return problem(409, 'FLAG_ARCHIVED');
    }
    if (action === 'PATCH ') {
      const kept = new Set(
        records(body['variants'] ?? flag.variants).map((variant) => variant['key']),
      );
      if (
        flag.environments.some((each) => servedVariants(each).some((variant) => !kept.has(variant)))
      ) {
        return problem(409, 'VARIANT_IN_USE');
      }
      Object.assign(flag, body);
      return json(200, flag);
    }
    if (environment === undefined) {
      return problem(404, 'ENVIRONMENT_NOT_FOUND');
    }
    if (action === 'PUT environments/targeting') {
      if (body['baseVersion'] !== environment.version) {
        return problem(409, 'VERSION_CONFLICT');
      }
      environment.rules = records(body['rules']).map((rule) => ({
        id: `r${String(this.nextId++)}`,
        ...rule,
      }));
      environment.defaultOutcome = record(body['defaultOutcome']);
      environment.version += 1;
      return json(200, flag);
    }
    if (action === 'POST environments/enable') {
      environment.enabled = true;
      environment.version += 1;
      return json(200, flag);
    }
    return problem(404, 'NOT_FOUND');
  }

  private routeKeys(method: string, environment: string, rest: string[], body: Json): Response {
    const keys = this.keys.get(environment);
    if (keys === undefined) {
      return problem(404, 'ENVIRONMENT_NOT_FOUND');
    }
    if (method === 'GET' && rest.length === 0) {
      return json(200, {
        items: keys.map(({ id, type, name, revokedAt }) => ({ id, type, name, revokedAt })),
      });
    }
    if (method === 'POST' && rest.length === 0) {
      const created = {
        id: `k${String(this.nextId++)}`,
        type: String(body['type']),
        name: String(body['name']),
        revokedAt: null,
        key: `flaglab_client_${String(this.nextId)}`,
      };
      keys.push(created);
      return json(201, created);
    }
    const key = keys.find(({ id }) => id === rest[0]);
    if (method === 'POST' && rest[1] === 'revoke' && key !== undefined) {
      key.revokedAt = '2027-01-02T00:00:00.000Z';
      return new Response(null, { status: 204 });
    }
    return problem(404, 'API_KEY_NOT_FOUND');
  }

  flag(key: string): Flag {
    const flag = this.flags.get(key);
    if (flag === undefined) {
      throw new Error(`No flag ${key}`);
    }
    return flag;
  }

  activeKeys(environment: string): ApiKey[] {
    return (this.keys.get(environment) ?? []).filter(({ revokedAt }) => revokedAt === null);
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function problem(status: number, code: string): Response {
  return json(status, { type: 'about:blank', title: 'Problem', status, code, requestId: 'r' });
}

async function invalid(): Promise<Response> {
  return problem(400, 'VALIDATION_FAILED');
}

async function unreachable(): Promise<Response> {
  throw new TypeError('fetch failed');
}

let dir: string;
let envFile: string;
let server: FakeFlaglab;
let logs: string[];

function run(args: string[] = [], env: Record<string, string> = {}) {
  return seed({
    args,
    env,
    fetch: server.fetch,
    envFile,
    log: (message) => {
      logs.push(message);
    },
  });
}

async function envFileText(): Promise<string> {
  return readFile(envFile, 'utf8');
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'demo-shop-seed-'));
  envFile = join(dir, '.env.local');
  server = new FakeFlaglab();
  logs = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('seed on an empty server', () => {
  it('creates the project and both flags with their targeting in every environment', async () => {
    await run();

    expect([...server.projects]).toEqual([PROJECT_KEY]);
    for (const seeded of FLAGS) {
      const flag = server.flag(seeded.create.key);
      for (const environment of flag.environments) {
        expect(environment.rules.map(({ condition, outcome }) => ({ condition, outcome }))).toEqual(
          seeded.targeting.rules,
        );
        expect(environment.defaultOutcome).toEqual(seeded.targeting.defaultOutcome);
      }
    }
  });

  it('enables the flags only in dev and writes a dev client key', async () => {
    await run();

    for (const { create } of FLAGS) {
      expect(
        server.flag(create.key).environments.map(({ key, enabled }) => [key, enabled]),
      ).toEqual([
        ['dev', true],
        ['staging', false],
        ['production', false],
      ]);
    }
    const [key] = server.activeKeys('dev');
    expect(key).toMatchObject({ type: 'client', name: KEY_NAME });
    expect(await envFileText()).toBe(
      `VITE_FLAGLAB_URL=http://127.0.0.1:3000\nVITE_FLAGLAB_CLIENT_KEY=${String(key?.key)}\n`,
    );
    expect(server.activeKeys('staging')).toEqual([]);
  });

  it('makes an existing env file private', async () => {
    await writeFile(envFile, 'OTHER=1\n', { mode: 0o644 });

    await run();

    expect((await stat(envFile)).mode & 0o777).toBe(0o600);
  });

  it('keeps the key out of the log and the env file private', async () => {
    await run();

    const [key] = server.activeKeys('dev');
    expect(logs).toHaveLength(1);
    expect(logs.join('\n')).not.toContain(String(key?.key));
    expect((await stat(envFile)).mode & 0o777).toBe(0o600);
  });

  it('seeds the environment it is given, on the server in FLAGLAB_URL', async () => {
    await run(['production'], { FLAGLAB_URL: 'https://flags.example.com//' });

    expect(
      server.flag('checkout-button').environments.find(({ key }) => key === 'production'),
    ).toMatchObject({
      enabled: true,
    });
    expect(server.activeKeys('dev')).toEqual([]);
    expect(server.activeKeys('production')).toHaveLength(1);
    expect(await envFileText()).toContain('VITE_FLAGLAB_URL=https://flags.example.com\n');
  });

  it('stops at an environment the project does not have', async () => {
    await expect(run(['qa'])).rejects.toThrow(
      new SeedError('The project demo-shop has no environment qa.'),
    );
  });
});

describe('the seeded data', () => {
  it('shows the banner to one country and keeps it off by default', async () => {
    await run();

    const [dev] = server.flag('free-shipping-banner').environments;
    expect(dev?.defaultOutcome).toEqual({ kind: 'variant', variant: 'false' });
    expect(dev?.rules).toMatchObject([
      {
        condition: [{ attribute: 'country', operator: 'equals', value: 'DE' }],
        outcome: { kind: 'variant', variant: 'true' },
      },
    ]);
  });

  it('gives the pro plan the express button and splits everyone else by user', async () => {
    await run();

    const flag = server.flag('checkout-button');
    const [dev] = flag.environments;
    expect(flag.variants.map(({ key }) => key)).toEqual(['classic', 'express', 'one-click']);
    expect(dev?.rules).toMatchObject([
      {
        condition: [{ attribute: 'plan', operator: 'equals', value: 'pro' }],
        outcome: { kind: 'variant', variant: 'express' },
      },
    ]);
    const { kind, bucketingKey, splits } = record(dev?.defaultOutcome);
    expect({ kind, bucketingKey }).toEqual({ kind: 'rollout', bucketingKey: 'userId' });
    expect(records(splits).map(({ variant }) => variant)).toEqual([
      'classic',
      'express',
      'one-click',
    ]);
    expect(records(splits).reduce((sum, { weight }) => sum + Number(weight), 0)).toBe(10_000);
  });

  it('matches exactly one demo user with each rule', () => {
    expect(DEMO_USERS.filter(({ context }) => context['country'] === 'DE')).toHaveLength(1);
    expect(DEMO_USERS.filter(({ context }) => context['plan'] === 'pro')).toHaveLength(1);
  });
});

describe('seed again', () => {
  it('publishes nothing new when the data is as the seed left it', async () => {
    await run();
    const versions = FLAGS.map(({ create }) =>
      server.flag(create.key).environments.map(({ version }) => version),
    );
    server.requests.length = 0;

    await run();

    expect(
      FLAGS.map(({ create }) => server.flag(create.key).environments.map(({ version }) => version)),
    ).toEqual(versions);
    expect(server.requests.filter((request) => /^(PUT|PATCH)|enable$/.test(request))).toEqual([]);
  });

  it('revokes the previous seed key, keeps other keys and replaces the key in the env file', async () => {
    await run();
    const [first] = server.activeKeys('dev');
    server.keys
      .get('dev')
      ?.push({ id: 'mine', type: 'client', name: 'my laptop', revokedAt: null, key: 'x' });
    await writeFile(envFile, `# mine\nOTHER=1\n${await envFileText()}`);

    await run();

    const active = server.activeKeys('dev');
    expect(active.map(({ name }) => name)).toEqual(['my laptop', KEY_NAME]);
    expect(active[1]?.id).not.toBe(first?.id);
    expect(await envFileText()).toBe(
      `# mine\nOTHER=1\nVITE_FLAGLAB_URL=http://127.0.0.1:3000\nVITE_FLAGLAB_CLIENT_KEY=${String(active[1]?.key)}\n`,
    );
  });

  it('restores an archived flag, its variants and its targeting', async () => {
    await run();
    const flag = server.flag('checkout-button');
    flag.archivedAt = '2027-01-01T00:00:00.000Z';
    flag.variants = [...flag.variants, { key: 'green', value: 'green' }];
    flag.offVariant = 'express';
    const production = flag.environments[2];
    if (production === undefined) {
      throw new Error('No production environment');
    }
    production.defaultOutcome = { kind: 'variant', variant: 'green' };

    await run();

    expect(flag.archivedAt).toBeNull();
    expect(flag.variants.map(({ key }) => key)).toEqual(['classic', 'express', 'one-click']);
    expect(flag.offVariant).toBe('classic');
    expect(production.defaultOutcome).toEqual(FLAGS[1]?.targeting.defaultOutcome);
    expect(server.requests.filter((request) => request.startsWith('PUT'))).toEqual([
      ...Array.from(
        ['dev', 'staging', 'production'],
        (environment) =>
          `PUT /api/v1/projects/demo-shop/flags/free-shipping-banner/environments/${environment}/targeting`,
      ),
      ...Array.from(
        ['dev', 'staging', 'production'],
        (environment) =>
          `PUT /api/v1/projects/demo-shop/flags/checkout-button/environments/${environment}/targeting`,
      ),
      'PUT /api/v1/projects/demo-shop/flags/checkout-button/environments/production/targeting',
    ]);
  });

  it('changes only the off variant of a boolean flag', async () => {
    await run();
    server.flag('free-shipping-banner').offVariant = 'true';
    server.requests.length = 0;

    await run();

    expect(server.flag('free-shipping-banner').offVariant).toBe('false');
    expect(server.requests).toContain(
      'PATCH /api/v1/projects/demo-shop/flags/free-shipping-banner',
    );
  });
});

describe('seed fails', () => {
  it('when a flag of the same key has another type, leaving the env file as it was', async () => {
    await writeFile(envFile, 'OTHER=1\n');
    server.projects.add(PROJECT_KEY);
    server.flags.set('checkout-button', {
      key: 'checkout-button',
      type: 'boolean',
      variants: [],
      offVariant: 'false',
      archivedAt: null,
      environments: [],
    });

    await expect(run()).rejects.toThrow(/exists as a boolean flag, not a string one/);
    expect(await envFileText()).toBe('OTHER=1\n');
  });

  it('with the problem code when the server refuses a change', async () => {
    await run();
    const fetchFn = server.fetch;
    const conflicting: typeof fetch = async (input, init) =>
      init?.method === 'PUT' ? problem(409, 'VERSION_CONFLICT') : fetchFn(input, init);
    server.flag('free-shipping-banner').environments.forEach((environment) => {
      environment.rules = [];
    });
    const before = await envFileText();

    await expect(
      seed({ args: [], env: {}, fetch: conflicting, envFile, log: () => undefined }),
    ).rejects.toThrow(
      new SeedError(
        'PUT /projects/demo-shop/flags/free-shipping-banner/environments/dev/targeting answered 409 (VERSION_CONFLICT).',
      ),
    );
    expect(await envFileText()).toBe(before);
  });

  it('when the project cannot be created', async () => {
    await writeFile(envFile, 'OTHER=1\n');

    await expect(
      seed({ args: [], env: {}, fetch: invalid, envFile, log: () => undefined }),
    ).rejects.toThrow('POST /projects answered 400 (VALIDATION_FAILED).');
    expect(await envFileText()).toBe('OTHER=1\n');
  });

  it('when a flag cannot be created', async () => {
    server.projects.add(PROJECT_KEY);
    const fetchFn = server.fetch;
    const refusing: typeof fetch = async (input, init) =>
      urlOf(input).endsWith('/flags')
        ? new Response('<html>Bad gateway</html>', { status: 502 })
        : fetchFn(input, init);

    await expect(
      seed({ args: [], env: {}, fetch: refusing, envFile, log: () => undefined }),
    ).rejects.toThrow('POST /projects/demo-shop/flags answered 502 (no problem code).');
    await expect(stat(envFile)).rejects.toThrow(/ENOENT/);
  });

  it('when the server cannot be reached', async () => {
    await expect(
      seed({
        args: [],
        env: { FLAGLAB_URL: 'http://127.0.0.1:1' },
        fetch: unreachable,
        envFile,
        log: () => undefined,
      }),
    ).rejects.toThrow(
      'Cannot reach the Flaglab server at http://127.0.0.1:1: TypeError: fetch failed',
    );
    await expect(stat(envFile)).rejects.toThrow(/ENOENT/);
  });

  it('when the env file cannot be read', async () => {
    await run(['dev']);
    envFile = dir;
    server.requests.length = 0;

    await expect(run()).rejects.toThrow(/EISDIR/);
    expect(server.requests).toEqual([]);
  });
});

describe('seed stops on an answer it does not understand', () => {
  it('such as a list without items', async () => {
    const fetchFn = server.fetch;
    const odd: typeof fetch = async (input, init) =>
      urlOf(input).endsWith('/environments')
        ? json(200, { environments: [] })
        : fetchFn(input, init);

    await expect(
      seed({ args: [], env: {}, fetch: odd, envFile, log: () => undefined }),
    ).rejects.toThrow(
      new SeedError(
        'GET /projects/demo-shop/environments answered a body the seed does not understand.',
      ),
    );
  });
});

describe('the seed command', () => {
  it('prints the problem and exits with 1', () => {
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('seed.ts', import.meta.url)), 'dev'],
      {
        env: { ...process.env, FLAGLAB_URL: 'http://127.0.0.1:1' },
        encoding: 'utf8',
      },
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^Cannot reach the Flaglab server at http:\/\/127\.0\.0\.1:1: /);
    expect(result.stdout).toBe('');
  });
});

describe('withEnv', () => {
  it('appends to an empty file', () => {
    expect(withEnv('', { A: '1' })).toBe('A=1\n');
  });

  it('keeps one line per name, where the first was', () => {
    expect(withEnv('A=old\nB=2\nA=older\n', { A: 'new' })).toBe('A=new\nB=2\n');
  });

  it('replaces a value in place and adds a final line break', () => {
    expect(withEnv('A=old\nB=2', { A: 'new' })).toBe('A=new\nB=2\n');
  });
});

describe('sameJson', () => {
  it.each([
    [{ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }, true],
    [{ a: 1 }, { a: 1, b: 2 }, false],
    [[1, 2], [2, 1], false],
    [[1], { 0: 1 }, false],
    ['a', 'a', true],
    [null, {}, false],
  ])('compares %j and %j', (a, b, same) => {
    expect(sameJson(a, b)).toBe(same);
  });
});
