// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement, type ReactNode, StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { FlaglabClient } from '#src/client.js';
import { FakeClock, FakeServer, settle } from '#src/fake-environment.test-data.js';
import type { Context } from '#src/index.js';
import { FlaglabProvider, useFlag } from '#src/react/index.js';

function booleanFlag(key: string, enabled: boolean) {
  return {
    key,
    type: 'boolean',
    variants: [
      { key: 'on', value: true },
      { key: 'off', value: false },
    ],
    offVariant: 'off',
    salt: 'a1b2c3',
    enabled,
    minFormatVersion: 1,
    rules: [
      {
        id: 'germany',
        condition: [{ attribute: 'country', operator: 'equals', value: 'DE' }],
        outcome: { kind: 'variant', variant: 'on' },
      },
    ],
    defaultOutcome: { kind: 'variant', variant: 'off' },
  };
}

/** `banner` is on in Germany while enabled; `other` changes nothing `banner` serves. */
function config(revision: number, bannerEnabled = true, otherEnabled = true) {
  return {
    formatVersion: 1,
    revision,
    flags: {
      banner: booleanFlag('banner', bannerEnabled),
      other: booleanFlag('other', otherEnabled),
    },
  };
}

let clock: FakeClock;
let server: FakeServer;
const clients: FlaglabClient[] = [];
let renders = 0;

function newClient(context: Context = { country: 'DE' }): FlaglabClient {
  const client = new FlaglabClient(
    { key: 'flk_client_react', baseUrl: 'https://flags.example.com', context },
    { transport: server.transport, clock, random: () => 0.5 },
  );
  clients.push(client);
  return client;
}

async function readyClient(context?: Context): Promise<FlaglabClient> {
  const client = newClient(context);
  await client.ready();
  await settle();
  return client;
}

function Banner({ context }: { readonly context?: Context }): ReactNode {
  renders += 1;
  return String(useFlag('banner', false, context));
}

function MissingOrOtherType(): ReactNode {
  return `${String(useFlag('missing', true))} ${useFlag('banner', 'plain')}`;
}

function Typed(): ReactNode {
  const enabled = useFlag('banner', false);
  const theme = useFlag('theme', 'light');
  expectTypeOf(enabled).toEqualTypeOf<boolean>();
  expectTypeOf(theme).toEqualTypeOf<string>();
  // @ts-expect-error A number is not a flag value.
  useFlag('limit', 3);
  return `${String(enabled)} ${theme}`;
}

const recorded: boolean[] = [];

function Recorded(): ReactNode {
  const enabled = useFlag('banner', false);
  recorded.push(enabled);
  return String(enabled);
}

function inProvider(client: FlaglabClient, child: ReactNode): ReactNode {
  return createElement(FlaglabProvider, { client }, child);
}

/** Lets the client handle what the fake server sent and React render the result. */
async function deliver(send: () => void): Promise<void> {
  await act(async () => {
    send();
    await settle();
  });
}

beforeEach(() => {
  clock = new FakeClock();
  server = new FakeServer(clock);
  server.config = config(1);
  renders = 0;
});

afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) {
    client.close();
  }
  vi.restoreAllMocks();
});

describe('useFlag', () => {
  it('renders the served value', async () => {
    const client = await readyClient();

    render(inProvider(client, createElement(Banner)));

    expect(screen.getByText('true')).toBeTruthy();
  });

  it('renders the default before the first configuration, then the served value', async () => {
    const client = newClient();

    render(inProvider(client, createElement(Banner)));
    expect(screen.getByText('false')).toBeTruthy();
    await act(async () => {
      await client.ready();
    });

    expect(screen.getByText('true')).toBeTruthy();
  });

  it('re-renders when the client receives a new value', async () => {
    const client = await readyClient();
    render(inProvider(client, createElement(Banner)));

    await deliver(() => {
      server.lastStream?.config(config(2, false));
    });

    expect(screen.getByText('false')).toBeTruthy();
  });

  it('re-renders after setContext changes the value', async () => {
    const client = await readyClient({ country: 'FR' });
    render(inProvider(client, createElement(Banner)));
    expect(screen.getByText('false')).toBeTruthy();

    act(() => {
      client.setContext({ country: 'DE' });
    });

    expect(screen.getByText('true')).toBeTruthy();
  });

  it('reads with the context it is given instead of the client context', async () => {
    const client = await readyClient({ country: 'FR' });

    render(inProvider(client, createElement(Banner, { context: { country: 'DE' } })));

    expect(screen.getByText('true')).toBeTruthy();
  });

  it('returns the default for a missing flag or one of another type', async () => {
    const client = await readyClient();

    render(inProvider(client, createElement(MissingOrOtherType)));

    expect(screen.getByText('true plain')).toBeTruthy();
  });

  it('does not re-render for changes that leave its value as it was', async () => {
    const client = await readyClient();
    render(inProvider(client, createElement(Banner)));
    const before = renders;

    await deliver(() => {
      server.lastStream?.config(config(2, true, false));
    });
    expect(client.getValue('other', true)).toBe(false);
    act(() => {
      client.setContext({ country: 'DE', plan: 'pro' });
    });

    expect(renders).toBe(before);
  });

  it('types the value like the default', async () => {
    const client = await readyClient();

    render(inProvider(client, createElement(Typed)));

    expect(screen.getByText('true light')).toBeTruthy();
  });
});

describe('subscriptions', () => {
  it('end when the component unmounts', async () => {
    const client = await readyClient();
    const unsubscribe = vi.fn<() => void>();
    const onChange = client.onChange.bind(client);
    vi.spyOn(client, 'onChange').mockImplementation((listener) => {
      const stop = onChange(listener);
      return () => {
        unsubscribe();
        stop();
      };
    });
    const { unmount } = render(inProvider(client, createElement(Banner)));

    unmount();

    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('move to a new client and leave the old one', async () => {
    const first = await readyClient();
    const unsubscribe = vi.fn<() => void>();
    const onChange = first.onChange.bind(first);
    vi.spyOn(first, 'onChange').mockImplementation((listener) => {
      const stop = onChange(listener);
      return () => {
        unsubscribe();
        stop();
      };
    });
    const { rerender } = render(inProvider(first, createElement(Banner)));
    const second = await readyClient({ country: 'FR' });

    rerender(inProvider(second, createElement(Banner)));
    expect(screen.getByText('false')).toBeTruthy();
    act(() => {
      second.setContext({ country: 'DE' });
    });

    expect(screen.getByText('true')).toBeTruthy();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('survive the double mount of StrictMode', async () => {
    const client = await readyClient();
    render(createElement(StrictMode, null, inProvider(client, createElement(Banner))));

    await deliver(() => {
      server.lastStream?.config(config(2, false));
    });

    expect(screen.getByText('false')).toBeTruthy();
  });
});

describe('outside a browser and outside a provider', () => {
  it('renders the default on a server, whatever the client has', async () => {
    const client = await readyClient();

    expect(renderToString(inProvider(client, createElement(Banner)))).toBe('false');
  });

  it('hydrates with the default, then renders the served value', async () => {
    const client = await readyClient();
    const element = inProvider(client, createElement(Recorded));
    const container = document.createElement('div');
    container.innerHTML = renderToString(element);
    document.body.append(container);
    recorded.length = 0;

    render(element, { container, hydrate: true });

    expect(recorded).toStrictEqual([false, true]);
    expect(container.textContent).toBe('true');
  });

  it('throws an error that names the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => render(createElement(Banner))).toThrow(
      'useFlag() must be called in a component inside a FlaglabProvider.',
    );
  });
});
