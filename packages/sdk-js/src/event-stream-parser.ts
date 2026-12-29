/** One event of a `text/event-stream`. */
export type ServerSentEvent = {
  /** The `event` field, or `message` when the event has none. */
  readonly type: string;
  /** The `data` lines, joined with `\n`. */
  readonly data: string;
  /** The last `id` the stream set, which carries over to later events. */
  readonly id: string;
};

/**
 * Reads a `text/event-stream` in the chunks it arrives in, as the HTML standard describes for
 * `EventSource`, which SDKs cannot use because it sends no `Authorization` header (ADR 0008).
 * `retry` is ignored: the client decides when to reconnect.
 */
export class EventStreamParser {
  // Without ignoreBOM, the decoder drops a byte order mark at the start of the stream.
  private readonly decoder = new TextDecoder('utf-8');
  private pending = '';
  private afterCarriageReturn = false;
  private type = '';
  private data: string[] = [];
  private id = '';

  constructor(private readonly onEvent: (event: ServerSentEvent) => void) {}

  /** Parses the next bytes; a character or a line split across chunks waits for the rest. */
  push(chunk: Uint8Array): void {
    this.read(this.decoder.decode(chunk, { stream: true }));
  }

  private read(text: string): void {
    let start = 0;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      // A \r\n split across chunks is one line ending, not two.
      if (this.afterCarriageReturn) {
        this.afterCarriageReturn = false;
        if (char === '\n') {
          start = index + 1;
          continue;
        }
      }
      if (char === '\r' || char === '\n') {
        this.line(this.pending + text.slice(start, index));
        this.pending = '';
        start = index + 1;
        this.afterCarriageReturn = char === '\r';
      }
    }
    this.pending += text.slice(start);
  }

  private line(line: string): void {
    if (line === '') {
      this.dispatch();
      return;
    }
    if (line.startsWith(':')) {
      return;
    }
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) {
      value = value.slice(1);
    }
    if (field === 'event') {
      this.type = value;
    } else if (field === 'data') {
      this.data.push(value);
    } else if (field === 'id' && !value.includes('\0')) {
      this.id = value;
    }
  }

  private dispatch(): void {
    const { type, data } = this;
    this.type = '';
    this.data = [];
    if (data.length > 0) {
      this.onEvent({ type: type === '' ? 'message' : type, data: data.join('\n'), id: this.id });
    }
  }
}
