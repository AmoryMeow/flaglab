import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { type Client, type ClientOptions, createClient } from '#src/index.js';

const KEY = 'flk_client_c2VjcmV0LWtleS12YWx1ZQ';
const SECRET_VALUE = 'variant-value-that-must-not-be-logged';
const SECRET_ATTRIBUTE = 'person@example.com';

const booleanFlag = {
  key: 'new-checkout',
  type: 'boolean',
  variants: [
    { key: 'on', value: true },
    { key: 'off', value: false },
  ],
  offVariant: 'off',
  salt: 'a1b2c3',
  enabled: true,
  minFormatVersion: 1,
  rules: [
    {
      id: 'germany',
      condition: [{ attribute: 'country', operator: 'equals', value: 'DE' }],
      outcome: { kind: 'variant', variant: 'on' },
    },
  ],
  defaultOutcome: {
    kind: 'rollout',
    bucketingKey: 'userId',
    splits: [
      { variant: 'on', weight: 5000 },
      { variant: 'off', weight: 5000 },
    ],
  },
};

const stringFlag = {
  key: 'theme',
  type: 'string',
  variants: [
    { key: 'plain', value: 'plain' },
    { key: 'secret', value: SECRET_VALUE },
  ],
  offVariant: 'plain',
  salt: 'd4e5f6',
  enabled: true,
  minFormatVersion: 1,
  rules: [],
  defaultOutcome: { kind: 'variant', variant: 'secret' },
};

const disabledFlag = { ...booleanFlag, key: 'disabled', enabled: false };

const config = {
  formatVersion: 1,
  revision: 3,
  flags: { 'new-checkout': booleanFlag, theme: stringFlag, disabled: disabledFlag },
};

const options: ClientOptions = {
  key: KEY,
  baseUrl: 'https://flags.example.com/',
  context: { userId: 'user-1', email: SECRET_ATTRIBUTE },
};

let fetchMock: Mock<typeof fetch>;
let warn: Mock<typeof console.warn>;
let error: Mock<typeof console.error>;
const clients: Client[] = [];

function start(overrides: Partial<ClientOptions> = {}): Client {
  const client = createClient({ ...options, ...overrides });
  clients.push(client);
  return client;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** A request that settles only when it is aborted, with the reason it was aborted for. */
function hangUntilAborted(_input: unknown, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      reject(init.signal?.reason);
    });
  });
}

async function readyClient(body: unknown = config, overrides: Partial<ClientOptions> = {}) {
  fetchMock.mockResolvedValueOnce(json(body));
  const client = start(overrides);
  await client.ready();
  return client;
}

function logged(): string {
  // inspect, unlike JSON.stringify, shows the message of an Error.
  return inspect([...warn.mock.calls, ...error.mock.calls], {
    depth: Infinity,
    maxArrayLength: Infinity,
    maxStringLength: Infinity,
  });
}

beforeEach(() => {
  // Requests nothing queued an answer for, the stream among them, wait until they are aborted.
  fetchMock = vi.fn<typeof fetch>(hangUntilAborted);
  vi.stubGlobal('fetch', fetchMock);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  const output = logged();
  for (const client of clients.splice(0)) {
    client.close();
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // Whatever a test made the client log, it never names the key, the context or a flag value.
  for (const secret of [KEY, SECRET_ATTRIBUTE, SECRET_VALUE]) {
    if (output.includes(secret)) {
      throw new Error(`The client logged ${secret}`);
    }
  }
});

describe('createClient', () => {
  it('requests the configuration with the key and nothing about the context', async () => {
    await readyClient();

    expect(fetchMock.mock.calls.map(([url]) => url)).toStrictEqual([
      'https://flags.example.com/api/v1/sdk/config',
      'https://flags.example.com/api/v1/sdk/stream',
    ]);
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toStrictEqual({ Authorization: `Bearer ${KEY}` });
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.method).toBeUndefined();
      expect(init?.body).toBeUndefined();
      expect(JSON.stringify(init?.headers)).not.toContain('user-1');
    }
  });

  it('returns the default with NO_CONFIGURATION until a configuration is applied', async () => {
    fetchMock.mockImplementationOnce(hangUntilAborted);
    const client = start();

    expect(client.getValue('new-checkout', true)).toBe(true);
    expect(client.getDetails('theme', 'dark')).toStrictEqual({
      value: 'dark',
      reason: 'NO_CONFIGURATION',
    });

    client.close();
    await client.ready();
    expect(client.getDetails('theme', 'dark').reason).toBe('NO_CONFIGURATION');
  });

  it('closes without logging and aborts the request in flight', async () => {
    fetchMock.mockImplementationOnce(hangUntilAborted);
    const client = start();

    client.close();
    await client.ready();

    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('aborts a request that is still reading the body on close', async () => {
    let bodyAborted = false;
    fetchMock.mockImplementationOnce((_input, init) => {
      const body = new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener('abort', () => {
            bodyAborted = true;
            controller.error(init.signal?.reason);
          });
        },
      });
      return Promise.resolve(new Response(body, { status: 200 }));
    });
    const client = start();
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });

    client.close();
    await client.ready();

    expect(bodyAborted).toBe(true);
    expect(client.getDetails('theme', 'dark').reason).toBe('NO_CONFIGURATION');
    expect(warn).not.toHaveBeenCalled();
  });

  it('does not apply a configuration whose body was read just before close', async () => {
    let client: Client | undefined;
    fetchMock.mockImplementationOnce(() => {
      const response = json(config);
      const text = response.text.bind(response);
      response.text = () =>
        text().then((body) => {
          client?.close();
          return body;
        });
      return Promise.resolve(response);
    });
    client = start();
    const listener = vi.fn<() => void>();
    client.onChange(listener);

    await client.ready();

    expect(client.getDetails('theme', 'dark').reason).toBe('NO_CONFIGURATION');
    expect(listener).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives up on a configuration request after 10 s', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementationOnce(hangUntilAborted);
    const client = start();
    let ready = false;
    void client.ready().then(() => {
      ready = true;
    });

    await vi.advanceTimersByTimeAsync(9_999);
    expect(ready).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(ready).toBe(true);
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      'Flaglab: the configuration request took longer than 10 s; retrying.',
    );
  });

  it.each([401, 403])(
    'stays on the defaults when the server refuses the key with %i',
    async (status) => {
      fetchMock.mockResolvedValueOnce(json({ code: 'INVALID_API_KEY' }, status));
      const client = start();
      await client.ready();

      expect(client.getDetails('theme', 'dark').reason).toBe('NO_CONFIGURATION');
      expect(error).toHaveBeenCalledWith(
        `Flaglab: the server refused the key (${String(status)}), so the client stopped updating; check that the key is not revoked and that a server key is not used in a browser.`,
      );
    },
  );

  it('stays on the defaults when the request fails', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    const failed = start();
    await failed.ready();
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    const unreachable = start();
    await unreachable.ready();

    expect(failed.getDetails('theme', 'dark').reason).toBe('NO_CONFIGURATION');
    expect(unreachable.getDetails('theme', 'dark').reason).toBe('NO_CONFIGURATION');
    expect(warn.mock.calls).toStrictEqual([
      ['Flaglab: the configuration request failed with status 500; retrying.'],
      ['Flaglab: the configuration request failed; retrying.'],
    ]);
  });

  it.each([
    ['a body that is not JSON', new Response('{"formatVersion":', { status: 200 })],
    ['an invalid envelope', json({ formatVersion: 1, flags: [] })],
    ['a configuration without a revision', json({ formatVersion: 1, flags: {} })],
  ])('does not apply %s', async (_name, response) => {
    fetchMock.mockResolvedValueOnce(response);
    const client = start();
    await client.ready();

    expect(client.getDetails('theme', 'dark').reason).toBe('NO_CONFIGURATION');
    expect(error).toHaveBeenCalledWith('Flaglab: ignored a configuration that is not valid.');
  });

  it('does not apply a configuration in a newer format version', async () => {
    const client = await readyClient({ ...config, formatVersion: 2 });

    expect(client.getDetails('theme', 'dark').reason).toBe('NO_CONFIGURATION');
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('reads', () => {
  it('serve the variant with the reason the rules give', async () => {
    const client = await readyClient();

    expect(client.getDetails('new-checkout', false, { country: 'DE' })).toStrictEqual({
      value: true,
      reason: 'RULE_MATCH',
      variant: 'on',
      ruleId: 'germany',
    });
    expect(client.getDetails('disabled', true)).toStrictEqual({
      value: false,
      reason: 'FLAG_DISABLED',
      variant: 'off',
    });
    expect(client.getValue('theme', 'dark')).toBe(SECRET_VALUE);
  });

  it('report the bucket of a rollout', async () => {
    const client = await readyClient();

    const details = client.getDetails('new-checkout', false);

    expect(details.reason).toBe('NO_RULE_MATCH');
    expect(details.bucket).toBeTypeOf('number');
    expect(details.value).toBe(details.variant === 'on');
  });

  it('return the default for a flag the configuration does not have', async () => {
    const client = await readyClient();

    expect(client.getDetails('missing', 'dark')).toStrictEqual({
      value: 'dark',
      reason: 'FLAG_NOT_FOUND',
    });
  });

  it('return the default with TYPE_MISMATCH when the flag serves another type', async () => {
    const client = await readyClient();

    expect(client.getDetails('theme', false)).toStrictEqual({
      value: false,
      reason: 'TYPE_MISMATCH',
    });
    expect(client.getValue('new-checkout', 'dark', { country: 'DE' })).toBe('dark');
  });

  it('use the context of the read instead of the client context', async () => {
    const client = await readyClient(config, { context: { country: 'DE' } });

    expect(client.getValue('new-checkout', false)).toBe(true);
    expect(client.getDetails('new-checkout', false, { country: 'FR' }).reason).toBe(
      'MISSING_BUCKETING_KEY',
    );
  });

  it('use the context from setContext without a request', async () => {
    const client = await readyClient(config, { context: { country: 'FR' } });

    client.setContext({ country: 'DE' });

    expect(client.getDetails('new-checkout', false).reason).toBe('RULE_MATCH');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('do not throw after a JavaScript caller cleared the context', async () => {
    const client = await readyClient();

    // Method parameters are bivariant, so this types the call a JavaScript caller can make.
    const fromJavaScript: { setContext(context: unknown): void } = client;
    fromJavaScript.setContext(undefined);

    expect(client.getDetails('new-checkout', false).reason).toBe('MISSING_BUCKETING_KEY');
  });

  it('evaluate with an empty context when the client was given none', async () => {
    fetchMock.mockResolvedValueOnce(json(config));
    const client = createClient({ key: KEY, baseUrl: 'https://flags.example.com' });
    clients.push(client);
    await client.ready();

    expect(client.getDetails('new-checkout', false).reason).toBe('MISSING_BUCKETING_KEY');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://flags.example.com/api/v1/sdk/config');
  });
});

describe('onChange', () => {
  it('calls listeners after a configuration is applied and after setContext', async () => {
    fetchMock.mockResolvedValueOnce(json(config));
    const client = start();
    const listener = vi.fn<() => void>(() => {
      // Listeners read the new state.
      expect(client.getDetails('theme', 'dark').reason).not.toBe('NO_CONFIGURATION');
    });
    client.onChange(listener);

    await client.ready();
    expect(listener).toHaveBeenCalledOnce();
    client.setContext({ country: 'DE' });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('does not call listeners when no configuration was applied', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 500));
    const client = start();
    const listener = vi.fn<() => void>();
    client.onChange(listener);

    await client.ready();

    expect(listener).not.toHaveBeenCalled();
  });

  it('stops calling a listener after it unsubscribes, once per subscription', async () => {
    const client = await readyClient();
    const listener = vi.fn<() => void>();
    const first = client.onChange(listener);
    client.onChange(listener);

    first();
    first();
    client.setContext({});

    expect(listener).toHaveBeenCalledOnce();
  });

  it('calls a listener subscribed during a round from the next round on', async () => {
    const client = await readyClient();
    const late = vi.fn<() => void>();
    const unsubscribeLate = client.onChange(() => {
      client.onChange(late);
    });

    client.setContext({});
    expect(late).not.toHaveBeenCalled();
    unsubscribeLate();
    client.setContext({});
    expect(late).toHaveBeenCalledOnce();
  });

  it('does not call a listener that an earlier one removed in the same round', async () => {
    const client = await readyClient();
    const removed = vi.fn<() => void>();
    let unsubscribeRemoved: (() => void) | undefined;
    client.onChange(() => {
      unsubscribeRemoved?.();
    });
    unsubscribeRemoved = client.onChange(removed);

    client.setContext({});

    expect(removed).not.toHaveBeenCalled();
  });

  it('logs a listener that throws and still calls the others', async () => {
    const client = await readyClient();
    const failure = new Error('listener failed');
    client.onChange(() => {
      throw failure;
    });
    const other = vi.fn<() => void>();
    client.onChange(other);

    client.setContext({});

    expect(other).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledWith('Flaglab: a change listener threw.', failure);
  });
});
