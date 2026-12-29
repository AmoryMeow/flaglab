import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { EventStreamParser, type ServerSentEvent } from '#src/event-stream-parser.js';

const encoder = new TextEncoder();
const SEED = 20261229;

function parse(chunks: readonly (string | Uint8Array)[]): ServerSentEvent[] {
  const events: ServerSentEvent[] = [];
  const parser = new EventStreamParser((event) => events.push(event));
  for (const chunk of chunks) {
    parser.push(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
  }
  return events;
}

const event = (data: string, type = 'message', id = ''): ServerSentEvent => ({ type, data, id });

describe('EventStreamParser', () => {
  it('reads the type, data and id of an event', () => {
    expect(parse(['event: config\nid: 7\ndata: {"revision":7}\n\n'])).toEqual([
      event('{"revision":7}', 'config', '7'),
    ]);
  });

  it.each([
    ['\\n', '\n'],
    ['\\r\\n', '\r\n'],
    ['\\r', '\r'],
  ])('accepts %s line endings', (_label, ending) => {
    const stream = ['data: one', '', 'data: two', '', ''].join(ending);
    expect(parse([stream])).toEqual([event('one'), event('two')]);
  });

  it('takes a \\r\\n split across chunks as one line ending', () => {
    expect(parse(['data: one\r', '\ndata: two\r', '\n\r', '\n'])).toEqual([event('one\ntwo')]);
  });

  it('joins data lines with \\n and keeps empty ones', () => {
    expect(parse(['data: one\ndata:\ndata: three\n\n'])).toEqual([event('one\n\nthree')]);
  });

  it('removes one space after the colon, and only one', () => {
    expect(parse(['data:  two spaces\ndata:none\n\n'])).toEqual([event(' two spaces\nnone')]);
  });

  it('ignores comments, unknown fields, retry and events without data', () => {
    expect(
      parse([': connected\n\n', 'retry: 10\nunknown: x\n\n', 'event: config\n\n', 'data: x\n\n']),
    ).toEqual([event('x')]);
  });

  it('treats a line without a colon as a field with an empty value', () => {
    expect(parse(['data\ndata\n\n'])).toEqual([event('\n')]);
  });

  it('keeps the last id for later events, and ignores an id with U+0000', () => {
    expect(parse(['id: 1\ndata: a\n\n', 'data: b\n\n', 'id: 2\u0000\ndata: c\n\n'])).toEqual([
      event('a', 'message', '1'),
      event('b', 'message', '1'),
      event('c', 'message', '1'),
    ]);
  });

  it('strips a byte order mark at the start of the stream, even split across chunks', () => {
    const bytes = encoder.encode('\uFEFFdata: x\n\n');
    expect(parse([bytes.slice(0, 1), bytes.slice(1, 2), bytes.slice(2)])).toEqual([event('x')]);
  });

  it('decodes a character split across chunks', () => {
    const bytes = encoder.encode('data: 🚩\n\n');
    expect(parse([bytes.slice(0, 8), bytes.slice(8)])).toEqual([event('🚩')]);
  });

  it('drops an event the stream ends before', () => {
    expect(parse(['data: done\n\ndata: cut off\n'])).toEqual([event('done')]);
  });
});

// Field values hold no line breaks and, for id, no U+0000; data and types may hold any other
// character, including ones that take four bytes in UTF-8.
const text = fc.string({ unit: 'binary', maxLength: 12 }).map((value) =>
  value
    .split('')
    .filter((char) => char !== '\r' && char !== '\n' && char !== '\0')
    .join(''),
);

const generatedEvent = fc.record({
  type: text.filter((value) => value !== ''),
  data: fc.array(text, { minLength: 1, maxLength: 3 }),
  id: fc.option(text, { nil: undefined }),
  comment: fc.option(text, { nil: undefined }),
});

type Generated = typeof generatedEvent extends fc.Arbitrary<infer T> ? T : never;

function serialise(events: readonly Generated[], endings: readonly string[]): string {
  let index = 0;
  let previous = '';
  // A \n right after a \r would join it into one \r\n and swallow a line.
  const end = (): string => {
    const ending = endings[index++ % endings.length] ?? '\n';
    previous = previous === '\r' && ending === '\n' ? '\r\n' : ending;
    return previous;
  };
  return events
    .map(({ type, data, id, comment }) => {
      const lines = [
        ...(comment === undefined ? [] : [`:${comment}`]),
        `event: ${type}`,
        ...(id === undefined ? [] : [`id: ${id}`]),
        ...data.map((line) => `data: ${line}`),
      ];
      return lines.map((line) => line + end()).join('') + end();
    })
    .join('');
}

function expected(events: readonly Generated[]): ServerSentEvent[] {
  let id = '';
  return events.map((generated) => {
    id = generated.id ?? id;
    return { type: generated.type, data: generated.data.join('\n'), id };
  });
}

// Cuts the bytes at the given positions, so a cut may fall inside a character or a \r\n.
function split(bytes: Uint8Array, cuts: readonly number[]): Uint8Array[] {
  const positions = [...new Set(cuts.map((cut) => cut % (bytes.length + 1)))].toSorted(
    (a, b) => a - b,
  );
  const chunks: Uint8Array[] = [];
  let start = 0;
  for (const position of positions) {
    chunks.push(bytes.slice(start, position));
    start = position;
  }
  chunks.push(bytes.slice(start));
  return chunks;
}

describe('EventStreamParser with generated streams', () => {
  it('parses a stream split into random chunks like the whole stream', () => {
    fc.assert(
      fc.property(
        fc.array(generatedEvent, { maxLength: 6 }),
        fc.array(fc.constantFrom('\n', '\r\n', '\r'), { minLength: 1, maxLength: 4 }),
        fc.boolean(),
        fc.array(fc.nat(), { maxLength: 20 }),
        (events, endings, bom, cuts) => {
          const bytes = encoder.encode((bom ? '\uFEFF' : '') + serialise(events, endings));
          expect(parse(split(bytes, cuts))).toEqual(expected(events));
          expect(parse([bytes])).toEqual(expected(events));
        },
      ),
      { seed: SEED, numRuns: 500 },
    );
  });
});
