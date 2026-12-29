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
import { type ApiKeyRow, ApiKeysService } from '#src/api-keys/api-keys.service.js';
import { ProblemException } from '#src/errors/problem.js';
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

const KEY_ID = '00000000-0000-4000-8000-000000000003';
const NEW_KEY_ID = '00000000-0000-4000-8000-000000000004';
const PLAINTEXT = `flaglab_server_${'a'.repeat(39)}x9Qa`;

const row = (overrides: Partial<ApiKeyRow> = {}): ApiKeyRow => ({
  id: KEY_ID,
  environmentId: ENVIRONMENT.id,
  type: 'server',
  name: 'Backend',
  keyHash: Buffer.alloc(32),
  hint: 'x9Qa',
  createdAt: new Date('2026-12-05T11:00:00Z'),
  revokedAt: null,
  ...overrides,
});

// What every response shows of row(): no hash and no environment ID.
const shown = {
  id: KEY_ID,
  type: 'server',
  name: 'Backend',
  hint: 'x9Qa',
  createdAt: '2026-12-05T11:00:00.000Z',
  revokedAt: null,
};

let app: NestExpressApplication | undefined;
let base: string;
let apiKeys: ApiKeysService;
let logs: ReturnType<typeof captureLogs>;

beforeAll(async () => {
  stubTestEnv();
  logs = captureLogs();
  app = await createTestApp();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1/projects`;
  apiKeys = app.get(ApiKeysService);
  const projects = app.get(ProjectsService);
  vi.spyOn(projects, 'find').mockImplementation((key) =>
    Promise.resolve(key === PROJECT.key ? PROJECT : undefined),
  );
  vi.spyOn(projects, 'findEnvironment').mockImplementation((projectId, key) =>
    Promise.resolve(projectId === PROJECT.id && key === ENVIRONMENT.key ? ENVIRONMENT : undefined),
  );
});

type ServiceMethod = 'create' | 'list' | 'find' | 'rotate' | 'revoke';
let service: { [Method in ServiceMethod]: MockInstance<ApiKeysService[Method]> };

beforeEach(() => {
  vi.clearAllMocks();
  service = {
    create: vi.spyOn(apiKeys, 'create').mockResolvedValue({ row: row(), key: PLAINTEXT }),
    list: vi
      .spyOn(apiKeys, 'list')
      .mockResolvedValue([
        row({ id: NEW_KEY_ID }),
        row({ revokedAt: new Date('2026-12-05T12:00:00Z') }),
      ]),
    find: vi.spyOn(apiKeys, 'find').mockResolvedValue(row()),
    rotate: vi
      .spyOn(apiKeys, 'rotate')
      .mockResolvedValue({ row: row({ id: NEW_KEY_ID }), key: PLAINTEXT }),
    revoke: vi.spyOn(apiKeys, 'revoke').mockResolvedValue(),
  };
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

const keys = '/cartly/environments/production/api-keys';

async function call(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<{ status: number; headers: Headers; body: unknown }> {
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

describe('the API keys controller', () => {
  it('creates a key in the environment of the path and shows its plaintext once', async () => {
    const reply = await call('POST', keys, { type: 'server', name: ' Backend ' });
    expect(service.create).toHaveBeenCalledWith(ENVIRONMENT.id, {
      type: 'server',
      name: 'Backend',
    });
    expect(reply.status).toBe(201);
    expect(reply.headers.get('location')).toBe(`/api/v1/projects${keys}/${KEY_ID}`);
    expect(reply.headers.get('cache-control')).toBe('no-store');
    expect(reply.body).toEqual({ ...shown, key: PLAINTEXT });
  });

  it('lists the keys of the environment without plaintext', async () => {
    const reply = await call('GET', keys);
    expect(service.list).toHaveBeenCalledWith(ENVIRONMENT.id);
    expect(reply.body).toEqual({
      items: [
        { ...shown, id: NEW_KEY_ID },
        { ...shown, revokedAt: '2026-12-05T12:00:00.000Z' },
      ],
    });
  });

  it('reads one key', async () => {
    const reply = await call('GET', `${keys}/${KEY_ID}`);
    expect(service.find).toHaveBeenCalledWith(ENVIRONMENT.id, KEY_ID);
    expect(reply).toMatchObject({ status: 200, body: shown });
  });

  it('answers 404 API_KEY_NOT_FOUND for a key the service does not find', async () => {
    service.find.mockResolvedValue(undefined);
    await expect(call('GET', `${keys}/${KEY_ID}`)).resolves.toMatchObject({
      status: 404,
      body: { code: 'API_KEY_NOT_FOUND' },
    });
  });

  it('rotates a key and points Location at the new key', async () => {
    const reply = await call('POST', `${keys}/${KEY_ID}/rotate`);
    expect(service.rotate).toHaveBeenCalledWith(ENVIRONMENT.id, KEY_ID);
    expect(reply.status).toBe(201);
    expect(reply.headers.get('location')).toBe(`/api/v1/projects${keys}/${NEW_KEY_ID}`);
    expect(reply.headers.get('cache-control')).toBe('no-store');
    expect(reply.body).toEqual({ ...shown, id: NEW_KEY_ID, key: PLAINTEXT });
  });

  it('passes the problem of the service through', async () => {
    service.rotate.mockRejectedValue(new ProblemException(409, 'API_KEY_REVOKED'));
    await expect(call('POST', `${keys}/${KEY_ID}/rotate`)).resolves.toMatchObject({
      status: 409,
      body: { code: 'API_KEY_REVOKED' },
    });
  });

  it('revokes a key with 204 and no body', async () => {
    const reply = await call('POST', `${keys}/${KEY_ID}/revoke`);
    expect(service.revoke).toHaveBeenCalledWith(ENVIRONMENT.id, KEY_ID);
    expect(reply).toMatchObject({ status: 204, body: undefined });
  });

  it.each([
    ['an unknown project', 'GET', '/unknown/environments/production/api-keys', 'PROJECT_NOT_FOUND'],
    ['a malformed project key', 'GET', '/Not_A_Key/environments/QA/api-keys', 'PROJECT_NOT_FOUND'],
    ['an unknown environment', 'GET', '/cartly/environments/qa/api-keys', 'ENVIRONMENT_NOT_FOUND'],
    [
      'a malformed environment key',
      'POST',
      '/cartly/environments/Not_A_Key/api-keys/not-a-uuid/revoke',
      'ENVIRONMENT_NOT_FOUND',
    ],
    ['a malformed ID to read', 'GET', `${keys}/not-a-uuid`, 'API_KEY_NOT_FOUND'],
    ['a malformed ID to rotate', 'POST', `${keys}/not-a-uuid/rotate`, 'API_KEY_NOT_FOUND'],
    ['a malformed ID to revoke', 'POST', `${keys}/not-a-uuid/revoke`, 'API_KEY_NOT_FOUND'],
  ] as const)(
    'answers 404 for %s without asking the key service',
    async (_label, method, path, code) => {
      await expect(call(method, path)).resolves.toMatchObject({ status: 404, body: { code } });
      for (const lookup of [service.find, service.rotate, service.revoke]) {
        expect(lookup).not.toHaveBeenCalled();
      }
    },
  );
});
