// The built server, run as its own process, and the built SDK, as an application uses them.
import { type ChildProcess, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { createdApiKeySchema } from '@flaglab/contracts';
import { type Client, createClient } from '@flaglab/sdk-js';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

// Provided by the server's integration global setup, which this suite reuses.
declare module 'vitest' {
  export interface ProvidedContext {
    services: {
      postgres: { adminUrl: string; templateDatabase: string };
      valkey: { url: string };
    };
  }
}

const SERVER = resolve(import.meta.dirname, '../apps/server/dist/main.js');
// Real services answer slower on a cold CI runner than Vitest's default of one second.
const WAIT = { timeout: 15_000, interval: 100 };
const ENVIRONMENT = '/projects/shop/environments/production';
const FLAG = '/projects/shop/flags/banner/environments/production';

let server: ChildProcess | undefined;
let baseUrl = '';
let serverOutput = '';
const clients: Client[] = [];

function collect(chunk: Buffer): void {
  serverOutput += chunk.toString();
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => {
        if (address === null || typeof address === 'string') {
          reject(new Error('No port was assigned'));
        } else {
          resolvePort(address.port);
        }
      });
    });
  });
}

async function post(path: string, body?: unknown): Promise<Response> {
  const response = await fetch(`${baseUrl}/api/v1${path}`, {
    method: 'POST',
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) {
    throw new Error(`POST ${path} answered ${String(response.status)}`);
  }
  return response;
}

beforeAll(async () => {
  const { postgres, valkey } = inject('services');
  // The template database already has the migrations. A second root integration file would run
  // in parallel on it and needs a database of its own, as the server's tests create.
  const databaseUrl = new URL(postgres.adminUrl);
  databaseUrl.pathname = `/${postgres.templateDatabase}`;
  const port = String(await freePort());
  server = spawn(process.execPath, [SERVER], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl.href,
      REDIS_URL: valkey.url,
      PORT: port,
      LOG_LEVEL: 'warn',
    },
  });
  server.stdout?.on('data', collect);
  server.stderr?.on('data', collect);
  baseUrl = `http://127.0.0.1:${port}`;
  await vi
    .waitUntil(
      () =>
        fetch(`${baseUrl}/readyz`).then(
          (response) => response.ok,
          () => false,
        ),
      WAIT,
    )
    .catch((error: unknown) => {
      throw new Error(`The server did not become ready:\n${serverOutput}`, { cause: error });
    });

  await post('/projects', { key: 'shop', name: 'Shop' });
  await post('/projects/shop/flags', { type: 'boolean', key: 'banner', name: 'Banner' });
});

afterAll(() => {
  for (const client of clients) {
    client.close();
  }
  server?.kill();
});

describe('the SDK against the built server', () => {
  it('receives a publish, and stops for good once its key is revoked', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const created = createdApiKeySchema.parse(
      await (await post(`${ENVIRONMENT}/api-keys`, { type: 'client', name: 'web' })).json(),
    );
    const requests = vi.spyOn(globalThis, 'fetch');
    const client = createClient({ key: created.key, baseUrl, context: { userId: 'user-1' } });
    clients.push(client);
    await client.ready();
    // The SDK fetches the configuration again once the stream's headers arrive; after that
    // fetch, a publish can reach it only through the stream.
    const configRequests = (): Promise<Response>[] =>
      requests.mock.calls.flatMap(([url], index) =>
        typeof url === 'string' && url.endsWith('/sdk/config')
          ? [requests.mock.results[index]?.value]
          : [],
      );
    await vi.waitUntil(() => configRequests().length === 2, WAIT);
    await configRequests()[1];
    expect(client.getDetails('banner', true)).toMatchObject({
      value: false,
      reason: 'FLAG_DISABLED',
    });

    await post(`${FLAG}/enable`);
    await vi.waitUntil(() => client.getValue('banner', false), WAIT);

    // A client with a key of its own shows when the next publish has been delivered.
    const other = createdApiKeySchema.parse(
      await (await post(`${ENVIRONMENT}/api-keys`, { type: 'client', name: 'control' })).json(),
    );
    const control = createClient({ key: other.key, baseUrl });
    clients.push(control);
    await control.ready();

    await post(`${ENVIRONMENT}/api-keys/${created.id}/revoke`);
    await vi.waitUntil(() => error.mock.calls.length > 0, WAIT);
    expect(error.mock.calls).toStrictEqual([
      [
        'Flaglab: the server refused the key (401), so the client stopped updating; check that the key is not revoked and that a server key is not used in a browser.',
      ],
    ]);
    await post(`${FLAG}/disable`);
    await vi.waitUntil(() => !control.getValue('banner', true), WAIT);
    expect(client.getValue('banner', false)).toBe(true);
    expect(serverOutput).not.toMatch(/"level":"(?:error|fatal)"/);
  });
});
