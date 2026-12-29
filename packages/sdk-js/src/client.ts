import { type Context, evaluate } from '@flaglab/rules';
import { Backoff } from '#src/backoff.js';
import { type ApplyResult, Configuration } from '#src/configuration.js';
import { type Cancel, defaultEnvironment, type Environment } from '#src/environment.js';
import { EventStreamParser } from '#src/event-stream-parser.js';
import { NO_CONFIGURATION, type Reason, TYPE_MISMATCH } from '#src/reasons.js';

const CONFIG_PATH = '/api/v1/sdk/config';
const STREAM_PATH = '/api/v1/sdk/stream';
const REQUEST_TIMEOUT_MS = 10_000;
// Three of the heartbeats the server sends every 15 s.
const IDLE_TIMEOUT_MS = 45_000;
const STABLE_CONNECTION_MS = 60_000;
// A longer wait would leave the configuration unchanged for longer than an outage is likely to last.
const MAX_RETRY_AFTER_MS = 300_000;
const TIMED_OUT = new Error('The request took longer than 10 s');
const IDLE = new Error('The stream sent nothing for 45 s');

export type FlagValue = boolean | string;

export type ClientOptions = {
  /** A client or server key of one environment. */
  readonly key: string;
  /** The address of the Flaglab server, such as `https://flags.example.com`. */
  readonly baseUrl: string;
  /** Who flags are evaluated for, until `setContext()` replaces it. It never leaves the client. */
  readonly context?: Context;
};

export type FlagDetails<T extends FlagValue> = {
  readonly value: T;
  readonly reason: Reason;
  /** The key of the served variant; absent when the default was returned. */
  readonly variant?: string;
  /** The rule that matched. */
  readonly ruleId?: string;
  /** The subject's bucket, from 0 to 9999, when a rollout decided the variant. */
  readonly bucket?: number;
};

export type Client = {
  /**
   * Resolves, and never rejects, once a configuration is applied, the first configuration
   * request fails, is refused or takes longer than 10 s, or the client is closed.
   */
  ready(): Promise<void>;
  /** Returns the flag's value, or the default if the flag serves none of the default's type. */
  getValue(flagKey: string, defaultValue: boolean, context?: Context): boolean;
  getValue(flagKey: string, defaultValue: string, context?: Context): string;
  /** Like `getValue()`, with the reason for the value. */
  getDetails(flagKey: string, defaultValue: boolean, context?: Context): FlagDetails<boolean>;
  getDetails(flagKey: string, defaultValue: string, context?: Context): FlagDetails<string>;
  /** Replaces the context reads use when they are given none. */
  setContext(context: Context): void;
  /** Calls the listener after every new configuration and context; returns its unsubscribe. */
  onChange(listener: () => void): () => void;
  /** Stops updates and aborts requests in flight. Reads keep answering from the last configuration. */
  close(): void;
};

type Outcome = 'done' | 'retry';

function sameType<T extends FlagValue>(value: FlagValue, defaultValue: T): value is T {
  return typeof value === typeof defaultValue;
}

function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') {
    end -= 1;
  }
  return url.slice(0, end);
}

function isRefusal(status: number): boolean {
  return status === 401 || status === 403;
}

/** The server sends whole seconds; anything else counts as no delay. */
function retryAfterMs(header: string | null): number {
  const seconds = header === null || header.trim() === '' ? Number.NaN : Number(header);
  // Also because setTimeout fires at once for a delay above about 24.8 days.
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, MAX_RETRY_AFTER_MS) : 0;
}

export class FlaglabClient implements Client {
  private readonly configuration = new Configuration();
  private readonly listeners = new Set<() => void>();
  private readonly requests = new Set<AbortController>();
  private readonly configBackoff: Backoff;
  private readonly streamBackoff: Backoff;
  private readonly headers: Readonly<Record<string, string>>;
  private readonly readyPromise: Promise<void>;
  private context: Context;
  private running = true;
  private etag: string | undefined;
  private configInFlight = false;
  private configAgain = false;
  private configFailing = false;
  private cancelConfigRetry: Cancel | undefined;
  private streamState: 'idle' | 'connecting' | 'open' = 'idle';
  private streamFailing = false;
  private cancelReconnect: Cancel | undefined;
  private retryAllowedAt = 0;
  private removeBrowserListeners: Cancel | undefined;

  constructor(
    private readonly options: ClientOptions,
    private readonly environment: Environment,
  ) {
    this.context = options.context ?? {};
    this.headers = { Authorization: `Bearer ${options.key}` };
    this.configBackoff = new Backoff(environment.random);
    this.streamBackoff = new Backoff(environment.random);
    // The first request never rejects, and close() aborts it, so this also settles on close.
    this.readyPromise = this.loadConfig();
    this.connect();
    this.listenToBrowser();
  }

  ready(): Promise<void> {
    return this.readyPromise;
  }

  getValue<T extends FlagValue>(flagKey: string, defaultValue: T, context?: Context): T {
    return this.getDetails(flagKey, defaultValue, context).value;
  }

  getDetails<T extends FlagValue>(
    flagKey: string,
    defaultValue: T,
    context?: Context,
  ): FlagDetails<T> {
    const config = this.configuration.current;
    if (config === undefined) {
      return { value: defaultValue, reason: NO_CONFIGURATION };
    }
    const result = evaluate(config, flagKey, context ?? this.context);
    if (!('variant' in result)) {
      return { value: defaultValue, reason: result.reason };
    }
    const { key, value } = result.variant;
    if (!sameType(value, defaultValue)) {
      return { value: defaultValue, reason: TYPE_MISMATCH };
    }
    return {
      value,
      reason: result.reason,
      variant: key,
      ...('ruleId' in result && { ruleId: result.ruleId }),
      ...('bucket' in result && { bucket: result.bucket }),
    };
  }

  // Wider than Client's signature: a JavaScript caller may pass nothing, on logout for example.
  setContext(context: Context | undefined): void {
    this.context = context ?? {};
    this.notify();
  }

  onChange(listener: () => void): () => void {
    // A wrapper, so one function subscribed twice is also unsubscribed twice.
    const subscription = (): void => {
      listener();
    };
    this.listeners.add(subscription);
    return () => {
      this.listeners.delete(subscription);
    };
  }

  close(): void {
    this.stop();
  }

  private stop(): void {
    this.running = false;
    for (const request of this.requests) {
      request.abort();
    }
    this.cancelConfigRetry?.();
    this.cancelReconnect?.();
    this.removeBrowserListeners?.();
  }

  private refuse(status: number): void {
    if (!this.running) {
      return;
    }
    console.error(
      `Flaglab: the server refused the key (${String(status)}), so the client stopped ` +
        'updating; check that the key is not revoked and that a server key is not used in a browser.',
    );
    this.stop();
  }

  private notify(): void {
    // A copy, so a listener that subscribes during the round is called from the next one.
    for (const listener of Array.from(this.listeners)) {
      if (!this.listeners.has(listener)) {
        continue;
      }
      try {
        listener();
      } catch (error) {
        console.error('Flaglab: a change listener threw.', error);
      }
    }
  }

  /** Applies a configuration from a response or an event. */
  private receive(text: string): ApplyResult {
    let input: unknown;
    try {
      input = JSON.parse(text);
    } catch {
      console.error('Flaglab: ignored a configuration that is not valid.');
      return 'refused';
    }
    const result = this.configuration.apply(input);
    if (result === 'applied') {
      this.notify();
    }
    return result;
  }

  private url(path: string): string {
    return withoutTrailingSlashes(this.options.baseUrl) + path;
  }

  /** Starts a request with an abort controller that close() and stop() reach. */
  private track(): AbortController {
    const controller = new AbortController();
    this.requests.add(controller);
    return controller;
  }

  private requestConfig(): void {
    this.cancelConfigRetry?.();
    this.cancelConfigRetry = undefined;
    if (this.configInFlight) {
      this.configAgain = true;
      return;
    }
    void this.loadConfig();
  }

  private async loadConfig(): Promise<void> {
    this.configInFlight = true;
    const outcome = await this.fetchConfig();
    this.configInFlight = false;
    if (!this.running) {
      return;
    }
    if (outcome === 'retry') {
      this.cancelConfigRetry = this.environment.clock.schedule(() => {
        this.cancelConfigRetry = undefined;
        this.requestConfig();
      }, this.configBackoff.next());
    } else {
      this.configBackoff.reset();
    }
    if (this.configAgain) {
      this.configAgain = false;
      this.requestConfig();
    }
  }

  private async fetchConfig(): Promise<Outcome> {
    const controller = this.track();
    const cancelTimeout = this.environment.clock.schedule(() => {
      controller.abort(TIMED_OUT);
    }, REQUEST_TIMEOUT_MS);
    try {
      const response = await this.environment.transport(this.url(CONFIG_PATH), {
        headers:
          this.etag === undefined ? this.headers : { ...this.headers, 'If-None-Match': this.etag },
        signal: controller.signal,
      });
      if (!response.ok) {
        // Node's fetch keeps the connection until the body is read or cancelled.
        await response.body?.cancel();
      }
      if (response.status === 304) {
        this.configFailing = false;
        return 'done';
      }
      if (isRefusal(response.status)) {
        this.refuse(response.status);
        return 'done';
      }
      if (!response.ok) {
        this.configFailed(`failed with status ${String(response.status)}`);
        return 'retry';
      }
      const text = await response.text();
      // close() or the timeout may come after the body was read and before this line.
      controller.signal.throwIfAborted();
      this.configFailing = false;
      const etag = response.headers.get('ETag');
      // Also when an event brought this revision first, so the next request can answer 304.
      if (this.receive(text) !== 'refused' && etag !== null) {
        this.etag = etag;
      }
      return 'done';
    } catch {
      if (controller.signal.reason === TIMED_OUT) {
        this.configFailed('took longer than 10 s');
        return 'retry';
      }
      if (!controller.signal.aborted) {
        this.configFailed('failed');
        return 'retry';
      }
      return 'done';
    } finally {
      cancelTimeout();
      this.requests.delete(controller);
    }
  }

  /** Warns once per run of failures, which a retry every 30 s would otherwise repeat for hours. */
  private configFailed(what: string): void {
    if (this.running && !this.configFailing) {
      this.configFailing = true;
      console.warn(`Flaglab: the configuration request ${what}; retrying.`);
    }
  }

  private connect(): void {
    this.cancelReconnect?.();
    this.cancelReconnect = undefined;
    this.streamState = 'connecting';
    void this.openStream();
  }

  private async openStream(): Promise<void> {
    const { clock } = this.environment;
    const controller = this.track();
    let cancelTimer = clock.schedule(() => {
      controller.abort(TIMED_OUT);
    }, REQUEST_TIMEOUT_MS);
    let openedAt: number | undefined;
    let waitMs = 0;
    try {
      const response = await this.environment.transport(this.url(STREAM_PATH), {
        headers: { ...this.headers, Accept: 'text/event-stream' },
        signal: controller.signal,
      });
      // close() or a refused configuration request may come just after the headers.
      controller.signal.throwIfAborted();
      if (!response.ok || response.body === null) {
        await response.body?.cancel();
        if (isRefusal(response.status)) {
          this.refuse(response.status);
          return;
        }
        if (response.status === 503) {
          waitMs = retryAfterMs(response.headers.get('Retry-After'));
        }
        this.streamFailed(`was refused with status ${String(response.status)}`);
      } else {
        openedAt = clock.now();
        this.streamState = 'open';
        // The stream sends no event when it opens; this fetch covers what changed before.
        this.requestConfig();
        const parser = new EventStreamParser((event) => {
          // A listener may close the client while a chunk still holds events.
          if (event.type === 'config' && this.running) {
            this.receive(event.data);
          }
        });
        const reader = response.body.getReader();
        for (;;) {
          cancelTimer();
          cancelTimer = clock.schedule(() => {
            controller.abort(IDLE);
          }, IDLE_TIMEOUT_MS);
          const chunk = await reader.read();
          if (chunk.done) {
            break;
          }
          parser.push(chunk.value);
          // Only a stream that stays up ends a run of failures, or one that a proxy cuts at once
          // would warn on every attempt.
          if (clock.now() - openedAt >= STABLE_CONNECTION_MS) {
            this.streamFailing = false;
          }
        }
        this.streamFailed('ended');
      }
    } catch {
      if (controller.signal.reason === TIMED_OUT) {
        this.streamFailed('sent no response within 10 s');
      } else if (controller.signal.reason === IDLE) {
        this.streamFailed('sent nothing for 45 s');
      } else if (controller.signal.aborted) {
        return;
      } else {
        this.streamFailed('failed');
      }
    } finally {
      cancelTimer();
      this.requests.delete(controller);
      this.streamState = 'idle';
    }
    this.scheduleReconnect(openedAt, waitMs);
  }

  private scheduleReconnect(openedAt: number | undefined, waitMs: number): void {
    // close() or a refused key can land while the end of the stream is still being handled.
    if (!this.running) {
      return;
    }
    const { clock } = this.environment;
    if (openedAt === undefined) {
      // Updates cannot arrive until the stream is back, so the configuration is fetched now.
      this.requestConfig();
    } else if (clock.now() - openedAt >= STABLE_CONNECTION_MS) {
      this.streamBackoff.reset();
    }
    this.retryAllowedAt = waitMs > 0 ? clock.now() + waitMs : 0;
    this.cancelReconnect = clock.schedule(() => {
      this.cancelReconnect = undefined;
      this.connect();
    }, waitMs + this.streamBackoff.next());
  }

  /** Warns once until the stream opens again. */
  private streamFailed(what: string): void {
    if (this.running && !this.streamFailing) {
      this.streamFailing = true;
      console.warn(`Flaglab: the update stream ${what}; reconnecting.`);
    }
  }

  private listenToBrowser(): void {
    const { document, window } = this.environment;
    if (document === undefined) {
      return;
    }
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') {
        this.reconnectNow();
      }
    };
    const onOnline = (): void => {
      this.reconnectNow();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window?.addEventListener('online', onOnline);
    this.removeBrowserListeners = () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window?.removeEventListener('online', onOnline);
    };
  }

  /** A tab that comes back or a network that returns need not wait out the backoff. */
  private reconnectNow(): void {
    if (this.streamState === 'idle' && this.environment.clock.now() >= this.retryAllowedAt) {
      this.connect();
    }
  }
}

/** Creates a client, loads the configuration of the key's environment and keeps it up to date. */
export function createClient(options: ClientOptions): Client {
  return new FlaglabClient(options, defaultEnvironment());
}
