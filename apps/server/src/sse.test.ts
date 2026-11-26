import { Controller, type MessageEvent, Module, Sse } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Observable, Subject } from 'rxjs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createTestApp } from '#src/testing/create-test-app.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { stubTestEnv } from '#src/testing/test-env.js';

const events = new Subject<MessageEvent>();

@Controller('test')
class EventsController {
  @Sse('events')
  stream(): Observable<MessageEvent> {
    return events.asObservable();
  }
}

@Module({ controllers: [EventsController] })
class EventsModule {}

let app: NestExpressApplication | undefined;
let base: string;
let logs: ReturnType<typeof captureLogs>;

beforeAll(async () => {
  stubTestEnv();
  logs = captureLogs();
  app = await createTestApp({ modules: [EventsModule] });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

const decoder = new TextDecoder();

// Reads until the text holds the expected piece, so it fails on a stream that ends first.
async function readUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  piece: string,
): Promise<string> {
  let text = '';
  while (!text.includes(piece)) {
    const chunk = await reader.read();
    if (chunk.done) {
      throw new Error('The stream ended before: ' + piece);
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  return text;
}

it('streams the first event before the stream ends', async () => {
  const response = await fetch(`${base}/api/v1/test/events`);

  expect(response.headers.get('content-type')).toMatch(/^text\/event-stream/);

  const body = response.body;
  if (body === null) {
    throw new Error('The event stream has no body');
  }
  const reader = body.getReader();
  events.next({ data: { n: 1 } });

  expect(await readUntil(reader, '\n\n')).toContain('data: {"n":1}');

  events.complete();

  expect(await reader.read()).toMatchObject({ done: true });
});
