import { chmod, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const PROJECT_KEY = 'demo-shop';
export const KEY_NAME = 'demo-shop seed';
const DEFAULT_URL = 'http://127.0.0.1:3000';
const DEFAULT_ENVIRONMENT = 'dev';
const ENV_FILE = fileURLToPath(new URL('../.env.local', import.meta.url));

type Outcome =
  | { readonly kind: 'variant'; readonly variant: string }
  | {
      readonly kind: 'rollout';
      readonly bucketingKey: string;
      readonly splits: readonly { readonly variant: string; readonly weight: number }[];
    };

type Rule = {
  readonly condition: readonly {
    readonly attribute: string;
    readonly operator: string;
    readonly value: unknown;
  }[];
  readonly outcome: Outcome;
};

type Targeting = { readonly rules: readonly Rule[]; readonly defaultOutcome: Outcome };

type FlagSeed = {
  readonly create: Readonly<Record<string, unknown>> & {
    readonly key: string;
    readonly type: string;
  };
  readonly variants?: readonly { readonly key: string; readonly value: string }[];
  readonly offVariant: string;
  readonly targeting: Targeting;
};

const CHECKOUT_VARIANTS = [
  { key: 'classic', value: 'classic' },
  { key: 'express', value: 'express' },
  { key: 'one-click', value: 'one-click' },
] as const;

// The demo users in src/users.ts match these rules: Anna is in DE, Ben is on the pro plan.
export const FLAGS: readonly FlagSeed[] = [
  {
    create: {
      key: 'free-shipping-banner',
      name: 'Free shipping banner',
      description: 'Shows a free-shipping banner on the product list.',
      type: 'boolean',
      offVariant: 'false',
      defaultOutcome: { kind: 'variant', variant: 'false' },
    },
    offVariant: 'false',
    targeting: {
      rules: [
        {
          condition: [{ attribute: 'country', operator: 'equals', value: 'DE' }],
          outcome: { kind: 'variant', variant: 'true' },
        },
      ],
      defaultOutcome: { kind: 'variant', variant: 'false' },
    },
  },
  {
    create: {
      key: 'checkout-button',
      name: 'Checkout button',
      description: 'The label and style of the button that places an order.',
      type: 'string',
      variants: CHECKOUT_VARIANTS,
      offVariant: 'classic',
      defaultOutcome: { kind: 'variant', variant: 'classic' },
    },
    variants: CHECKOUT_VARIANTS,
    offVariant: 'classic',
    targeting: {
      rules: [
        {
          condition: [{ attribute: 'plan', operator: 'equals', value: 'pro' }],
          outcome: { kind: 'variant', variant: 'express' },
        },
      ],
      defaultOutcome: {
        kind: 'rollout',
        bucketingKey: 'userId',
        splits: [
          { variant: 'classic', weight: 3334 },
          { variant: 'express', weight: 3333 },
          { variant: 'one-click', weight: 3333 },
        ],
      },
    },
  },
];

// Only the fields the seed reads, checked at run time: the script cannot import the API's schemas.
type FlagEnvironment = {
  readonly key: string;
  readonly enabled: boolean;
  readonly version: number;
  readonly rules: readonly unknown[];
  readonly defaultOutcome: unknown;
};

type Flag = {
  readonly type: string;
  readonly variants: readonly unknown[];
  readonly offVariant: string;
  readonly archivedAt: string | null;
  readonly environments: readonly FlagEnvironment[];
};

type ApiKey = { readonly id: string; readonly name: string; readonly revokedAt: string | null };

type Guard<T> = (value: unknown) => value is T;

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFlagEnvironment(value: unknown): value is FlagEnvironment {
  return (
    isRecord(value) &&
    typeof value['key'] === 'string' &&
    typeof value['enabled'] === 'boolean' &&
    typeof value['version'] === 'number' &&
    Array.isArray(value['rules'])
  );
}

function isFlag(value: unknown): value is Flag {
  return (
    isRecord(value) &&
    typeof value['type'] === 'string' &&
    Array.isArray(value['variants']) &&
    typeof value['offVariant'] === 'string' &&
    (value['archivedAt'] === null || typeof value['archivedAt'] === 'string') &&
    Array.isArray(value['environments']) &&
    value['environments'].every(isFlagEnvironment)
  );
}

function isApiKey(value: unknown): value is ApiKey {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['name'] === 'string' &&
    (value['revokedAt'] === null || typeof value['revokedAt'] === 'string')
  );
}

function isKeyList(value: unknown): value is { readonly items: readonly ApiKey[] } {
  return isRecord(value) && Array.isArray(value['items']) && value['items'].every(isApiKey);
}

function isCreatedKey(value: unknown): value is { readonly key: string } {
  return isRecord(value) && typeof value['key'] === 'string';
}

function isEnvironmentList(
  value: unknown,
): value is { readonly items: readonly { readonly key: string }[] } {
  return (
    isRecord(value) &&
    Array.isArray(value['items']) &&
    value['items'].every((item) => isRecord(item) && typeof item['key'] === 'string')
  );
}

function isEmpty(value: unknown): value is undefined {
  return value === undefined;
}

export class SeedError extends Error {}

type Response = { readonly status: number; readonly body: unknown };

class Api {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(baseUrl: string, fetchFn: typeof fetch) {
    this.baseUrl = baseUrl;
    this.fetchFn = fetchFn;
  }

  async send(method: string, path: string, body?: unknown): Promise<Response> {
    let response: globalThis.Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/api/v1${path}`, {
        method,
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      throw new SeedError(`Cannot reach the Flaglab server at ${this.baseUrl}: ${String(error)}`, {
        cause: error,
      });
    }
    return { status: response.status, body: parseJson(await response.text()) };
  }

  /** Sends a request and fails unless it answers `expected` with a body that `guard` accepts. */
  async call<T>(
    method: string,
    path: string,
    guard: Guard<T>,
    { body, expected = 200 }: { readonly body?: unknown; readonly expected?: number } = {},
  ): Promise<T> {
    const response = await this.send(method, path, body);
    if (response.status !== expected) {
      throw problemError(method, path, response);
    }
    if (!guard(response.body)) {
      throw new SeedError(`${method} ${path} answered a body the seed does not understand.`);
    }
    return response.body;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // An empty 204 or a proxy's HTML error page: the status alone says what happened.
    return undefined;
  }
}

function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') {
    end -= 1;
  }
  return url.slice(0, end);
}

function problemCode({ body }: Response): string | undefined {
  return isRecord(body) && typeof body['code'] === 'string' ? body['code'] : undefined;
}

function problemError(method: string, path: string, response: Response): SeedError {
  const code = problemCode(response) ?? 'no problem code';
  return new SeedError(`${method} ${path} answered ${String(response.status)} (${code}).`);
}

/** Compares JSON values regardless of key order. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => sameJson(item, b[index]))
    );
  }
  if (isRecord(a) && isRecord(b)) {
    const aKeys = Object.keys(a);
    return aKeys.length === Object.keys(b).length && aKeys.every((key) => sameJson(a[key], b[key]));
  }
  return a === b;
}

function hasTargeting(environment: FlagEnvironment, targeting: Targeting): boolean {
  // Rule ids are assigned by the server, so they are left out of the comparison.
  const rules = environment.rules.map((rule) =>
    isRecord(rule) ? { condition: rule['condition'], outcome: rule['outcome'] } : rule,
  );
  return (
    sameJson(rules, targeting.rules) &&
    sameJson(environment.defaultOutcome, targeting.defaultOutcome)
  );
}

async function seedFlag(api: Api, flagSeed: FlagSeed, environmentKey: string): Promise<void> {
  const { key, type } = flagSeed.create;
  const flags = `/projects/${PROJECT_KEY}/flags`;
  const path = `${flags}/${key}`;

  const created = await api.send('POST', flags, flagSeed.create);
  let flag: Flag;
  if (created.status === 201 && isFlag(created.body)) {
    flag = created.body;
  } else if (created.status === 409 && problemCode(created) === 'FLAG_KEY_TAKEN') {
    flag = await api.call('GET', path, isFlag);
  } else {
    throw problemError('POST', flags, created);
  }

  if (flag.type !== type) {
    throw new SeedError(
      `The flag ${key} exists as a ${flag.type} flag, not a ${type} one. Seed a server without a ${PROJECT_KEY} project.`,
    );
  }
  if (flag.archivedAt !== null) {
    flag = await api.call('POST', `${path}/unarchive`, isFlag);
  }
  const wanted = flagSeed.variants ?? [];
  const variantsChanged = flagSeed.variants !== undefined && !sameJson(flag.variants, wanted);
  // The server refuses to remove a variant that targeting still serves, so a variant added since
  // the last seed stays until the targeting below no longer uses it.
  const added = variantsChanged
    ? flag.variants.filter(
        (variant) =>
          isRecord(variant) &&
          !wanted.some(
            (seeded) => seeded.key === variant['key'] || seeded.value === variant['value'],
          ),
      )
    : [];
  if (variantsChanged || flag.offVariant !== flagSeed.offVariant) {
    flag = await api.call('PATCH', path, isFlag, {
      body: {
        ...(variantsChanged ? { variants: [...wanted, ...added] } : {}),
        offVariant: flagSeed.offVariant,
      },
    });
  }

  for (const environment of flag.environments) {
    if (!hasTargeting(environment, flagSeed.targeting)) {
      await api.call('PUT', `${path}/environments/${environment.key}/targeting`, isFlag, {
        body: { baseVersion: environment.version, ...flagSeed.targeting },
      });
    }
  }
  if (added.length > 0) {
    await api.call('PATCH', path, isFlag, { body: { variants: wanted } });
  }

  if (flag.environments.some(({ key: envKey, enabled }) => envKey === environmentKey && !enabled)) {
    await api.call('POST', `${path}/environments/${environmentKey}/enable`, isFlag);
  }
}

async function replaceClientKey(api: Api, environmentKey: string): Promise<string> {
  const keys = `/projects/${PROJECT_KEY}/environments/${environmentKey}/api-keys`;
  const { items } = await api.call('GET', keys, isKeyList);
  // Revoking first keeps any number of runs under the limit of active keys per environment.
  for (const key of items) {
    if (key.name === KEY_NAME && key.revokedAt === null) {
      await api.call('POST', `${keys}/${key.id}/revoke`, isEmpty, { expected: 204 });
    }
  }
  const created = await api.call('POST', keys, isCreatedKey, {
    body: { type: 'client', name: KEY_NAME },
    expected: 201,
  });
  return created.key;
}

/** Sets `entries` in a dotenv text, keeping its other lines. */
export function withEnv(text: string, entries: Readonly<Record<string, string>>): string {
  const values = new Map(Object.entries(entries));
  const written = new Set<string>();
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  // A repeated name is dropped: dotenv takes the last line, which would keep a revoked key.
  const kept = lines.flatMap((line) => {
    const name = line.split('=', 1)[0]?.trim() ?? '';
    const value = values.get(name);
    if (value === undefined) {
      return [line];
    }
    if (written.has(name)) {
      return [];
    }
    written.add(name);
    return [`${name}=${value}`];
  });
  for (const [name, value] of values) {
    if (!written.has(name)) {
      kept.push(`${name}=${value}`);
    }
  }
  return `${kept.join('\n')}\n`;
}

async function readIfExists(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (isRecord(error) && error['code'] === 'ENOENT') {
      return '';
    }
    throw error;
  }
}

export type SeedOptions = {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly fetch: typeof fetch;
  readonly envFile?: string;
  readonly log: (message: string) => void;
};

export async function seed({
  args,
  env,
  fetch: fetchFn,
  envFile = ENV_FILE,
  log,
}: SeedOptions): Promise<void> {
  const url = withoutTrailingSlashes(env['FLAGLAB_URL'] ?? DEFAULT_URL);
  const environmentKey = args[0] ?? DEFAULT_ENVIRONMENT;
  const api = new Api(url, fetchFn);

  // Read before any change, so a file that cannot be read stops the seed before it revokes a key.
  const current = await readIfExists(envFile);

  const project = await api.send('POST', '/projects', { key: PROJECT_KEY, name: 'Demo shop' });
  if (
    project.status !== 201 &&
    !(project.status === 409 && problemCode(project) === 'PROJECT_KEY_TAKEN')
  ) {
    throw problemError('POST', '/projects', project);
  }
  const environments = await api.call(
    'GET',
    `/projects/${PROJECT_KEY}/environments`,
    isEnvironmentList,
  );
  if (!environments.items.some(({ key }) => key === environmentKey)) {
    throw new SeedError(`The project ${PROJECT_KEY} has no environment ${environmentKey}.`);
  }

  for (const flag of FLAGS) {
    await seedFlag(api, flag, environmentKey);
  }

  const key = await replaceClientKey(api, environmentKey);
  await writeFile(
    envFile,
    withEnv(current, { VITE_FLAGLAB_URL: url, VITE_FLAGLAB_CLIENT_KEY: key }),
    {
      mode: 0o600,
    },
  );
  // mode applies only to a new file; a copied .env.example would stay readable by everyone.
  await chmod(envFile, 0o600);

  log(
    `Seeded the ${PROJECT_KEY} project: flags enabled in ${environmentKey}, a new client key written to ${envFile}.`,
  );
}

if (import.meta.main) {
  try {
    await seed({
      args: process.argv.slice(2),
      env: process.env,
      fetch,
      log: (message) => {
        console.log(message);
      },
    });
  } catch (error) {
    console.error(error instanceof SeedError ? error.message : error);
    process.exitCode = 1;
  }
}
