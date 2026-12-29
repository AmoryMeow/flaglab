import type { Cancel, Clock, Transport } from '#src/environment.js';

const encoder = new TextEncoder();

/** Lets promises, stream reads and the client's reactions to them run. */
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
}

type Timer = { readonly at: number; readonly order: number; readonly callback: () => void };

/** A clock that moves only when a test advances it. */
export class FakeClock implements Clock {
  private time = 0;
  private order = 0;
  private timers: Timer[] = [];

  now(): number {
    return this.time;
  }

  schedule(callback: () => void, delayMs: number): Cancel {
    const timer = { at: this.time + delayMs, order: this.order, callback };
    this.order += 1;
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((other) => other !== timer);
    };
  }

  /** Runs the timers due within `ms` in order, letting the client react after each. */
  async advance(ms: number): Promise<void> {
    const end = this.time + ms;
    await settle();
    for (let next = this.due(end); next !== undefined; next = this.due(end)) {
      this.timers = this.timers.filter((timer) => timer !== next);
      this.time = next.at;
      next.callback();
      await settle();
    }
    this.time = end;
  }

  private due(end: number): Timer | undefined {
    return this.timers
      .filter((timer) => timer.at <= end)
      .toSorted((a, b) => a.at - b.at || a.order - b.order)[0];
  }
}

/** A seeded source of numbers from 0 up to 1 (mulberry32), for reproducible jitter. */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export type Answer =
  | { readonly kind: 'status'; readonly status: number; readonly headers?: Record<string, string> }
  | { readonly kind: 'network' }
  | { readonly kind: 'hang' };

export const answer = {
  status: (status: number, headers?: Record<string, string>): Answer =>
    headers === undefined ? { kind: 'status', status } : { kind: 'status', status, headers },
  network: { kind: 'network' } as Answer,
  hang: { kind: 'hang' } as Answer,
};

/** A stream the server holds open; the test writes to it. */
export class OpenStream {
  aborted = false;
  private readonly controller: ReadableStreamDefaultController<Uint8Array>;

  constructor(controller: ReadableStreamDefaultController<Uint8Array>, signal: AbortSignal) {
    this.controller = controller;
    signal.addEventListener('abort', () => {
      this.aborted = true;
      try {
        controller.error(signal.reason);
      } catch {
        // Already ended by the test.
      }
    });
  }

  send(text: string): void {
    this.controller.enqueue(encoder.encode(text));
  }

  config(config: { readonly revision: number }): void {
    this.send(`event: config\nid: ${String(config.revision)}\ndata: ${JSON.stringify(config)}\n\n`);
  }

  end(): void {
    this.controller.close();
  }
}

export type Request = {
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly at: number;
};

function hangUntilAborted(signal: AbortSignal): Promise<Response> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(signal.reason);
    });
  });
}

function respond(queued: Answer, signal: AbortSignal): Promise<Response> {
  if (queued.kind === 'network') {
    return Promise.reject(new TypeError('fetch failed'));
  }
  if (queued.kind === 'hang') {
    return hangUntilAborted(signal);
  }
  return Promise.resolve(
    new Response(queued.status === 304 ? null : '{}', {
      status: queued.status,
      ...(queued.headers !== undefined && { headers: queued.headers }),
    }),
  );
}

/**
 * The two SDK endpoints. The configuration endpoint serves `config` with an ETag and answers
 * `304` to a matching `If-None-Match`; the stream stays open. Queued answers come first.
 */
export class FakeServer {
  config: { readonly revision: number } | undefined;
  readonly requests: Request[] = [];
  readonly streams: OpenStream[] = [];
  readonly configAnswers: Answer[] = [];
  readonly streamAnswers: Answer[] = [];

  constructor(private readonly clock: Clock) {}

  readonly transport: Transport = (url, { headers, signal }) => {
    const path = new URL(url).pathname;
    this.requests.push({ path, headers, at: this.clock.now() });
    if (path.endsWith('/stream')) {
      const queued = this.streamAnswers.shift();
      return queued === undefined ? this.openStream(signal) : respond(queued, signal);
    }
    const queued = this.configAnswers.shift();
    return queued === undefined ? this.serveConfig(headers) : respond(queued, signal);
  };

  requestsTo(endpoint: 'config' | 'stream'): Request[] {
    return this.requests.filter(({ path }) => path.endsWith(`/${endpoint}`));
  }

  get lastStream(): OpenStream | undefined {
    return this.streams.at(-1);
  }

  private serveConfig(headers: Readonly<Record<string, string>>): Promise<Response> {
    if (this.config === undefined) {
      return Promise.resolve(new Response('{}', { status: 500 }));
    }
    const etag = `"${String(this.config.revision)}"`;
    if (headers['If-None-Match'] === etag) {
      return Promise.resolve(new Response(null, { status: 304, headers: { ETag: etag } }));
    }
    return Promise.resolve(Response.json(this.config, { headers: { ETag: etag } }));
  }

  private openStream(signal: AbortSignal): Promise<Response> {
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.streams.push(new OpenStream(controller, signal));
      },
    });
    return Promise.resolve(
      new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    );
  }
}
