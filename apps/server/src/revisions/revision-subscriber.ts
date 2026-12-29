import { Inject, Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';
import { REVOKED_KEYS_CHANNEL, revisionChannel } from '#src/revisions/revision-channel.js';

/** A Redis connection in subscriber mode: it can run no other command, so it is not `REDIS`. */
export const REDIS_SUBSCRIBER = Symbol('REDIS_SUBSCRIBER');

const SUBSCRIBE_TIMEOUT_MS = 5000;

type Listener = { readonly hear: (message: string) => void };
type Subscription = { readonly listeners: Set<Listener>; readonly ready: Promise<unknown> };

/**
 * Hears what other instances announce, raised revisions and revoked keys, and shares one
 * subscription per channel between everyone on this instance who listens to it.
 */
@Injectable()
export class RevisionSubscriber implements OnModuleInit, OnApplicationShutdown {
  private readonly subscriptions = new Map<string, Subscription>();

  constructor(
    @Inject(REDIS_SUBSCRIBER) private readonly redis: Redis,
    private readonly logger: PinoLogger,
  ) {
    logger.setContext(RevisionSubscriber.name);
    redis.on('error', (error) => {
      logger.debug({ err: error }, 'Redis subscriber connection attempt failed');
    });
    redis.on('message', (channel: string, message: string) => {
      this.deliver(channel, message);
    });
  }

  onModuleInit(): void {
    // ioredis keeps reconnecting after the first attempt fails, so startup does not wait for it.
    this.redis.connect().catch(() => undefined);
  }

  onApplicationShutdown(): void {
    // A subscriber has nothing to flush, so it closes without QUIT and never waits for Redis.
    this.redis.disconnect();
  }

  /**
   * Calls `hear` with every revision announced for the environment once the returned promise
   * resolves, which is when Redis has confirmed the subscription. Rejects when Redis cannot
   * confirm it within `timeoutMs`. Resolves to the function that stops listening.
   */
  async subscribe(
    environmentId: string,
    hear: (revision: number) => void,
    timeoutMs = SUBSCRIBE_TIMEOUT_MS,
  ): Promise<() => void> {
    const channel = revisionChannel(environmentId);
    return this.listen(
      channel,
      (message) => {
        // Checked as text, because Number('') is 0.
        if (/^\d{1,15}$/.test(message)) {
          hear(Number(message));
        } else {
          this.logger.warn({ channel }, 'Ignored an announcement that is not a revision');
        }
      },
      timeoutMs,
    );
  }

  /** Like `subscribe`, for the IDs of revoked API keys, of every environment. */
  async onKeyRevoked(
    hear: (keyId: string) => void,
    timeoutMs = SUBSCRIBE_TIMEOUT_MS,
  ): Promise<() => void> {
    return this.listen(REVOKED_KEYS_CHANNEL, hear, timeoutMs);
  }

  private async listen(
    channel: string,
    hear: (message: string) => void,
    timeoutMs: number,
  ): Promise<() => void> {
    let subscription = this.subscriptions.get(channel);
    if (subscription === undefined) {
      subscription = { listeners: new Set(), ready: this.redis.subscribe(channel) };
      this.subscriptions.set(channel, subscription);
    }
    const listener: Listener = { hear };
    subscription.listeners.add(listener);
    const joined = subscription;
    let timer: NodeJS.Timeout | undefined;
    // ioredis resends a SUBSCRIBE that was in flight when the connection dropped, and a hung
    // server never answers it, so the caller would otherwise wait without limit.
    const expired = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Redis did not confirm the subscription in time'));
      }, timeoutMs);
    });
    try {
      await Promise.race([joined.ready, expired]);
    } catch (error) {
      this.leave(channel, joined, listener);
      throw error;
    } finally {
      clearTimeout(timer);
    }
    return () => {
      this.leave(channel, joined, listener);
    };
  }

  /**
   * Calls `listener` each time the connection becomes ready; after a reconnect ioredis has then
   * resent the subscriptions. Announcements made while it was down are lost. Returns the function
   * that stops it.
   */
  onReady(listener: () => void): () => void {
    this.redis.on('ready', listener);
    return () => {
      this.redis.off('ready', listener);
    };
  }

  private leave(channel: string, subscription: Subscription, listener: Listener): void {
    if (!subscription.listeners.delete(listener) || subscription.listeners.size > 0) {
      return;
    }
    if (this.subscriptions.get(channel) === subscription) {
      this.subscriptions.delete(channel);
    }
    // Commands on one connection run in order, so a SUBSCRIBE sent after this one still wins.
    this.redis.unsubscribe(channel).catch((error: unknown) => {
      this.logger.debug({ err: error, channel }, 'Unsubscribing failed');
    });
  }

  private deliver(channel: string, message: string): void {
    for (const { hear } of this.subscriptions.get(channel)?.listeners ?? []) {
      hear(message);
    }
  }
}
