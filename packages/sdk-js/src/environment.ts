/** Cancels what `Clock.schedule()` scheduled; calling it again does nothing. */
export type Cancel = () => void;

export type Clock = {
  now(): number;
  schedule(callback: () => void, delayMs: number): Cancel;
};

/** Sends a GET request; `fetch` fits it, and an SDK for another runtime can bring its own. */
export type Transport = (
  url: string,
  init: { readonly headers: Readonly<Record<string, string>>; readonly signal: AbortSignal },
) => Promise<Response>;

type Listeners = {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
};

/** What the client takes from its surroundings, so tests can replace each part. */
export type Environment = {
  readonly transport: Transport;
  readonly clock: Clock;
  /** A number from 0 up to 1, for the jitter of reconnection delays. */
  readonly random: () => number;
  /** Absent outside browsers. */
  readonly document?: Listeners & { readonly visibilityState: string };
  readonly window?: Listeners;
};

export function defaultEnvironment(): Environment {
  return {
    // Looked up on every request, so a fetch replaced after the client was created is used.
    transport: (url, init) => fetch(url, init),
    clock: {
      now: () => Date.now(),
      schedule: (callback, delayMs) => {
        const timer = setTimeout(callback, delayMs);
        return () => {
          clearTimeout(timer);
        };
      },
    },
    random: Math.random,
    ...(typeof document !== 'undefined' && { document }),
    ...(typeof window !== 'undefined' && { window }),
  };
}
