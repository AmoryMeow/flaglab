import { vi } from 'vitest';

export type LogLine = Record<string, unknown>;

export function captureLogs(): { lines: () => LogLine[]; text: () => string; restore: () => void } {
  const chunks: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  });
  const text = (): string => chunks.join('');
  return {
    text,
    lines: () =>
      text()
        .split('\n')
        .filter((line) => line.startsWith('{'))
        .map((line): LogLine => JSON.parse(line)),
    restore: () => {
      spy.mockRestore();
    },
  };
}
