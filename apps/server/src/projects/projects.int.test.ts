import { projectListSchema } from '@flaglab/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '#src/app.js';
import { stubIntegrationEnv, testServices } from '#src/testing/integration/services.js';

let app: NestExpressApplication | undefined;
let base: string;

beforeAll(async () => {
  stubIntegrationEnv();
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
});

afterAll(async () => {
  await app?.close();
  vi.unstubAllEnvs();
});

const create = (body: unknown): Promise<Response> =>
  fetch(`${base}/projects`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const get = async (path: string): Promise<{ status: number; body: unknown }> => {
  const response = await fetch(`${base}${path}`);
  return { status: response.status, body: await response.json() };
};

async function asDatabaseOwner(query: string): Promise<void> {
  const client = new Client({ connectionString: testServices().databaseUrl });
  await client.connect();
  try {
    await client.query(query);
  } finally {
    await client.end();
  }
}

const timestamp = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);

// The tests share this file's database and run in order.
describe('the projects API', () => {
  it('lists no projects at first', async () => {
    await expect(get('/projects')).resolves.toEqual({ status: 200, body: { items: [] } });
  });

  it('creates a project with its three environments', async () => {
    const response = await create({ key: 'cartly', name: '  Cartly  ' });
    expect(response.status).toBe(201);
    expect(response.headers.get('location')).toBe('/api/v1/projects/cartly');
    const project = { key: 'cartly', name: 'Cartly', createdAt: timestamp };
    expect(await response.json()).toEqual(project);

    await expect(get('/projects/cartly')).resolves.toEqual({ status: 200, body: project });
    await expect(get('/projects/cartly/environments')).resolves.toEqual({
      status: 200,
      body: {
        items: [
          { key: 'dev', production: false, createdAt: timestamp },
          { key: 'staging', production: false, createdAt: timestamp },
          { key: 'production', production: true, createdAt: timestamp },
        ],
      },
    });
  });

  it('answers 409 PROJECT_KEY_TAKEN for a key in use', async () => {
    const response = await create({ key: 'cartly', name: 'Another' });
    expect(response.status).toBe(409);
    expect(response.headers.get('content-type')).toMatch(/^application\/problem\+json/);
    expect(await response.json()).toMatchObject({ status: 409, code: 'PROJECT_KEY_TAKEN' });
  });

  it('lets only one of two concurrent creations with the same key succeed', async () => {
    const responses = await Promise.all([
      create({ key: 'race', name: 'First' }),
      create({ key: 'race', name: 'Second' }),
    ]);
    expect(responses.map((response) => response.status).toSorted((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const { items } = projectListSchema.parse((await get('/projects')).body);
    expect(items.filter(({ key }) => key === 'race')).toHaveLength(1);
  });

  it('lists projects by key in byte order', async () => {
    await create({ key: 'ab', name: 'AB' });
    await create({ key: 'a-b', name: 'A-B' });
    const { body } = await get('/projects');
    expect(body).toMatchObject({
      items: ['a-b', 'ab', 'cartly', 'race'].map((key) => ({ key })),
    });
  });

  it('answers 400 for an invalid request', async () => {
    const response = await create({ key: 'settings', name: 'Settings' });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: 'VALIDATION_FAILED',
      errors: [{ pointer: '#/key' }],
    });
  });

  it.each(['/projects/unknown', '/projects/unknown/environments', '/projects/Not_A_Key'])(
    'answers 404 PROJECT_NOT_FOUND for %s',
    async (path) => {
      await expect(get(path)).resolves.toMatchObject({
        status: 404,
        body: { code: 'PROJECT_NOT_FOUND' },
      });
    },
  );

  it('leaves no project behind when its environments cannot be created', async () => {
    await asDatabaseOwner(`
      CREATE FUNCTION reject_environment() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'rejected by the test'; END $$;
      CREATE TRIGGER reject_environment BEFORE INSERT ON environments
        FOR EACH ROW EXECUTE FUNCTION reject_environment();
    `);
    try {
      const response = await create({ key: 'half-made', name: 'Half made' });
      expect(response.status).toBe(500);
      await expect(get('/projects/half-made')).resolves.toMatchObject({ status: 404 });
    } finally {
      await asDatabaseOwner(`
        DROP TRIGGER reject_environment ON environments;
        DROP FUNCTION reject_environment();
      `);
    }
  });
});
