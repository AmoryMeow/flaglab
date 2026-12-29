import type { EventEmitter } from 'node:events';
import type { MessageEvent } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Subscription } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { REDIS_SUBSCRIBER } from '#src/revisions/revision-subscriber.js';
import {
  ConfigStreams,
  HEARTBEAT_MS,
  READ_TIMEOUT_MS,
  RECHECK_MS,
} from '#src/sdk/config-streams.js';
import { type SdkConfig, SdkConfigService } from '#src/sdk/sdk-config.service.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { createTestApp } from '#src/testing/create-test-app.js';
import { stubTestEnv } from '#src/testing/test-env.js';

const E1 = '00000000-0000-4000-8000-00000000000a';

type FakeSubscriber = EventEmitter & {
  subscribe: (channel: string) => Promise<number>;
  unsubscribe: (channel: string) => Promise<number>;
};

let app: NestExpressApplication | undefined;
let logs: ReturnType<typeof captureLogs>;
let redis: FakeSubscriber;
let streams: ConfigStreams;
let revision: MockInstance<SdkConfigService['revision']>;
let config: MockInstance<SdkConfigService['config']>;
const subscriptions: Subscription[] = [];

const configAt = (at: number): SdkConfig => ({ formatVersion: 1, revision: at, flags: {} });

beforeEach(async () => {
  stubTestEnv();
  vi.stubEnv('SDK_STREAM_LIMIT', '2');
  logs = captureLogs();
  app = await createTestApp();
  // The recheck interval starts with the application.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  await app.init();
  redis = app.get<FakeSubscriber>(REDIS_SUBSCRIBER);
  streams = app.get(ConfigStreams);
  const configs = app.get(SdkConfigService);
  revision = vi.spyOn(configs, 'revision').mockResolvedValue(3);
  config = vi.spyOn(configs, 'config').mockResolvedValue(configAt(3));
});

afterEach(async () => {
  subscriptions.splice(0).forEach((subscription) => {
    subscription.unsubscribe();
  });
  await app?.close();
  app = undefined;
  logs.restore();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// Opens a stream and collects its events; aborting the controller ends it, as Nest does.
async function listen(): Promise<{
  events: MessageEvent[];
  abort: AbortController;
  done: () => boolean;
}> {
  const abort = new AbortController();
  const events: MessageEvent[] = [];
  let completed = false;
  const observable = await streams.open(E1, abort.signal);
  subscriptions.push(
    observable.subscribe({
      next: (event) => events.push(event),
      complete: () => {
        completed = true;
      },
    }),
  );
  return { events, abort, done: () => completed };
}

const announce = (at: number | string): void => {
  redis.emit('message', `revisions:${E1}`, String(at));
};

const configEvents = (events: MessageEvent[]): MessageEvent[] =>
  events.filter(({ type }) => type === 'config');

describe('ConfigStreams', () => {
  it('sends a comment first, then a config event for each newer revision', async () => {
    const { events } = await listen();
    expect(events).toEqual([{ comment: 'connected' }]);
    config.mockResolvedValueOnce(configAt(4));
    announce(4);
    await vi.waitFor(() => {
      expect(configEvents(events)).toEqual([{ type: 'config', id: '4', data: configAt(4) }]);
    });
  });

  it('reads nothing for a revision that is not newer than the one the SDK fetched', async () => {
    await listen();
    announce(3);
    announce(2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(config).not.toHaveBeenCalled();
  });

  it('reads once more after announcements that arrive during a read, and ends with the newest', async () => {
    const { events } = await listen();
    const first = Promise.withResolvers<SdkConfig>();
    config.mockReturnValueOnce(first.promise).mockResolvedValueOnce(configAt(7));
    announce(4);
    announce(5);
    announce(6);
    announce(7);
    first.resolve(configAt(4));
    await vi.waitFor(() => {
      expect(configEvents(events).map(({ id }) => id)).toEqual(['4', '7']);
    });
    expect(config).toHaveBeenCalledTimes(2);
  });

  it('keeps the stream open when a read fails, and reads again on the next announcement', async () => {
    const { events, done } = await listen();
    config.mockRejectedValueOnce(new Error('connection lost')).mockResolvedValueOnce(configAt(5));
    announce(4);
    await vi.waitFor(() => {
      expect(logs.lines()).toContainEqual(
        expect.objectContaining({ msg: 'Reading the configuration failed' }),
      );
    });
    expect(done()).toBe(false);
    announce(5);
    await vi.waitFor(() => {
      expect(configEvents(events).map(({ id }) => id)).toEqual(['5']);
    });
  });

  it('sends a configuration whose announcement was lost once the connection is ready again', async () => {
    const { events } = await listen();
    revision.mockResolvedValue(6);
    config.mockResolvedValueOnce(configAt(6));
    redis.emit('ready');
    await vi.waitFor(() => {
      expect(configEvents(events).map(({ id }) => id)).toEqual(['6']);
    });
  });

  it('sends a comment every 15 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { events } = await listen();
    vi.advanceTimersByTime(HEARTBEAT_MS * 2);
    expect(events).toEqual([{ comment: 'connected' }, { comment: '' }, { comment: '' }]);
  });

  it('refuses a stream above the limit until another one ends', async () => {
    const first = await listen();
    await listen();
    await expect(listen()).rejects.toMatchObject({ status: 503, code: 'STREAM_UNAVAILABLE' });
    first.abort.abort();
    await expect(listen()).resolves.toBeDefined();
  });

  it('shares one subscription and releases it after the last stream ends', async () => {
    const subscribe = vi.spyOn(redis, 'subscribe');
    const unsubscribe = vi.spyOn(redis, 'unsubscribe');
    const first = await listen();
    const second = await listen();
    expect(subscribe).toHaveBeenCalledTimes(1);
    first.abort.abort();
    expect(unsubscribe).not.toHaveBeenCalled();
    second.abort.abort();
    second.abort.abort();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    await expect(listen()).resolves.toBeDefined();
    expect(subscribe).toHaveBeenCalledTimes(2);
  });

  it('releases a stream whose client left before it opened', async () => {
    const unsubscribe = vi.spyOn(redis, 'unsubscribe');
    const abort = new AbortController();
    abort.abort();
    await streams.open(E1, abort.signal);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('answers 503 when the subscription cannot be made, and logs why', async () => {
    vi.spyOn(redis, 'subscribe').mockRejectedValueOnce(new Error("Stream isn't writeable"));
    await expect(listen()).rejects.toMatchObject({ status: 503, code: 'STREAM_UNAVAILABLE' });
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({ msg: 'Opening a stream failed' }),
    );
    await expect(listen()).resolves.toBeDefined();
  });

  it('answers 503 and unsubscribes when the revision cannot be read', async () => {
    const unsubscribe = vi.spyOn(redis, 'unsubscribe');
    revision.mockRejectedValueOnce(new Error('connection lost'));
    await expect(listen()).rejects.toMatchObject({ status: 503 });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('rechecks every 30 seconds, also after a recheck that failed', async () => {
    const { events } = await listen();
    revision.mockRejectedValueOnce(new Error('connection lost')).mockResolvedValue(6);
    config.mockResolvedValueOnce(configAt(6));
    await vi.advanceTimersByTimeAsync(RECHECK_MS);
    await vi.waitFor(() => {
      expect(logs.lines()).toContainEqual(expect.objectContaining({ msg: 'Rechecking failed' }));
    });
    await vi.advanceTimersByTimeAsync(RECHECK_MS);
    await vi.waitFor(() => {
      expect(configEvents(events).map(({ id }) => id)).toEqual(['6']);
    });
  });

  it('gives up on a read that never settles, and reads again on the next announcement', async () => {
    const { events } = await listen();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    config
      .mockReturnValueOnce(new Promise<SdkConfig>(() => undefined))
      .mockResolvedValueOnce(configAt(5));
    announce(4);
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
    vi.useRealTimers();
    await vi.waitFor(() => {
      expect(logs.lines()).toContainEqual(
        expect.objectContaining({ msg: 'Reading the configuration failed' }),
      );
    });
    announce(5);
    await vi.waitFor(() => {
      expect(configEvents(events).map(({ id }) => id)).toEqual(['5']);
    });
  });

  it('ends a stream that opens while the application closes', async () => {
    streams.beforeApplicationShutdown();
    const { done } = await listen();
    expect(done()).toBe(true);
  });

  it('ends every stream when the application closes', async () => {
    const { done } = await listen();
    await app?.close();
    app = undefined;
    expect(done()).toBe(true);
  });
});
