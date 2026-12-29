import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { Configuration } from '#src/configuration.js';

const config = (revision: number, formatVersion = 1) => ({ formatVersion, revision, flags: {} });

let warn: Mock<typeof console.warn>;
let error: Mock<typeof console.error>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Configuration', () => {
  it('applies only a configuration with a newer revision', () => {
    const configuration = new Configuration();
    const first = config(0);

    expect(configuration.apply(first)).toBe('applied');
    expect(configuration.apply(config(0))).toBe('current');
    expect(configuration.current).toStrictEqual(first);
    expect(configuration.apply(config(1))).toBe('applied');
    expect(configuration.apply(config(0))).toBe('current');
    expect(configuration.current?.formatVersion).toBe(1);
  });

  it('keeps the last configuration it understood over one in a newer format', () => {
    const configuration = new Configuration();
    const understood = config(1);
    configuration.apply(understood);

    expect(configuration.apply(config(2, 2))).toBe('refused');
    expect(configuration.current).toStrictEqual(understood);
  });

  it('warns once per newer format version', () => {
    const configuration = new Configuration();

    configuration.apply(config(1, 2));
    configuration.apply(config(2, 2));
    configuration.apply(config(3, 3));

    expect(warn.mock.calls).toStrictEqual([
      [
        'Flaglab: ignored a configuration in format version 2, newer than 1, the newest this SDK reads; update the SDK.',
      ],
      [
        'Flaglab: ignored a configuration in format version 3, newer than 1, the newest this SDK reads; update the SDK.',
      ],
    ]);
  });

  it.each([
    ['not an object', 'config'],
    ['without a revision', { formatVersion: 1, flags: {} }],
    ['with a negative revision', config(-1)],
    ['with a flag without minFormatVersion', { formatVersion: 1, revision: 1, flags: { a: {} } }],
  ])('does not apply a configuration %s', (_name, input) => {
    const configuration = new Configuration();

    expect(configuration.apply(input)).toBe('refused');
    expect(configuration.current).toBeUndefined();
    expect(error).toHaveBeenCalledWith('Flaglab: ignored a configuration that is not valid.');
  });
});
