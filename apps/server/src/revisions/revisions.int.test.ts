import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Redis } from 'ioredis';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '#src/app.js';
import { REDIS_SUBSCRIBER, RevisionSubscriber } from '#src/revisions/revision-subscriber.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { stubIntegrationEnv, testServices } from '#src/testing/integration/services.js';

let publisher: NestExpressApplication | undefined;
let listener: NestExpressApplication | undefined;
let base: string;
let logs: ReturnType<typeof captureLogs>;

// Real services answer slower on a cold CI runner than Vitest's default of one second.
const SERVICE_WAIT = { timeout: 10_000, interval: 100 };

async function send(method: 'POST', path: string, body?: unknown): Promise<void> {
  const response = await fetch(`${base}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (response.status >= 300) {
    throw new Error(`${method} ${path} answered ${String(response.status)}`);
  }
}

async function environment(
  project: string,
  key: string,
): Promise<{ id: string; revision: number }> {
  const client = new Client({ connectionString: testServices().databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ id: string; revision: number }>(
      `SELECT e.id, e.revision FROM environments e JOIN projects p ON p.id = e.project_id
       WHERE p.key = $1 AND e.key = $2`,
      [project, key],
    );
    const [row] = rows;
    if (row === undefined) {
      throw new Error(`The environment ${project}/${key} is missing`);
    }
    return row;
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  stubIntegrationEnv();
  logs = captureLogs();
  publisher = await createApp();
  listener = await createApp();
  await publisher.listen(0, '127.0.0.1');
  await listener.init();
  base = `${await publisher.getUrl()}/api/v1`;
  await send('POST', '/projects', { key: 'announced', name: 'Announced' });
  // The subscriber connects in the background and refuses subscriptions until it is ready.
  const subscriber = listener.get<Redis>(REDIS_SUBSCRIBER);
  await vi.waitUntil(() => subscriber.status === 'ready', SERVICE_WAIT);
});

afterAll(async () => {
  await publisher?.close();
  await listener?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

describe('announcing raised revisions between instances', () => {
  it('lets another instance hear a publish and an archive', async () => {
    if (listener === undefined) {
      throw new Error('The listening instance did not start');
    }
    const production = await environment('announced', 'production');
    const heard: number[] = [];
    const stop = await listener.get(RevisionSubscriber).subscribe(production.id, (revision) => {
      heard.push(revision);
    });
    try {
      await send('POST', '/projects/announced/flags', {
        type: 'boolean',
        key: 'banner',
        name: 'Banner',
      });
      await vi.waitFor(() => {
        expect(heard).toEqual([production.revision + 1]);
      }, SERVICE_WAIT);

      await send('POST', '/projects/announced/flags/banner/archive');
      await vi.waitFor(() => {
        expect(heard).toEqual([production.revision + 1, production.revision + 2]);
      }, SERVICE_WAIT);
      expect((await environment('announced', 'production')).revision).toBe(production.revision + 2);
    } finally {
      stop();
    }
  });

  it('announces nothing for a request that changes nothing', async () => {
    if (listener === undefined) {
      throw new Error('The listening instance did not start');
    }
    await send('POST', '/projects/announced/flags', {
      type: 'boolean',
      key: 'quiet',
      name: 'Quiet',
    });
    const production = await environment('announced', 'production');
    const heard: number[] = [];
    const stop = await listener.get(RevisionSubscriber).subscribe(production.id, (revision) => {
      heard.push(revision);
    });
    try {
      // Disabling a flag that is already off raises no revision.
      await send('POST', '/projects/announced/flags/quiet/environments/production/disable');
      await send('POST', '/projects/announced/flags/quiet/environments/production/enable');
      await vi.waitFor(() => {
        expect(heard).toEqual([production.revision + 1]);
      }, SERVICE_WAIT);
    } finally {
      stop();
    }
  });
});
