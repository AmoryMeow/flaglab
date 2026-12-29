/** One server-sent event, or a comment line. */
export type SseEvent = { comment: string } | { type: string; id: string | undefined; data: string };

export type SseClient = {
  readonly response: Response;
  /** The next event or comment; fails after `timeoutMs`. */
  next: (timeoutMs?: number) => Promise<SseEvent>;
  /** The next `config` event's data, parsed, skipping comments. */
  nextConfig: (timeoutMs?: number) => Promise<unknown>;
  /** Resolves when the server ends the stream. */
  ended: Promise<void>;
  close: () => void;
};

function parseBlock(block: string): SseEvent | undefined {
  const lines = block.split('\n');
  const comment = lines.find((line) => line.startsWith(':'));
  if (comment !== undefined && lines.every((line) => line.startsWith(':'))) {
    return { comment: comment.slice(1).trimStart() };
  }
  const field = (name: string): string[] =>
    lines.filter((line) => line.startsWith(`${name}:`)).map((line) => line.slice(name.length + 2));
  const data = field('data');
  if (data.length === 0) {
    return undefined;
  }
  return { type: field('event')[0] ?? 'message', id: field('id')[0], data: data.join('\n') };
}

// Reads a stream like the SDKs do: over fetch with an Authorization header, not EventSource.
export async function openSse(url: string, headers: Record<string, string>): Promise<SseClient> {
  const abort = new AbortController();
  const response = await fetch(url, { headers, signal: abort.signal });
  const queue: SseEvent[] = [];
  const waiting: (() => void)[] = [];
  let done = false;

  const ended = (async () => {
    if (response.body === null) {
      return;
    }
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let end = buffer.indexOf('\n\n');
        while (end >= 0) {
          const event = parseBlock(buffer.slice(0, end).replace(/^\n+/, ''));
          buffer = buffer.slice(end + 2);
          if (event !== undefined) {
            queue.push(event);
            waiting.splice(0).forEach((wake) => {
              wake();
            });
          }
          end = buffer.indexOf('\n\n');
        }
      }
    } catch {
      // Closed by the test.
    } finally {
      done = true;
      waiting.splice(0).forEach((wake) => {
        wake();
      });
    }
  })();

  async function next(timeoutMs = 10_000): Promise<SseEvent> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const event = queue.shift();
      if (event !== undefined) {
        return event;
      }
      if (done) {
        throw new Error('The stream ended');
      }
      const left = deadline - Date.now();
      if (left <= 0) {
        throw new Error('No event arrived in time');
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        waiting.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  async function nextConfig(timeoutMs = 10_000): Promise<unknown> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const event = await next(Math.max(deadline - Date.now(), 1));
      if ('type' in event && event.type === 'config') {
        const config: unknown = JSON.parse(event.data);
        return config;
      }
    }
  }

  return {
    response,
    next,
    nextConfig,
    ended,
    close: () => {
      abort.abort();
    },
  };
}
