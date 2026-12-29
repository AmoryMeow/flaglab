import type { EnvironmentConfig, UnsupportedFlagConfig } from '@flaglab/rules';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Envelope } from '#src/envelope.js';
import { parseEnvelope } from '#src/envelope.js';
import { FORMAT_VERSION } from '#src/format-version.js';

const flag = { minFormatVersion: 1, type: 'boolean', variants: [], rules: [] };

describe('parseEnvelope', () => {
  it('accepts a supported configuration and keeps every flag field for evaluation', () => {
    const result = parseEnvelope({ formatVersion: 1, flags: { a: flag } });
    expect(result).toEqual({
      kind: 'supported',
      envelope: { formatVersion: 1, flags: { a: flag } },
    });
  });

  it('returns the revision of an SDK payload', () => {
    expect(parseEnvelope({ formatVersion: 1, revision: 0, flags: {} })).toEqual({
      kind: 'supported',
      envelope: { formatVersion: 1, revision: 0, flags: {} },
    });
  });

  it('accepts a flag from a newer format version inside a supported envelope', () => {
    const newer = { minFormatVersion: FORMAT_VERSION + 1, anything: true };
    expect(parseEnvelope({ formatVersion: 1, flags: { a: newer } })).toMatchObject({
      kind: 'supported',
    });
  });

  it('reports a newer format without validating anything else', () => {
    expect(parseEnvelope({ formatVersion: FORMAT_VERSION + 1, flags: 'not an object' })).toEqual({
      kind: 'newerFormat',
      formatVersion: FORMAT_VERSION + 1,
    });
  });

  it.each([
    ['not an object', 'config'],
    ['no formatVersion', { flags: {} }],
    ['formatVersion below 1', { formatVersion: 0, flags: {} }],
    ['formatVersion not an integer', { formatVersion: 1.5, flags: {} }],
    ['flags missing', { formatVersion: 1 }],
    ['flags not an object', { formatVersion: 1, flags: [] }],
    ['a flag without minFormatVersion', { formatVersion: 1, flags: { a: { type: 'boolean' } } }],
    [
      'a flag with minFormatVersion below 1',
      { formatVersion: 1, flags: { a: { minFormatVersion: 0 } } },
    ],
    ['a revision below 0', { formatVersion: 1, revision: -1, flags: {} }],
    ['a revision that is not an integer', { formatVersion: 1, revision: 1.5, flags: {} }],
    ['a revision above the safe integers', { formatVersion: 1, revision: 2 ** 53, flags: {} }],
    ['a revision that is not a number', { formatVersion: 1, revision: '3', flags: {} }],
    ['a revision that is null', { formatVersion: 1, revision: null, flags: {} }],
  ])('reports %s as invalid', (_name, input) => {
    expect(parseEnvelope(input)).toEqual({ kind: 'invalid' });
  });
});

describe('the envelope type', () => {
  it('matches the environment configuration type in rules', () => {
    expectTypeOf<Envelope['formatVersion']>().toEqualTypeOf<EnvironmentConfig['formatVersion']>();
    expectTypeOf<Envelope['flags'][string]>().toEqualTypeOf<UnsupportedFlagConfig>();
    // The SDK payload adds the revision to the configuration.
    expectTypeOf<Exclude<keyof Envelope, 'revision'>>().toEqualTypeOf<keyof EnvironmentConfig>();
    // Every valid configuration is a valid envelope.
    expectTypeOf<EnvironmentConfig>().toExtend<Envelope>();
  });
});
