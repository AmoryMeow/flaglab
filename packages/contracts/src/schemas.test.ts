import { describe, expect, it } from 'vitest';
import {
  environmentConfigSchema,
  flagConfigSchema,
  FORMAT_VERSION,
  sdkConfigSchema,
} from '#src/index.js';

import {
  config,
  isConfiguration,
  rejected,
  stringFlag,
  validFlag,
  withCheck,
  withSplits,
} from '#src/flag-cases.test-data.js';

describe('valid configurations', () => {
  it('accepts boolean and string flags', () => {
    expect(
      environmentConfigSchema.safeParse(config({ 'new-checkout': validFlag, theme: stringFlag }))
        .success,
    ).toBe(true);
  });

  it('accepts a condition with no checks and a flag with no rules', () => {
    expect(flagConfigSchema.safeParse(withCheck(undefined)).success).toBe(false);
    expect(
      flagConfigSchema.safeParse({
        ...validFlag,
        rules: [{ ...validFlag.rules[0], condition: [] }],
      }).success,
    ).toBe(true);
    expect(flagConfigSchema.safeParse({ ...validFlag, rules: [] }).success).toBe(true);
  });

  it('accepts a boolean flag whose off variant is true, and a weight of 0', () => {
    expect(flagConfigSchema.safeParse({ ...validFlag, offVariant: 'on' }).success).toBe(true);
    expect(
      flagConfigSchema.safeParse(
        withSplits([
          { variant: 'on', weight: 0 },
          { variant: 'off', weight: 10000 },
        ]),
      ).success,
    ).toBe(true);
  });

  it('drops unknown fields instead of rejecting them', () => {
    const parsed = environmentConfigSchema.parse({
      ...config({ 'new-checkout': { ...validFlag, futureField: 1 } }),
      generatedAt: 'now',
    });
    expect(parsed).not.toHaveProperty('generatedAt');
    expect(parsed.flags['new-checkout']).not.toHaveProperty('futureField');
  });
});

describe('unsupported flags', () => {
  it('accepts a flag from a newer format version, checking only minFormatVersion', () => {
    const newer = { minFormatVersion: FORMAT_VERSION + 1, type: 'json', key: 'other' };
    const parsed = environmentConfigSchema.parse(config({ a: newer, 'new-checkout': validFlag }));
    expect(parsed.flags['a']).toEqual({ minFormatVersion: FORMAT_VERSION + 1 });
    expect(parsed.flags['new-checkout']).toHaveProperty('type', 'boolean');
  });

  it('does not treat a full flag of the current version as unsupported', () => {
    expect(flagConfigSchema.safeParse({ ...validFlag, minFormatVersion: 2 }).success).toBe(false);
  });
});

describe('invalid configurations are rejected', () => {
  it.each(rejected)('%s', (_name, value) => {
    const schema = isConfiguration(value) ? environmentConfigSchema : flagConfigSchema;
    expect(schema.safeParse(value).success).toBe(false);
  });
});

describe('the SDK payload', () => {
  const payload = { ...config({ 'new-checkout': validFlag }), revision: 4 };

  it('is a configuration with the environment revision', () => {
    expect(sdkConfigSchema.parse(payload)).toEqual(payload);
    expect(sdkConfigSchema.safeParse({ ...payload, revision: 0, flags: {} }).success).toBe(true);
  });

  it.each([
    ['without a revision', config({ 'new-checkout': validFlag })],
    ['with a revision below 0', { ...payload, revision: -1 }],
    ['with a flag under another key', { ...payload, flags: { other: validFlag } }],
  ])('refuses a payload %s', (_label, input) => {
    expect(sdkConfigSchema.safeParse(input).success).toBe(false);
  });
});
