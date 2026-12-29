import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultEnvironment } from '#src/environment.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('defaultEnvironment', () => {
  it('sends requests with the fetch in place when they are made', async () => {
    const environment = defaultEnvironment();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);
    const init = { headers: { Authorization: 'Bearer key' }, signal: new AbortController().signal };

    const response = await environment.transport('https://flags.example.com/x', init);

    expect(await response.text()).toBe('ok');
    expect(fetchMock).toHaveBeenCalledWith('https://flags.example.com/x', init);
  });

  it('schedules and cancels with timers', () => {
    vi.useFakeTimers({ now: 1_000 });
    const { clock } = defaultEnvironment();
    const due = vi.fn<() => void>();
    const cancelled = vi.fn<() => void>();

    clock.schedule(due, 100);
    clock.schedule(cancelled, 100)();
    vi.advanceTimersByTime(100);

    expect(clock.now()).toBe(1_100);
    expect(due).toHaveBeenCalledOnce();
    expect(cancelled).not.toHaveBeenCalled();
  });

  it('uses Math.random and no page outside a browser', () => {
    const environment = defaultEnvironment();

    expect(environment.random).toBe(Math.random);
    expect(environment.document).toBeUndefined();
    expect(environment.window).toBeUndefined();
  });

  it('listens to the page and window of a browser', () => {
    const document = new EventTarget();
    const window = new EventTarget();
    vi.stubGlobal('document', document);
    vi.stubGlobal('window', window);

    const environment = defaultEnvironment();

    expect(environment.document).toBe(document);
    expect(environment.window).toBe(window);
  });
});
