import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';
import { encodeCursor } from '#src/flags/flag-list.js';
import { type FlagWithStates, FlagsService } from '#src/flags/flags.service.js';
import {
  type EnvironmentRow,
  type ProjectRow,
  ProjectsService,
} from '#src/projects/projects.service.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { createTestApp } from '#src/testing/create-test-app.js';
import { stubTestEnv } from '#src/testing/test-env.js';

const PROJECT: ProjectRow = {
  id: '00000000-0000-4000-8000-000000000001',
  key: 'cartly',
  name: 'Cartly',
  createdAt: new Date('2026-12-05T10:00:00Z'),
};

const ENVIRONMENT: EnvironmentRow = {
  id: '00000000-0000-4000-8000-000000000002',
  projectId: PROJECT.id,
  key: 'production',
  production: true,
  position: 2,
  revision: 0,
  createdAt: new Date('2026-12-05T10:00:00Z'),
};

const OUTCOME = { kind: 'variant', variant: 'true' } as const;
const RULE = {
  id: 'r_1',
  condition: [{ attribute: 'country', operator: 'equals', value: 'DE' }],
  outcome: { kind: 'variant', variant: 'false' },
} as const;

const FOUND: FlagWithStates = {
  flag: {
    id: '00000000-0000-4000-8000-000000000005',
    projectId: PROJECT.id,
    key: 'new-checkout',
    name: 'New checkout',
    description: null,
    owner: 'Payments',
    type: 'boolean',
    source: 'admin',
    variants: [
      { key: 'true', value: true },
      { key: 'false', value: false },
    ],
    offVariant: 'false',
    salt: 'Jm3x0pQe5kq9VZb1n2sT4w',
    archivedAt: new Date('2026-12-06T12:00:00Z'),
    createdAt: new Date('2026-12-06T10:00:00Z'),
  },
  states: [
    {
      environment: 'dev',
      enabled: true,
      killedAt: null,
      defaultOutcome: OUTCOME,
      version: 3,
      rules: [RULE],
    },
    {
      environment: 'production',
      enabled: false,
      killedAt: new Date('2026-12-06T11:00:00Z'),
      defaultOutcome: OUTCOME,
      version: 4,
      rules: [],
    },
  ],
};

// What every response shows of FOUND: no internal IDs and no salt, dates as ISO strings.
const SHOWN = {
  key: 'new-checkout',
  name: 'New checkout',
  description: null,
  owner: 'Payments',
  type: 'boolean',
  source: 'admin',
  variants: FOUND.flag.variants,
  offVariant: 'false',
  archivedAt: '2026-12-06T12:00:00.000Z',
  createdAt: '2026-12-06T10:00:00.000Z',
  environments: [
    {
      key: 'dev',
      enabled: true,
      killedAt: null,
      defaultOutcome: OUTCOME,
      version: 3,
      rules: [RULE],
    },
    {
      key: 'production',
      enabled: false,
      killedAt: '2026-12-06T11:00:00.000Z',
      defaultOutcome: OUTCOME,
      version: 4,
      rules: [],
    },
  ],
};

let app: NestExpressApplication | undefined;
let base: string;
let flags: FlagsService;
let logs: ReturnType<typeof captureLogs>;

beforeAll(async () => {
  stubTestEnv();
  logs = captureLogs();
  app = await createTestApp();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1/projects`;
  flags = app.get(FlagsService);
  vi.spyOn(app.get(ProjectsService), 'find').mockImplementation((key) =>
    Promise.resolve(key === PROJECT.key ? PROJECT : undefined),
  );
  vi.spyOn(app.get(ProjectsService), 'findEnvironment').mockImplementation((projectId, key) =>
    Promise.resolve(projectId === PROJECT.id && key === ENVIRONMENT.key ? ENVIRONMENT : undefined),
  );
});

let service: {
  create: MockInstance<FlagsService['create']>;
  find: MockInstance<FlagsService['find']>;
  update: MockInstance<FlagsService['update']>;
  list: MockInstance<FlagsService['list']>;
  setEnabled: MockInstance<FlagsService['setEnabled']>;
  kill: MockInstance<FlagsService['kill']>;
  archive: MockInstance<FlagsService['archive']>;
  unarchive: MockInstance<FlagsService['unarchive']>;
};

beforeEach(() => {
  vi.clearAllMocks();
  service = {
    create: vi.spyOn(flags, 'create').mockResolvedValue(FOUND),
    find: vi.spyOn(flags, 'find').mockResolvedValue(FOUND),
    update: vi.spyOn(flags, 'update').mockResolvedValue(FOUND),
    list: vi.spyOn(flags, 'list').mockResolvedValue({ page: [FOUND], more: false }),
    setEnabled: vi.spyOn(flags, 'setEnabled').mockResolvedValue(FOUND),
    kill: vi.spyOn(flags, 'kill').mockResolvedValue(FOUND),
    archive: vi.spyOn(flags, 'archive').mockResolvedValue(FOUND),
    unarchive: vi.spyOn(flags, 'unarchive').mockResolvedValue(FOUND),
  };
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

async function call(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: unknown,
): Promise<{ status: number; headers: Headers; body: unknown }> {
  const response = await fetch(`${base}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  return { status: response.status, headers: response.headers, body: await response.json() };
}

describe('the flags controller', () => {
  it('creates a flag in the project of the path from the validated body', async () => {
    const reply = await call('POST', '/cartly/flags', {
      type: 'boolean',
      key: 'new-checkout',
      name: ' New checkout ',
    });
    expect(service.create).toHaveBeenCalledWith(PROJECT.id, {
      type: 'boolean',
      key: 'new-checkout',
      name: 'New checkout',
      offVariant: 'false',
      defaultOutcome: OUTCOME,
    });
    expect(reply.status).toBe(201);
    expect(reply.headers.get('location')).toBe('/api/v1/projects/cartly/flags/new-checkout');
    expect(reply.body).toEqual(SHOWN);
  });

  // The body is a union, which has no DTO class, so this checks the pipe on @Body.
  it.each([
    ['an unknown field', { type: 'boolean', key: 'x', name: 'X', enabled: true }],
    ['an unknown type', { type: 'number', key: 'x', name: 'X' }],
    ['a string flag without variants', { type: 'string', key: 'x', name: 'X' }],
    ['no body', undefined],
  ])('answers 400 VALIDATION_FAILED for %s without creating anything', async (_label, body) => {
    const reply = await call('POST', '/cartly/flags', body);
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(service.create).not.toHaveBeenCalled();
  });

  it('answers 404 PROJECT_NOT_FOUND when creating in an unknown project', async () => {
    const reply = await call('POST', '/nope/flags', { type: 'boolean', key: 'x', name: 'X' });
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'PROJECT_NOT_FOUND' });
    expect(service.create).not.toHaveBeenCalled();
  });

  it('reads a flag of the project of the path', async () => {
    const reply = await call('GET', '/cartly/flags/new-checkout');
    expect(service.find).toHaveBeenCalledWith(PROJECT.id, 'new-checkout');
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual(SHOWN);
  });

  it('answers 404 FLAG_NOT_FOUND for a flag the project does not have', async () => {
    service.find.mockResolvedValue(undefined);
    const reply = await call('GET', '/cartly/flags/nope');
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'FLAG_NOT_FOUND' });
  });

  it('answers 404 FLAG_NOT_FOUND for a key outside the key format without a lookup', async () => {
    const reply = await call('GET', '/cartly/flags/New-Checkout');
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'FLAG_NOT_FOUND' });
    expect(service.find).not.toHaveBeenCalled();
  });

  it('answers 404 PROJECT_NOT_FOUND when reading from an unknown project', async () => {
    const reply = await call('GET', '/nope/flags/new-checkout');
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'PROJECT_NOT_FOUND' });
    expect(service.find).not.toHaveBeenCalled();
  });

  it('updates a flag of the project of the path with the validated body', async () => {
    const reply = await call('PATCH', '/cartly/flags/new-checkout', {
      name: ' Renamed ',
      owner: null,
    });
    expect(service.update).toHaveBeenCalledWith(PROJECT.id, 'new-checkout', {
      name: 'Renamed',
      owner: null,
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual(SHOWN);
  });

  it.each([
    ['an empty body', {}],
    ['a key', { key: 'renamed' }],
    ['an unknown field', { enabled: true }],
  ])(
    'answers 400 VALIDATION_FAILED to an update with %s without updating',
    async (_label, body) => {
      const reply = await call('PATCH', '/cartly/flags/new-checkout', body);
      expect(reply.status).toBe(400);
      expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
      expect(service.update).not.toHaveBeenCalled();
    },
  );

  it('answers 404 FLAG_NOT_FOUND to an update of a flag the project does not have', async () => {
    service.update.mockResolvedValue(undefined);
    const reply = await call('PATCH', '/cartly/flags/nope', { name: 'Renamed' });
    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'FLAG_NOT_FOUND' });
  });

  it('answers 404 to an update of a key outside the key format or in an unknown project', async () => {
    expect(
      (await call('PATCH', '/cartly/flags/New-Checkout', { name: 'Renamed' })).body,
    ).toMatchObject({ status: 404, code: 'FLAG_NOT_FOUND' });
    expect(
      (await call('PATCH', '/nope/flags/new-checkout', { name: 'Renamed' })).body,
    ).toMatchObject({ status: 404, code: 'PROJECT_NOT_FOUND' });
    expect(service.update).not.toHaveBeenCalled();
  });

  it('lists the flags of the project with the parsed query and the key of the cursor', async () => {
    const reply = await call(
      'GET',
      `/cartly/flags?search=check&archived=true&source=code&limit=2&cursor=${encodeCursor('beta')}`,
    );
    expect(service.list).toHaveBeenCalledWith(PROJECT.id, {
      search: 'check',
      archived: true,
      source: 'code',
      limit: 2,
      after: 'beta',
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      items: [
        {
          key: SHOWN.key,
          name: SHOWN.name,
          owner: SHOWN.owner,
          type: SHOWN.type,
          source: SHOWN.source,
          archivedAt: SHOWN.archivedAt,
          createdAt: SHOWN.createdAt,
          environments: SHOWN.environments.map(({ key, enabled, killedAt }) => ({
            key,
            enabled,
            killedAt,
          })),
        },
      ],
    });
  });

  it('lists from the first page with the defaults when the query is empty', async () => {
    await call('GET', '/cartly/flags');
    expect(service.list).toHaveBeenCalledWith(PROJECT.id, {
      search: undefined,
      archived: false,
      source: undefined,
      limit: 50,
      after: undefined,
    });
  });

  it('gives the key of the last flag as the next cursor when another page follows', async () => {
    service.list.mockResolvedValue({ page: [FOUND], more: true });
    const reply = await call('GET', '/cartly/flags?limit=1');
    expect(reply.body).toMatchObject({ nextCursor: encodeCursor('new-checkout') });
  });

  it.each([
    ['a cursor it did not issue', '?cursor=!!!', 'INVALID_CURSOR'],
    ['an invalid limit', '?limit=0', 'VALIDATION_FAILED'],
    ['an unknown parameter', '?page=2', 'VALIDATION_FAILED'],
  ])('answers 400 for %s without listing', async (_label, search, code) => {
    const reply = await call('GET', `/cartly/flags${search}`);
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code });
    expect(service.list).not.toHaveBeenCalled();
  });

  it('answers 404 PROJECT_NOT_FOUND when listing an unknown project', async () => {
    const reply = await call('GET', '/nope/flags');
    expect(reply.body).toMatchObject({ status: 404, code: 'PROJECT_NOT_FOUND' });
    expect(service.list).not.toHaveBeenCalled();
  });

  it.each([
    ['enable', true],
    ['disable', false],
  ])('turns a flag on or off with %s in the environment of the path', async (action, enabled) => {
    const reply = await call(
      'POST',
      `/cartly/flags/new-checkout/environments/production/${action}`,
    );
    expect(service.setEnabled).toHaveBeenCalledWith(
      PROJECT.id,
      'new-checkout',
      ENVIRONMENT.id,
      enabled,
    );
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual(SHOWN);
  });

  it('kills a flag with the validated body', async () => {
    const reply = await call('POST', '/cartly/flags/new-checkout/kill', {
      environments: ['production'],
    });
    expect(service.kill).toHaveBeenCalledWith(PROJECT.id, 'new-checkout', {
      environments: ['production'],
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual(SHOWN);
  });

  it('answers 400 VALIDATION_FAILED to a kill that names no environments, without killing', async () => {
    const reply = await call('POST', '/cartly/flags/new-checkout/kill', {});
    expect(reply.body).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    expect(service.kill).not.toHaveBeenCalled();
  });

  it.each(['archive', 'unarchive'] as const)('%ss a flag of the project', async (action) => {
    const reply = await call('POST', `/cartly/flags/new-checkout/${action}`);
    expect(service[action]).toHaveBeenCalledWith(PROJECT.id, 'new-checkout');
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual(SHOWN);
  });

  it.each([
    [
      'an unknown environment',
      '/cartly/flags/new-checkout/environments/qa/enable',
      'ENVIRONMENT_NOT_FOUND',
    ],
    [
      'an environment key outside the key format',
      '/cartly/flags/new-checkout/environments/Production/disable',
      'ENVIRONMENT_NOT_FOUND',
    ],
    ['a flag key outside the key format', '/cartly/flags/New-Checkout/archive', 'FLAG_NOT_FOUND'],
    ['an unknown project', '/nope/flags/new-checkout/unarchive', 'PROJECT_NOT_FOUND'],
  ])('answers 404 for %s without a change', async (_label, path, code) => {
    const reply = await call('POST', path);
    expect(reply.body).toMatchObject({ status: 404, code });
    expect(service.setEnabled).not.toHaveBeenCalled();
    expect(service.archive).not.toHaveBeenCalled();
    expect(service.unarchive).not.toHaveBeenCalled();
  });

  it('answers 404 FLAG_NOT_FOUND when the service finds no such flag', async () => {
    service.kill.mockResolvedValue(undefined);
    const reply = await call('POST', '/cartly/flags/nope/kill', { allEnvironments: true });
    expect(reply.body).toMatchObject({ status: 404, code: 'FLAG_NOT_FOUND' });
  });
});
