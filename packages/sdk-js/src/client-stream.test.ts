import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { FlaglabClient } from '#src/client.js';
import type { Environment } from '#src/environment.js';
import {
  answer,
  FakeClock,
  FakeServer,
  seededRandom,
  settle,
} from '#src/fake-environment.test-data.js';

const KEY = 'flk_client_c3RyZWFtLWtleQ';

/** A configuration whose one flag serves `enabled`. */
function config(revision: number, enabled: boolean) {
  return {
    formatVersion: 1,
    revision,
    flags: {
      'new-checkout': {
        key: 'new-checkout',
        type: 'boolean',
        variants: [
          { key: 'on', value: true },
          { key: 'off', value: false },
        ],
        offVariant: 'off',
        salt: 'a1b2c3',
        enabled,
        minFormatVersion: 1,
        rules: [],
        defaultOutcome: { kind: 'variant', variant: 'on' },
      },
    },
  };
}

class FakeDocument extends EventTarget {
  visibilityState = 'hidden';

  show(): void {
    this.visibilityState = 'visible';
    this.dispatchEvent(new Event('visibilitychange'));
  }

  hide(): void {
    this.visibilityState = 'hidden';
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

let clock: FakeClock;
let server: FakeServer;
let warn: Mock<typeof console.warn>;
let error: Mock<typeof console.error>;
const clients: FlaglabClient[] = [];

function start(environment: Partial<Environment> = {}): FlaglabClient {
  const client = new FlaglabClient(
    { key: KEY, baseUrl: 'https://flags.example.com', context: { userId: 'user-1' } },
    // Half of every backoff ceiling: 500 ms, 1 s, 2 s, …
    { transport: server.transport, clock, random: () => 0.5, ...environment },
  );
  clients.push(client);
  return client;
}

const value = (client: FlaglabClient): boolean => client.getValue('new-checkout', false);

beforeEach(() => {
  clock = new FakeClock();
  server = new FakeServer(clock);
  server.config = config(1, true);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  for (const client of clients.splice(0)) {
    client.close();
  }
  vi.restoreAllMocks();
});

describe('the update stream', () => {
  it('opens one stream and then fetches the configuration with If-None-Match', async () => {
    const client = start();
    await client.ready();
    await settle();

    expect(server.requestsTo('stream')).toHaveLength(1);
    expect(server.requestsTo('stream')[0]?.headers).toStrictEqual({
      Authorization: `Bearer ${KEY}`,
      Accept: 'text/event-stream',
    });
    expect(
      server.requestsTo('config').map(({ headers }) => headers['If-None-Match']),
    ).toStrictEqual([undefined, '"1"']);
    expect(value(client)).toBe(true);
  });

  it('applies config events with a newer revision only', async () => {
    const client = start();
    await client.ready();
    await settle();
    const listener = vi.fn<() => void>();
    client.onChange(listener);

    server.lastStream?.config(config(2, false));
    await settle();
    expect(value(client)).toBe(false);
    server.lastStream?.config(config(2, true));
    server.lastStream?.config(config(1, true));
    await settle();

    expect(value(client)).toBe(false);
    expect(listener).toHaveBeenCalledOnce();
  });

  it('ignores events of other types and logs config events that are not JSON', async () => {
    const client = start();
    await client.ready();
    await settle();

    server.lastStream?.send(`event: other\ndata: ${JSON.stringify(config(5, false))}\n\n`);
    server.lastStream?.send('event: config\ndata: {"formatVersion":\n\n');
    await settle();

    expect(value(client)).toBe(true);
    expect(error.mock.calls).toStrictEqual([
      ['Flaglab: ignored a configuration that is not valid.'],
    ]);
  });

  it('applies a newer configuration from the fetch that follows a reconnect', async () => {
    const client = start();
    await client.ready();
    await settle();

    server.config = config(2, false);
    server.lastStream?.end();
    await clock.advance(500);

    expect(server.requestsTo('stream')).toHaveLength(2);
    expect(value(client)).toBe(false);
  });
});

describe('reconnecting', () => {
  it('fetches the configuration after a refused stream and retries after the backoff', async () => {
    server.streamAnswers.push(answer.status(500));
    const client = start();
    await client.ready();
    await settle();

    expect(server.requestsTo('config')).toHaveLength(2);
    await clock.advance(499);
    expect(server.requestsTo('stream')).toHaveLength(1);
    await clock.advance(1);
    expect(server.requestsTo('stream')).toHaveLength(2);
    expect(warn.mock.calls).toStrictEqual([
      ['Flaglab: the update stream was refused with status 500; reconnecting.'],
    ]);
  });

  it('waits for Retry-After plus the backoff after a 503', async () => {
    server.streamAnswers.push(answer.status(503, { 'Retry-After': '5' }));
    start();

    await clock.advance(5_499);
    expect(server.requestsTo('stream')).toHaveLength(1);
    await clock.advance(1);
    expect(server.requestsTo('stream')).toHaveLength(2);
  });

  it.each(['', 'soon', '-3'])('reads a Retry-After of %j as no wait', async (retryAfter) => {
    server.streamAnswers.push(answer.status(503, { 'Retry-After': retryAfter }));
    start();

    await clock.advance(500);

    expect(server.requestsTo('stream')).toHaveLength(2);
  });

  it('doubles the delay up to 30 s', async () => {
    server.streamAnswers.push(...Array.from({ length: 8 }, () => answer.network));
    start({ random: () => 0.999 });

    await clock.advance(150_000);

    const times = server.requestsTo('stream').map(({ at }) => at);
    const delays = times.slice(1).map((at, index) => at - (times[index] ?? 0));
    expect(delays).toStrictEqual([999, 1_998, 3_996, 7_992, 15_984, 29_970, 29_970, 29_970]);
    expect(warn).toHaveBeenCalledWith('Flaglab: the update stream failed; reconnecting.');
  });

  it.each([
    [60_000, 999],
    [59_999, 3_996],
  ])('after a stream that stayed up %i ms, waits %i ms', async (upMs, delay) => {
    server.streamAnswers.push(answer.network, answer.network);
    start({ random: () => 0.999 });
    await clock.advance(999 + 1_998);
    expect(server.requestsTo('stream')).toHaveLength(3);

    // Heartbeats every 15 s keep the stream from counting as idle.
    for (let elapsed = 0; elapsed < upMs; elapsed += 15_000) {
      server.lastStream?.send(':\n\n');
      await clock.advance(Math.min(15_000, upMs - elapsed));
    }
    server.lastStream?.end();
    await clock.advance(delay - 1);
    expect(server.requestsTo('stream')).toHaveLength(3);
    await clock.advance(1);
    expect(server.requestsTo('stream')).toHaveLength(4);
  });

  it('jitters the delay with the random source', async () => {
    const random = seededRandom(20_261_229);
    const expected = seededRandom(20_261_229);
    server.streamAnswers.push(answer.network, answer.network, answer.network);
    start({ random });

    await clock.advance(10_000);

    const times = server.requestsTo('stream').map(({ at }) => at);
    expect(times.slice(1, 4).map((at, index) => at - (times[index] ?? 0))).toStrictEqual(
      [1_000, 2_000, 4_000].map((ceiling) => Math.floor(expected() * ceiling)),
    );
  });

  it('aborts a stream that sends nothing for 45 s, counting comments', async () => {
    start();
    await settle();
    const stream = server.lastStream;

    await clock.advance(44_000);
    stream?.send(':\n\n');
    await clock.advance(44_999);
    expect(stream?.aborted).toBe(false);
    await clock.advance(1);

    expect(stream?.aborted).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      'Flaglab: the update stream sent nothing for 45 s; reconnecting.',
    );
    await clock.advance(500);
    expect(server.requestsTo('stream')).toHaveLength(2);
  });

  it('aborts a stream whose headers do not arrive within 10 s and fetches the configuration', async () => {
    server.streamAnswers.push(answer.hang);
    start();

    await clock.advance(9_999);
    expect(server.requestsTo('config')).toHaveLength(1);
    await clock.advance(1);

    expect(server.requestsTo('config')).toHaveLength(2);
    expect(warn).toHaveBeenCalledWith(
      'Flaglab: the update stream sent no response within 10 s; reconnecting.',
    );
  });

  it('warns once until a stream stays up for 60 s', async () => {
    server.streamAnswers.push(answer.network, answer.status(500), answer.network);
    start();
    await clock.advance(10_000);
    expect(warn).toHaveBeenCalledOnce();

    for (let elapsed = 0; elapsed < 60_000; elapsed += 15_000) {
      server.lastStream?.send(':\n\n');
      await clock.advance(15_000);
    }
    server.lastStream?.send(':\n\n');
    server.lastStream?.end();
    await settle();

    expect(warn.mock.calls.at(-1)).toStrictEqual([
      'Flaglab: the update stream ended; reconnecting.',
    ]);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('warns once for streams that a proxy ends as soon as they open', async () => {
    start();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await settle();
      server.lastStream?.end();
      await clock.advance(30_000);
    }

    expect(server.requestsTo('stream').length).toBeGreaterThan(5);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('waits at most 5 minutes for a Retry-After', async () => {
    server.streamAnswers.push(answer.status(503, { 'Retry-After': '1e300' }));
    start();

    await clock.advance(300_499);
    expect(server.requestsTo('stream')).toHaveLength(1);
    await clock.advance(1);
    expect(server.requestsTo('stream')).toHaveLength(2);
  });
});

describe('configuration requests', () => {
  it('are retried with the backoff while the stream is open', async () => {
    server.configAnswers.push(answer.network, answer.network);
    const client = start();
    await client.ready();
    await settle();
    expect(server.requestsTo('config')).toHaveLength(2);

    await clock.advance(999);
    expect(server.requestsTo('config')).toHaveLength(2);
    await clock.advance(1);

    expect(server.requestsTo('config')).toHaveLength(3);
    expect(value(client)).toBe(true);
    expect(server.requestsTo('stream')).toHaveLength(1);
    expect(warn.mock.calls).toStrictEqual([
      ['Flaglab: the configuration request failed; retrying.'],
    ]);
  });

  it('give up after 10 s and are retried', async () => {
    server.configAnswers.push(answer.hang, answer.hang);
    const client = start();
    let ready = false;
    void client.ready().then(() => {
      ready = true;
    });

    await clock.advance(10_000);
    expect(ready).toBe(true);
    expect(value(client)).toBe(false);
    await clock.advance(20_000);

    expect(value(client)).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      'Flaglab: the configuration request took longer than 10 s; retrying.',
    );
  });

  it('settle ready() when the stream is refused and the configuration fails', async () => {
    server.streamAnswers.push(answer.status(500));
    server.configAnswers.push(answer.status(502));
    const client = start();

    await client.ready();

    expect(client.getDetails('new-checkout', false).reason).toBe('NO_CONFIGURATION');
  });

  it('keep the configuration when the server answers 304', async () => {
    const client = start();
    await client.ready();
    await settle();
    server.lastStream?.end();
    await clock.advance(500);

    expect(
      server.requestsTo('config').map(({ headers }) => headers['If-None-Match']),
    ).toStrictEqual([undefined, '"1"', '"1"']);
    expect(value(client)).toBe(true);
  });

  it('name the revision an event brought, so later reconnects get a 304', async () => {
    const client = start();
    await client.ready();
    await settle();
    server.config = config(2, false);
    server.lastStream?.config(config(2, false));
    await settle();

    server.lastStream?.end();
    await clock.advance(500);
    server.lastStream?.end();
    await clock.advance(1_000);

    expect(
      server.requestsTo('config').map(({ headers }) => headers['If-None-Match']),
    ).toStrictEqual([undefined, '"1"', '"1"', '"2"']);
    expect(value(client)).toBe(false);
  });

  it('send no If-None-Match after a response without an ETag', async () => {
    server.configAnswers.push({ kind: 'status', status: 200 });
    const client = start();
    await client.ready();
    await settle();

    expect(server.requestsTo('config')[1]?.headers['If-None-Match']).toBeUndefined();
    expect(error).toHaveBeenCalledWith('Flaglab: ignored a configuration that is not valid.');
  });
});

describe('a refused key', () => {
  it.each([401, 403])(
    'from the stream stops all requests and keeps the configuration (%i)',
    async (status) => {
      const client = start();
      await client.ready();
      await settle();
      server.streamAnswers.push(answer.status(status));

      server.lastStream?.end();
      await clock.advance(120_000);

      expect(server.requests).toHaveLength(4);
      expect(value(client)).toBe(true);
      expect(error.mock.calls).toStrictEqual([
        [
          `Flaglab: the server refused the key (${String(status)}), so the client stopped updating; check that the key is not revoked and that a server key is not used in a browser.`,
        ],
      ]);
    },
  );

  it('from the configuration closes the stream and logs one error', async () => {
    server.configAnswers.push(answer.status(401));
    server.streamAnswers.push(answer.status(401));
    const client = start();
    await client.ready();
    await clock.advance(120_000);

    expect(server.requests).toHaveLength(2);
    expect(error).toHaveBeenCalledOnce();
  });

  it('from a later configuration request aborts the open stream', async () => {
    server.configAnswers.push(answer.network, answer.status(403));
    start();
    await clock.advance(120_000);

    expect(server.lastStream?.aborted).toBe(true);
    expect(server.requestsTo('config')).toHaveLength(2);
  });
});

describe('close()', () => {
  it('aborts the stream and stops reconnecting without logging', async () => {
    const client = start();
    await client.ready();
    await settle();

    client.close();
    await clock.advance(120_000);

    expect(server.lastStream?.aborted).toBe(true);
    expect(server.requests).toHaveLength(3);
    expect(warn).not.toHaveBeenCalled();
    expect(value(client)).toBe(true);
  });

  it('ignores a stream whose headers arrive just before it', async () => {
    let client: FlaglabClient | undefined;
    client = start({
      transport: async (url, init) => {
        const response = await server.transport(url, init);
        if (url.endsWith('/stream')) {
          // After the first configuration, so a stream taken as open would fetch it again.
          await client?.ready();
          client?.close();
        }
        return response;
      },
    });
    await clock.advance(120_000);

    expect(server.requestsTo('config')).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('from a listener on the last event of an ended stream stops reconnecting', async () => {
    const client = start();
    await client.ready();
    await settle();
    client.onChange(() => {
      client.close();
    });

    server.lastStream?.config(config(2, false));
    server.lastStream?.end();
    await clock.advance(120_000);

    expect(server.requests).toHaveLength(3);
    expect(warn).not.toHaveBeenCalled();
  });

  it('from a listener skips the rest of the events in a chunk', async () => {
    const client = start();
    await client.ready();
    await settle();
    client.onChange(() => {
      client.close();
    });

    server.lastStream?.send(
      [config(2, false), config(3, true)]
        .map((next) => `event: config\ndata: ${JSON.stringify(next)}\n\n`)
        .join(''),
    );
    await settle();

    expect(value(client)).toBe(false);
  });

  it('while a refused stream is being cancelled stops reconnecting', async () => {
    let client: FlaglabClient | undefined;
    client = start({
      transport: async (url, init) => {
        if (!url.endsWith('/stream')) {
          return server.transport(url, init);
        }
        server.requests.push({ path: new URL(url).pathname, headers: init.headers, at: 0 });
        const body = new ReadableStream({
          cancel: () => {
            client?.close();
          },
        });
        return new Response(body, { status: 500 });
      },
    });
    await clock.advance(120_000);

    expect(server.requestsTo('stream')).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('cancels a scheduled reconnect and configuration retry', async () => {
    server.streamAnswers.push(answer.network);
    server.configAnswers.push(answer.network, answer.network);
    const client = start();
    await client.ready();
    await settle();

    client.close();
    await clock.advance(120_000);

    expect(server.requests).toHaveLength(3);
  });
});

describe('in a browser', () => {
  let document: FakeDocument;
  let window: EventTarget;

  beforeEach(() => {
    document = new FakeDocument();
    window = new EventTarget();
  });

  it('reconnects at once when the page becomes visible while disconnected', async () => {
    server.streamAnswers.push(answer.network);
    start({ document, window });
    await settle();

    document.hide();
    await settle();
    expect(server.requestsTo('stream')).toHaveLength(1);
    document.show();
    await settle();

    expect(server.requestsTo('stream')).toHaveLength(2);
    await clock.advance(10_000);
    expect(server.requestsTo('stream')).toHaveLength(2);
  });

  it('reconnects at once when the network comes back while disconnected', async () => {
    server.streamAnswers.push(answer.network);
    start({ document, window });
    await settle();

    window.dispatchEvent(new Event('online'));
    await settle();

    expect(server.requestsTo('stream')).toHaveLength(2);
  });

  it('does not open a second stream while connected', async () => {
    start({ document, window });
    await settle();

    document.show();
    window.dispatchEvent(new Event('online'));
    await settle();

    expect(server.requestsTo('stream')).toHaveLength(1);
  });

  it('does not reconnect before Retry-After has passed', async () => {
    server.streamAnswers.push(answer.status(503, { 'Retry-After': '5' }));
    start({ document, window });

    await clock.advance(4_999);
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(server.requestsTo('stream')).toHaveLength(1);
    await clock.advance(1);
    window.dispatchEvent(new Event('online'));
    await settle();

    expect(server.requestsTo('stream')).toHaveLength(2);
  });

  it.each([
    ['a refused key', (): void => void server.streamAnswers.push(answer.status(401))],
    ['close()', (): void => undefined],
  ])('removes its listeners after %s', async (name, prepare) => {
    prepare();
    const removed = vi.spyOn(document, 'removeEventListener');
    const removedOnline = vi.spyOn(window, 'removeEventListener');
    const client = start({ document, window });
    await settle();
    if (name === 'close()') {
      client.close();
    }

    document.show();
    window.dispatchEvent(new Event('online'));
    await settle();

    expect(server.requestsTo('stream')).toHaveLength(1);
    expect(removed).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(removedOnline).toHaveBeenCalledWith('online', expect.any(Function));
  });

  it('listens to the page alone when there is no window', async () => {
    server.streamAnswers.push(answer.network);
    start({ document });
    await settle();

    document.show();
    await settle();

    expect(server.requestsTo('stream')).toHaveLength(2);
  });

  it('listens to nothing without a document', async () => {
    server.streamAnswers.push(answer.network);
    const added = vi.spyOn(window, 'addEventListener');
    start({ window });
    await settle();

    expect(added).not.toHaveBeenCalled();
  });
});
