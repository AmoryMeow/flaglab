import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type MessageEvent,
  type OnModuleInit,
} from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { merge, Observable, ReplaySubject, Subject } from 'rxjs';
import { CONFIG } from '#src/config/config.module.js';
import type { Env } from '#src/config/env.js';
import { ApiKeysService } from '#src/api-keys/api-keys.service.js';
import { ProblemException } from '#src/errors/problem.js';
import { RevisionSubscriber } from '#src/revisions/revision-subscriber.js';
import type { SdkClient } from '#src/sdk/sdk-client.js';
import { type SdkConfig, SdkConfigService } from '#src/sdk/sdk-config.service.js';

export const HEARTBEAT_MS = 15_000;
export const RECHECK_MS = 30_000;
// A read that never settles would otherwise stop the environment's updates for good.
export const READ_TIMEOUT_MS = 10_000;

async function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`The database did not answer within ${String(ms)} ms`));
    }, ms);
  });
  try {
    return await Promise.race([promise, expired]);
  } finally {
    clearTimeout(timer);
  }
}

/** The streams of one environment on this instance, which share one subscription. */
type Channel = {
  readonly environmentId: string;
  readonly configs: Subject<SdkConfig>;
  ready: Promise<void>;
  stop: () => void;
  streams: number;
  // The revision last sent, or the one read once the subscription was active: the SDK fetches
  // that configuration itself once the stream's headers arrive.
  sent: number;
  reading: boolean;
  readAgain: boolean;
};

export class StreamUnavailableException extends ProblemException {
  constructor(detail: string) {
    super(503, 'STREAM_UNAVAILABLE', detail);
  }
}

@Injectable()
export class ConfigStreams implements OnModuleInit, BeforeApplicationShutdown {
  private readonly channels = new Map<string, Channel>();
  // Closes each open stream, by the ID of its key.
  private readonly streamsByKey = new Map<string, Set<() => void>>();
  // Replayed, so a stream that opens while the application closes ends at once.
  private readonly closing = new ReplaySubject<void>(1);
  private streamCount = 0;
  private recheckTimer: NodeJS.Timeout | undefined;
  private stopRecheckOnReady: (() => void) | undefined;

  constructor(
    private readonly subscriber: RevisionSubscriber,
    private readonly configs: SdkConfigService,
    private readonly keys: ApiKeysService,
    @Inject(CONFIG) private readonly config: Env,
    private readonly logger: PinoLogger,
  ) {
    logger.setContext(ConfigStreams.name);
  }

  onModuleInit(): void {
    // Pub/sub keeps nothing, so a revision announced while Redis was unreachable is found here.
    this.recheckTimer = setInterval(() => {
      this.recheckAll();
    }, RECHECK_MS).unref();
    this.stopRecheckOnReady = this.subscriber.onReady(() => {
      this.recheckAll();
    });
  }

  // The HTTP server waits for open connections before it closes, so the streams end first.
  beforeApplicationShutdown(): void {
    clearInterval(this.recheckTimer);
    this.stopRecheckOnReady?.();
    this.closing.next();
  }

  /**
   * Resolves once announcements for the environment and revocations of the key are heard, to the
   * events of one stream: a comment that sends the headers, then a `config` event for every newer
   * configuration. The stream ends when its key is revoked. Its resources are released when
   * `signal` aborts, which Nest does however it ends.
   */
  async open(client: SdkClient, signal: AbortSignal): Promise<Observable<MessageEvent>> {
    const { environmentId, keyId } = client;
    if (this.streamCount >= this.config.SDK_STREAM_LIMIT) {
      throw new StreamUnavailableException('This server holds as many streams as it accepts.');
    }
    this.streamCount += 1;
    const revoked = new ReplaySubject<void>(1);
    const close = (): void => {
      revoked.next();
    };
    let channel: Channel | undefined;
    let stopRevocations: (() => void) | undefined;
    let released = false;
    const release = (): void => {
      if (!released) {
        released = true;
        this.streamCount -= 1;
        stopRevocations?.();
        this.forgetKey(keyId, close);
        if (channel !== undefined) {
          this.leave(channel);
        }
      }
    };

    let active: boolean;
    try {
      channel = await this.join(environmentId);
      stopRevocations = await this.subscriber.onKeyRevoked((id) => {
        if (id === keyId) {
          close();
        }
      });
      this.rememberKey(keyId, close);
      // A key revoked after the guard checked it, but before the stream heard revocations.
      active = !(await within(this.keys.inactiveAmong([keyId]), READ_TIMEOUT_MS)).has(keyId);
    } catch (error) {
      release();
      this.logger.warn({ err: error, environmentId }, 'Opening a stream failed');
      throw new StreamUnavailableException('Updates cannot be delivered at the moment.');
    }
    if (!active) {
      release();
      throw new ProblemException(401, 'INVALID_API_KEY');
    }

    if (signal.aborted) {
      release();
    } else {
      signal.addEventListener('abort', release, { once: true });
    }

    return new Observable<MessageEvent>((stream) => {
      // Nest sends no headers before open() has resolved, and the SDK fetches the configuration
      // once they arrive, so nothing announced after that is missed. The comment sends them now.
      stream.next({ comment: 'connected' });
      const configs = channel.configs.subscribe((config) => {
        stream.next({ type: 'config', id: String(config.revision), data: config });
      });
      const heartbeat = setInterval(() => {
        stream.next({ comment: '' });
      }, HEARTBEAT_MS);
      const closing = merge(this.closing, revoked).subscribe(() => {
        stream.complete();
      });
      return () => {
        configs.unsubscribe();
        clearInterval(heartbeat);
        closing.unsubscribe();
      };
    });
  }

  private async join(environmentId: string): Promise<Channel> {
    let channel = this.channels.get(environmentId);
    if (channel === undefined) {
      const created: Channel = {
        environmentId,
        configs: new Subject(),
        ready: Promise.resolve(),
        stop: () => undefined,
        streams: 0,
        sent: 0,
        reading: false,
        readAgain: false,
      };
      created.ready = this.activate(created);
      this.channels.set(environmentId, created);
      channel = created;
    }
    channel.streams += 1;
    try {
      await channel.ready;
    } catch (error) {
      this.leave(channel);
      throw error;
    }
    return channel;
  }

  private async activate(channel: Channel): Promise<void> {
    channel.stop = await this.subscriber.subscribe(channel.environmentId, (revision) => {
      if (revision > channel.sent) {
        this.refresh(channel);
      }
    });
    const revision = await within(this.configs.revision(channel.environmentId), READ_TIMEOUT_MS);
    channel.sent = Math.max(channel.sent, revision);
  }

  private leave(channel: Channel): void {
    channel.streams -= 1;
    if (channel.streams > 0) {
      return;
    }
    if (this.channels.get(channel.environmentId) === channel) {
      this.channels.delete(channel.environmentId);
    }
    channel.stop();
    channel.configs.complete();
  }

  private rememberKey(keyId: string, close: () => void): void {
    const closers = this.streamsByKey.get(keyId) ?? new Set();
    closers.add(close);
    this.streamsByKey.set(keyId, closers);
  }

  private forgetKey(keyId: string, close: () => void): void {
    const closers = this.streamsByKey.get(keyId);
    closers?.delete(close);
    if (closers?.size === 0) {
      this.streamsByKey.delete(keyId);
    }
  }

  private recheckAll(): void {
    for (const channel of this.channels.values()) {
      void this.recheck(channel);
    }
    void this.recheckKeys();
  }

  private async recheckKeys(): Promise<void> {
    const ids = [...this.streamsByKey.keys()];
    if (ids.length === 0) {
      return;
    }
    try {
      for (const id of await within(this.keys.inactiveAmong(ids), READ_TIMEOUT_MS)) {
        for (const close of this.streamsByKey.get(id) ?? []) {
          close();
        }
      }
    } catch (error) {
      this.logger.warn({ err: error }, 'Rechecking keys failed');
    }
  }

  private async recheck(channel: Channel): Promise<void> {
    try {
      const revision = await within(this.configs.revision(channel.environmentId), READ_TIMEOUT_MS);
      if (revision > channel.sent) {
        this.refresh(channel);
      }
    } catch (error) {
      this.logger.warn({ err: error, environmentId: channel.environmentId }, 'Rechecking failed');
    }
  }

  // Announcements that arrive during a read lead to one more read after it, so a burst of
  // publishes costs at most two reads and ends with the newest configuration.
  private refresh(channel: Channel): void {
    channel.readAgain = true;
    if (!channel.reading) {
      channel.reading = true;
      void this.read(channel);
    }
  }

  private async read(channel: Channel): Promise<void> {
    while (channel.readAgain && this.channels.get(channel.environmentId) === channel) {
      channel.readAgain = false;
      try {
        const config = await within(this.configs.config(channel.environmentId), READ_TIMEOUT_MS);
        if (config.revision > channel.sent) {
          channel.sent = config.revision;
          channel.configs.next(config);
        }
      } catch (error) {
        // The streams stay open: the next announcement or recheck reads again.
        this.logger.warn(
          { err: error, environmentId: channel.environmentId },
          'Reading the configuration failed',
        );
      }
    }
    channel.reading = false;
  }
}
