import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Context, EnvironmentConfig, FlagConfig } from '#src/index.js';
import { bucket, evaluate, evaluateFlag } from '#src/index.js';

const flag: FlagConfig = {
  minFormatVersion: 1,
  key: 'new-checkout',
  type: 'boolean',
  variants: [
    { key: 'on', value: true },
    { key: 'off', value: false },
  ],
  offVariant: 'off',
  salt: 'a1b2c3',
  enabled: true,
  rules: [
    {
      id: 'r1',
      condition: [{ attribute: 'country', operator: 'equals', value: 'DE' }],
      outcome: { kind: 'variant', variant: 'on' },
    },
  ],
  defaultOutcome: {
    kind: 'rollout',
    bucketingKey: 'userId',
    splits: [
      { variant: 'on', weight: 1000 },
      { variant: 'off', weight: 9000 },
    ],
  },
};

const configOf = (flags: Record<string, unknown>, formatVersion = 1): EnvironmentConfig =>
  JSON.parse(JSON.stringify({ formatVersion, flags }));

const config = configOf({ 'new-checkout': flag });
const on = { key: 'on', value: true };
const off = { key: 'off', value: false };

const rollout = (salt?: string): EnvironmentConfig =>
  configOf({
    'new-checkout': {
      ...flag,
      rules: [],
      defaultOutcome: { ...flag.defaultOutcome, ...(salt === undefined ? {} : { salt }) },
    },
  });

const weights = fc
  .array(fc.integer({ min: 0, max: 10_000 }), { minLength: 2, maxLength: 5 })
  .map((raw) => {
    const total = raw.reduce((sum, weight) => sum + weight, 0) || 1;
    const scaled = raw.map((weight) => Math.floor((weight * 10_000) / total));
    scaled[0] = (scaled[0] ?? 0) + 10_000 - scaled.reduce((sum, weight) => sum + weight, 0);
    return scaled;
  });

const multivariate = (splitWeights: readonly number[]): FlagConfig => ({
  ...flag,
  type: 'string',
  variants: splitWeights.map((_weight, index) => ({
    key: `v${String(index)}`,
    value: `v${String(index)}`,
  })),
  offVariant: 'v0',
  rules: [],
  defaultOutcome: {
    kind: 'rollout',
    bucketingKey: 'userId',
    splits: splitWeights.map((weight, index) => ({ variant: `v${String(index)}`, weight })),
  },
});

describe('reasons', () => {
  it('RULE_MATCH with the rule id', () => {
    expect(evaluate(config, 'new-checkout', { country: 'DE' })).toEqual({
      reason: 'RULE_MATCH',
      variant: on,
      ruleId: 'r1',
    });
  });

  it('NO_RULE_MATCH with the bucket of the default rollout (the example of ADR 0002)', () => {
    expect(evaluate(config, 'new-checkout', { userId: 'u_123' })).toEqual({
      reason: 'NO_RULE_MATCH',
      variant: off,
      bucket: 8283,
    });
  });

  it('MISSING_BUCKETING_KEY serves the off variant', () => {
    expect(evaluate(config, 'new-checkout', {})).toEqual({
      reason: 'MISSING_BUCKETING_KEY',
      variant: off,
    });
  });

  it('FLAG_DISABLED serves the off variant', () => {
    const disabled = configOf({ 'new-checkout': { ...flag, enabled: false } });
    expect(evaluate(disabled, 'new-checkout', { country: 'DE' })).toEqual({
      reason: 'FLAG_DISABLED',
      variant: off,
    });
  });

  it('FLAG_NOT_FOUND, also for names of Object.prototype members', () => {
    for (const key of ['missing', 'constructor', 'toString', '__proto__']) {
      expect(evaluate(config, key, {})).toEqual({ reason: 'FLAG_NOT_FOUND' });
    }
  });

  it('UNSUPPORTED_FLAG_FORMAT for a flag from a newer format version', () => {
    expect(
      evaluate(
        configOf({ 'new-checkout': { minFormatVersion: 2, type: 'json' } }),
        'new-checkout',
        {},
      ),
    ).toEqual({
      reason: 'UNSUPPORTED_FLAG_FORMAT',
    });
  });

  it('UNSUPPORTED_FORMAT_VERSION for a configuration from a newer format version', () => {
    expect(evaluate(configOf({}, 2), 'new-checkout', {})).toEqual({
      reason: 'UNSUPPORTED_FORMAT_VERSION',
    });
  });

  it('MALFORMED_FLAG for every context, even one that matches a valid rule', () => {
    const broken = configOf({ 'new-checkout': { ...flag, offVariant: 'maybe' } });
    expect(evaluate(broken, 'new-checkout', { country: 'DE' })).toEqual({
      reason: 'MALFORMED_FLAG',
    });
    expect(evaluate(broken, 'new-checkout', {})).toEqual({ reason: 'MALFORMED_FLAG' });
  });

  it('MALFORMED_FLAG for a key whose value is undefined', () => {
    const withUndefined: EnvironmentConfig = Object.assign(configOf({}), {
      flags: { 'new-checkout': undefined },
    });
    expect(evaluate(withUndefined, 'new-checkout', {})).toEqual({ reason: 'MALFORMED_FLAG' });
  });

  it('MALFORMED_FLAG for a flag whose key differs from its key in flags (ADR 0004)', () => {
    const renamed = configOf({ checkout: flag });
    expect(evaluate(renamed, 'checkout', { country: 'DE' })).toEqual({ reason: 'MALFORMED_FLAG' });
    expect(evaluate(configOf({ 'New-Checkout': flag }), 'New-Checkout', {})).toEqual({
      reason: 'MALFORMED_FLAG',
    });
  });
});

describe('the served variant', () => {
  it('holds only the key and the value, whatever else the variant carries', () => {
    const variants = [{ key: 'on', value: true, note: 'x' }, flag.variants[1]];
    const extra = configOf({ 'new-checkout': { ...flag, variants } });
    expect(evaluate(extra, 'new-checkout', { country: 'DE' })).toStrictEqual({
      reason: 'RULE_MATCH',
      variant: on,
      ruleId: 'r1',
    });
  });
});

describe('order of checks', () => {
  it('formatVersion comes before the flag key', () => {
    expect(evaluate(configOf({}, 2), 'missing', {})).toEqual({
      reason: 'UNSUPPORTED_FORMAT_VERSION',
    });
  });

  it('minFormatVersion comes before malformed and disabled', () => {
    expect(
      evaluate(
        configOf({ 'new-checkout': { ...flag, minFormatVersion: 2, enabled: false, salt: '' } }),
        'new-checkout',
        {},
      ),
    ).toEqual({
      reason: 'UNSUPPORTED_FLAG_FORMAT',
    });
  });

  it('a minFormatVersion that is not an integer from 1 is malformed on either side of the supported version (ADR 0005)', () => {
    for (const minFormatVersion of [0.5, 1.5, 2.5, 0, -1]) {
      const invalid = configOf({ 'new-checkout': { ...flag, minFormatVersion } });
      expect(evaluate(invalid, 'new-checkout', {})).toEqual({ reason: 'MALFORMED_FLAG' });
    }
  });

  it('minFormatVersion comes before the key check', () => {
    const newer = configOf({ checkout: { ...flag, minFormatVersion: 2 } });
    expect(evaluate(newer, 'checkout', {})).toEqual({ reason: 'UNSUPPORTED_FLAG_FORMAT' });
  });

  it('malformed comes before disabled', () => {
    expect(
      evaluate(
        configOf({ 'new-checkout': { ...flag, enabled: false, salt: '' } }),
        'new-checkout',
        {},
      ),
    ).toEqual({
      reason: 'MALFORMED_FLAG',
    });
  });

  it('rules are tried in order and the first match wins', () => {
    const twoRules = configOf({
      'new-checkout': {
        ...flag,
        rules: [
          { id: 'first', condition: [], outcome: { kind: 'variant', variant: 'off' } },
          { id: 'second', condition: [], outcome: { kind: 'variant', variant: 'on' } },
        ],
      },
    });
    expect(evaluate(twoRules, 'new-checkout', {})).toMatchObject({
      reason: 'RULE_MATCH',
      ruleId: 'first',
    });
  });

  it('a matched rule without its bucketing key ends evaluation', () => {
    const rolloutFirst = configOf({
      'new-checkout': {
        ...flag,
        rules: [
          {
            id: 'rollout',
            condition: [],
            outcome: { ...flag.defaultOutcome, bucketingKey: 'accountId' },
          },
          { id: 'fallback', condition: [], outcome: { kind: 'variant', variant: 'on' } },
        ],
      },
    });
    expect(evaluate(rolloutFirst, 'new-checkout', {})).toEqual({
      reason: 'MISSING_BUCKETING_KEY',
      variant: off,
      ruleId: 'rollout',
    });
  });
});

describe('bucketing', () => {
  it('the rollout salt takes precedence over the flag salt', () => {
    expect(evaluate(rollout('experiment-7'), 'new-checkout', { userId: 'u_123' })).toMatchObject({
      bucket: bucket('experiment-7', 'u_123'),
    });
    expect(evaluate(rollout(), 'new-checkout', { userId: 'u_123' })).toMatchObject({
      bucket: bucket('a1b2c3', 'u_123'),
    });
  });

  it.each([
    ['a number', 42],
    ['an empty string', ''],
    ['null', null],
  ])('a bucketing key that is %s is missing', (_label, userId) => {
    const context: Context = JSON.parse(JSON.stringify({ userId }));
    expect(evaluate(rollout(), 'new-checkout', context)).toEqual({
      reason: 'MISSING_BUCKETING_KEY',
      variant: off,
    });
  });

  it('a bucketing key of spaces only is bucketed as it is', () => {
    expect(evaluate(rollout(), 'new-checkout', { userId: '   ' })).toMatchObject({
      bucket: bucket('a1b2c3', '   '),
    });
  });
});

describe('evaluateFlag', () => {
  it('evaluates a flag outside any configuration, such as a draft', () => {
    expect(evaluateFlag(flag, { country: 'DE' })).toEqual({
      reason: 'RULE_MATCH',
      variant: on,
      ruleId: 'r1',
    });
  });

  it('caches the check of a flag object', () => {
    const draft: FlagConfig = JSON.parse(JSON.stringify({ ...flag, salt: '' }));
    expect(evaluateFlag(draft, {})).toEqual({ reason: 'MALFORMED_FLAG' });
    Object.assign(draft, { salt: 'fixed' });
    expect(evaluateFlag(draft, {})).toEqual({ reason: 'MALFORMED_FLAG' });
  });
});

const SEED = 20261123;

describe('properties', () => {
  it('never throws, for any flag and any context', () => {
    fc.assert(
      fc.property(fc.anything(), fc.anything(), (anyFlag, anyContext) => {
        const loose: EnvironmentConfig = JSON.parse(
          JSON.stringify({ formatVersion: 1, flags: {} }),
        );
        Object.assign(loose.flags, { 'new-checkout': anyFlag });
        const context: Context = Object.assign(Object.create(null), anyContext);
        expect(() => evaluate(loose, 'new-checkout', context)).not.toThrow();
        expect(() => evaluate(config, 'new-checkout', context)).not.toThrow();
      }),
      { seed: SEED },
    );
  });

  it('raising one weight while no other increases never moves a subject out of that variant', () => {
    fc.assert(
      fc.property(weights, fc.nat(), fc.nat(), fc.string(), (before, pick, extra, userId) => {
        const target = pick % before.length;
        const after = [...before];
        let moved = 0;
        for (let i = 0; i < after.length && moved < extra % 10_000; i++) {
          if (i === target) continue;
          const take = Math.min(after[i] ?? 0, (extra % 10_000) - moved);
          after[i] = (after[i] ?? 0) - take;
          moved += take;
        }
        after[target] = (after[target] ?? 0) + moved;
        const context = { userId: `u${userId}` };
        const first = evaluateFlag(multivariate(before), context);
        const second = evaluateFlag(multivariate(after), context);
        const wasTarget = 'variant' in first && first.variant.key === `v${String(target)}`;
        const isTarget = 'variant' in second && second.variant.key === `v${String(target)}`;
        expect(!wasTarget || isTarget).toBe(true);
      }),
      { seed: SEED, numRuns: 500 },
    );
  });

  it('serves only declared variants and is deterministic', () => {
    fc.assert(
      fc.property(weights, fc.string(), (splitWeights, userId) => {
        const subject = multivariate(splitWeights);
        const result = evaluateFlag(subject, { userId: `u${userId}` });
        const declared = subject.variants.map((variant) => variant.key);
        expect('variant' in result && declared.includes(result.variant.key)).toBe(true);
        expect(evaluateFlag(subject, { userId: `u${userId}` })).toEqual(result);
      }),
      { seed: SEED },
    );
  });
});
