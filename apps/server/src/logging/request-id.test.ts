import { describe, expect, it } from 'vitest';
import { requestIdFrom } from '#src/logging/request-id.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('requestIdFrom', () => {
  it.each(['abc-123', 'trace.id_7', 'a'.repeat(128)])('keeps a valid incoming ID: %s', (id) => {
    expect(requestIdFrom(id)).toBe(id);
  });

  it.each([
    ['no header', undefined],
    ['an empty header', ''],
    ['spaces', 'abc 123'],
    ['a line break', 'abc\n{"level":"fatal"}'],
    ['more than 128 characters', 'a'.repeat(129)],
    ['a repeated header', ['abc', 'def']],
  ])('generates an ID for %s', (_label, header) => {
    expect(requestIdFrom(header)).toMatch(UUID);
  });
});
