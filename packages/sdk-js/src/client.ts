import { type Context, evaluate } from '@flaglab/rules';
import { Configuration } from '#src/configuration.js';
import { NO_CONFIGURATION, type Reason, TYPE_MISMATCH } from '#src/reasons.js';

const CONFIG_PATH = '/api/v1/sdk/config';
const REQUEST_TIMEOUT_MS = 10_000;
const TIMED_OUT = new Error('The request took longer than 10 s');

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
  /** Aborts requests in flight. Reads keep answering from the last configuration. */
  close(): void;
};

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

class FlaglabClient implements Client {
  private readonly configuration = new Configuration();
  private readonly listeners = new Set<() => void>();
  private readonly requests = new Set<AbortController>();
  private context: Context;
  private readonly readyPromise: Promise<void>;

  constructor(private readonly options: ClientOptions) {
    this.context = options.context ?? {};
    // load() never rejects, and close() aborts its request, so this also settles on close.
    this.readyPromise = this.load();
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
    for (const request of this.requests) {
      request.abort();
    }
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

  private async load(): Promise<void> {
    const controller = new AbortController();
    this.requests.add(controller);
    const timer = setTimeout(() => {
      controller.abort(TIMED_OUT);
    }, REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(withoutTrailingSlashes(this.options.baseUrl) + CONFIG_PATH, {
        headers: { Authorization: `Bearer ${this.options.key}` },
        signal: controller.signal,
      });
      if (!response.ok) {
        // Node's fetch keeps the connection until the body is read or cancelled.
        await response.body?.cancel();
      }
      if (response.status === 401 || response.status === 403) {
        console.error(
          `Flaglab: the server refused the key (${String(response.status)}); check that it is ` +
            'not revoked and that a server key is not used in a browser.',
        );
        return;
      }
      if (!response.ok) {
        console.warn(
          `Flaglab: the configuration request failed with status ${String(response.status)}.`,
        );
        return;
      }
      const body = await this.readJson(response);
      // close() or the timeout may come after the body was read and before this line.
      controller.signal.throwIfAborted();
      if (body.ok && this.configuration.apply(body.value)) {
        this.notify();
      }
    } catch {
      if (controller.signal.reason === TIMED_OUT) {
        console.warn('Flaglab: the configuration request took longer than 10 s.');
      } else if (!controller.signal.aborted) {
        console.warn('Flaglab: the configuration request failed.');
      }
    } finally {
      clearTimeout(timer);
      this.requests.delete(controller);
    }
  }

  /** Rejects only when reading the body fails, so a body that is not JSON is not a failed request. */
  private async readJson(
    response: Response,
  ): Promise<{ ok: true; value: unknown } | { ok: false }> {
    const text = await response.text();
    try {
      return { ok: true, value: JSON.parse(text) };
    } catch {
      console.error('Flaglab: ignored a configuration that is not valid.');
      return { ok: false };
    }
  }
}

/** Creates a client and starts loading the configuration of the key's environment. */
export function createClient(options: ClientOptions): Client {
  return new FlaglabClient(options);
}
