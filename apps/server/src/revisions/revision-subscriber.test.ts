import type { EventEmitter } from 'node:events';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '#src/app.js';
import { REDIS_SUBSCRIBER, RevisionSubscriber } from '#src/revisions/revision-subscriber.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { createTestApp } from '#src/testing/create-test-app.js';
import { stubTestEnv } from '#src/testing/test-env.js';

const E1 = '00000000-0000-4000-8000-00000000000a';
const E2 = '00000000-0000-4000-8000-00000000000b';

let app: NestExpressApplication | undefined;
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  stubTestEnv();
  logs = captureLogs();
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  logs.restore();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

type FakeSubscriber = EventEmitter & {
  subscribe: (channel: string) => Promise<number>;
  unsubscribe: (channel: string) => Promise<number>;
};

async function withFakeRedis() {
  app = await createTestApp();
  await app.init();
  const redis = app.get<FakeSubscriber>(REDIS_SUBSCRIBER);
  return {
    subscriber: app.get(RevisionSubscriber),
    redis,
    subscribe: vi.spyOn(redis, 'subscribe'),
    unsubscribe: vi.spyOn(redis, 'unsubscribe'),
  };
}

describe('RevisionSubscriber', () => {
  it('shares one subscription per environment and releases it after the last listener', async () => {
    const { subscriber, redis, subscribe, unsubscribe } = await withFakeRedis();
    const first = vi.fn<(revision: number) => void>();
    const second = vi.fn<(revision: number) => void>();
    const other = vi.fn<(revision: number) => void>();
    const stopFirst = await subscriber.subscribe(E1, first);
    const stopSecond = await subscriber.subscribe(E1, second);
    const stopOther = await subscriber.subscribe(E2, other);
    expect(subscribe.mock.calls).toEqual([[`revisions:${E1}`], [`revisions:${E2}`]]);

    redis.emit('message', `revisions:${E1}`, '5');
    expect(first).toHaveBeenCalledWith(5);
    expect(second).toHaveBeenCalledWith(5);
    expect(other).not.toHaveBeenCalled();

    stopFirst();
    expect(unsubscribe).not.toHaveBeenCalled();
    stopFirst();
    stopSecond();
    stopOther();
    expect(unsubscribe.mock.calls).toEqual([[`revisions:${E1}`], [`revisions:${E2}`]]);

    redis.emit('message', `revisions:${E1}`, '6');
    expect(first).toHaveBeenCalledTimes(1);
  });

  it('keeps two listeners apart even when they are the same function', async () => {
    const { subscriber, redis } = await withFakeRedis();
    const hear = vi.fn<(revision: number) => void>();
    const stop = await subscriber.subscribe(E1, hear);
    await subscriber.subscribe(E1, hear);
    stop();
    redis.emit('message', `revisions:${E1}`, '2');
    expect(hear).toHaveBeenCalledTimes(1);
  });

  it('resolves only once Redis has confirmed the subscription', async () => {
    const { subscriber, subscribe } = await withFakeRedis();
    const confirmation = Promise.withResolvers<number>();
    subscribe.mockReturnValueOnce(confirmation.promise);
    let resolved = false;
    const subscribing = subscriber.subscribe(E1, vi.fn<(revision: number) => void>()).then(() => {
      resolved = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(resolved).toBe(false);
    confirmation.resolve(1);
    await subscribing;
    expect(resolved).toBe(true);
  });

  it('rejects when Redis does not confirm the subscription in time, and releases it', async () => {
    const { subscriber, subscribe, unsubscribe } = await withFakeRedis();
    subscribe.mockReturnValueOnce(new Promise<number>(() => undefined));
    await expect(subscriber.subscribe(E1, vi.fn<(revision: number) => void>(), 20)).rejects.toThrow(
      'Redis did not confirm the subscription in time',
    );
    expect(unsubscribe).toHaveBeenCalledWith(`revisions:${E1}`);
  });

  it('tells listeners each time the connection is ready, until they stop', async () => {
    const { subscriber, redis } = await withFakeRedis();
    const ready = vi.fn<() => void>();
    const stop = subscriber.onReady(ready);
    redis.emit('ready');
    stop();
    redis.emit('ready');
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('rejects when Redis refuses the subscription, and tries again on the next one', async () => {
    const { subscriber, subscribe } = await withFakeRedis();
    subscribe.mockRejectedValueOnce(new Error("Stream isn't writeable"));
    await expect(subscriber.subscribe(E1, vi.fn<(revision: number) => void>())).rejects.toThrow(
      "Stream isn't writeable",
    );
    await expect(subscriber.subscribe(E1, vi.fn<(revision: number) => void>())).resolves.toBeTypeOf(
      'function',
    );
    expect(subscribe).toHaveBeenCalledTimes(2);
  });

  it.each([['not-a-number'], ['-1'], ['1.5'], ['']])(
    'ignores the announcement %j',
    async (message) => {
      const { subscriber, redis } = await withFakeRedis();
      const hear = vi.fn<(revision: number) => void>();
      await subscriber.subscribe(E1, hear);
      redis.emit('message', `revisions:${E1}`, message);
      expect(hear).not.toHaveBeenCalled();
      expect(logs.lines()).toContainEqual(
        expect.objectContaining({ msg: 'Ignored an announcement that is not a revision' }),
      );
    },
  );
});

// The test environment points REDIS_URL at a closed port, so Redis is down in these tests.
describe('the Redis subscriber connection', () => {
  it('opens no connection when the application is created', async () => {
    app = await createApp();
    expect(app.get<Redis>(REDIS_SUBSCRIBER).status).toBe('wait');
  });

  it('refuses a subscription at once while Redis is down', async () => {
    app = await createApp();
    await app.init();
    await expect(
      app.get(RevisionSubscriber).subscribe(E1, vi.fn<(revision: number) => void>()),
    ).rejects.toThrow("Stream isn't writeable");
  });

  it('is closed in under a second while Redis is down', async () => {
    app = await createApp();
    const redis = app.get<Redis>(REDIS_SUBSCRIBER);
    await app.init();
    await vi.waitFor(() => {
      expect(redis.status).toBe('reconnecting');
    });
    const started = performance.now();
    await app.close();
    app = undefined;
    expect(performance.now() - started).toBeLessThan(1000);
    expect(redis.status).toBe('end');
  });
});
