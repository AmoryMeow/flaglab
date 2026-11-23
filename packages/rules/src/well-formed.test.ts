import { describe, expect, it } from 'vitest';
import type { FlagConfig } from '#src/index.js';
import { findVariant, selectSplit } from '#src/evaluate.js';
import { isWellFormed } from '#src/well-formed.js';

const flag = {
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
      condition: [
        { attribute: 'country', operator: 'in', value: ['DE', 'FR'] },
        { attribute: 'age', operator: 'gte', value: 18 },
        { attribute: 'roles', operator: 'hasAny', value: ['beta'] },
        { attribute: 'roles', operator: 'has', value: 'beta' },
        { attribute: 'email', operator: 'contains', value: '@' },
        { attribute: 'plan', operator: 'equals', value: true },
        { attribute: 'age', operator: 'notIn', value: [1, 2] },
        { attribute: 'trial', operator: 'notExists' },
      ],
      outcome: { kind: 'variant', variant: 'on' },
    },
  ],
  defaultOutcome: {
    kind: 'rollout',
    bucketingKey: 'userId',
    salt: 'experiment-7',
    splits: [
      { variant: 'on', weight: 1000 },
      { variant: 'off', weight: 9000 },
    ],
  },
};

const stringFlag = {
  ...flag,
  type: 'string',
  variants: [
    { key: 'light', value: 'light' },
    { key: 'dark', value: 'dark' },
  ],
  offVariant: 'light',
  rules: [],
  defaultOutcome: { kind: 'variant', variant: 'dark' },
};

const withCheck = (check: unknown) => ({
  ...flag,
  rules: [{ ...flag.rules[0], condition: [check] }],
});
const withOutcome = (outcome: unknown) => ({ ...flag, defaultOutcome: outcome });
const withSplits = (splits: unknown) =>
  withOutcome({ kind: 'rollout', bucketingKey: 'userId', splits });

describe('isWellFormed accepts', () => {
  it.each([
    ['a boolean flag', flag],
    ['a string flag', stringFlag],
    ['a flag with no rules', { ...flag, rules: [] }],
    ['a condition with no checks', { ...flag, rules: [{ ...flag.rules[0], condition: [] }] }],
    ['unknown fields', { ...flag, futureField: 1 }],
  ])('%s', (_label, value) => {
    expect(isWellFormed(value)).toBe(true);
  });
});

describe('isWellFormed rejects', () => {
  it.each<[string, unknown]>([
    ['not an object', 'flag'],
    ['null', null],
    ['a key in the wrong format', { ...flag, key: 'New Checkout' }],
    ['a reserved key', { ...flag, key: 'constructor' }],
    ['a key over 64 characters', { ...flag, key: 'a'.repeat(65) }],
    ['an unknown type', { ...flag, type: 'json' }],
    ['an empty salt', { ...flag, salt: '' }],
    ['enabled that is not a boolean', { ...flag, enabled: 'yes' }],
    ['minFormatVersion 0', { ...flag, minFormatVersion: 0 }],
    ['minFormatVersion above the supported version', { ...flag, minFormatVersion: 2 }],
    ['variants that are not a list', { ...flag, variants: {} }],
    ['a variant that is not an object', { ...flag, variants: ['on', flag.variants[1]] }],
    [
      'a variant key in the wrong format',
      { ...flag, variants: [{ key: 'On', value: true }, flag.variants[1]] },
    ],
    [
      'a variant value of the wrong type',
      { ...flag, variants: [{ key: 'on', value: 'yes' }, flag.variants[1]] },
    ],
    [
      'a duplicate variant key',
      {
        ...stringFlag,
        variants: [
          { key: 'light', value: 'a' },
          { key: 'light', value: 'b' },
        ],
      },
    ],
    [
      'a duplicate variant value',
      {
        ...stringFlag,
        variants: [
          { key: 'a', value: 'x' },
          { key: 'b', value: 'x' },
        ],
      },
    ],
    [
      'a boolean flag with one variant',
      { ...flag, variants: [flag.variants[0]], offVariant: 'on' },
    ],
    ['a string flag with one variant', { ...stringFlag, variants: [stringFlag.variants[0]] }],
    ['an undeclared off variant', { ...flag, offVariant: 'maybe' }],
    ['rules that are not a list', { ...flag, rules: {} }],
    ['a rule that is not an object', { ...flag, rules: ['r1'] }],
    ['an empty rule id', { ...flag, rules: [{ ...flag.rules[0], id: '' }] }],
    ['a duplicate rule id', { ...flag, rules: [flag.rules[0], flag.rules[0]] }],
    ['a condition that is not a list', { ...flag, rules: [{ ...flag.rules[0], condition: {} }] }],
    ['a check that is not an object', withCheck('country')],
    [
      'an attribute name with a dot',
      withCheck({ attribute: 'address.country', operator: 'exists' }),
    ],
    ['an unknown operator', withCheck({ attribute: 'plan', operator: 'matches', value: 'pro' })],
    ['equals with a list', withCheck({ attribute: 'plan', operator: 'equals', value: ['pro'] })],
    [
      'equals with an infinite number',
      withCheck({ attribute: 'age', operator: 'equals', value: Infinity }),
    ],
    ['in with a mixed list', withCheck({ attribute: 'plan', operator: 'in', value: ['pro', 1] })],
    ['in with an empty list', withCheck({ attribute: 'plan', operator: 'in', value: [] })],
    [
      'contains with an empty string',
      withCheck({ attribute: 'email', operator: 'contains', value: '' }),
    ],
    ['a comparison with a string', withCheck({ attribute: 'age', operator: 'lt', value: '18' })],
    ['has with a list', withCheck({ attribute: 'roles', operator: 'has', value: ['beta'] })],
    ['hasAny with a number', withCheck({ attribute: 'roles', operator: 'hasAny', value: [1] })],
    ['an outcome that is not an object', withOutcome('on')],
    ['an unknown outcome kind', withOutcome({ kind: 'segment', variant: 'on' })],
    ['an undeclared fixed variant', withOutcome({ kind: 'variant', variant: 'maybe' })],
    ['an unknown bucketing key', withOutcome({ ...flag.defaultOutcome, bucketingKey: 'email' })],
    ['an empty rollout salt', withOutcome({ ...flag.defaultOutcome, salt: '' })],
    ['splits that are not a list', withSplits({})],
    ['no splits', withSplits([])],
    ['a split that is not an object', withSplits(['on'])],
    ['an undeclared split variant', withSplits([{ variant: 'maybe', weight: 10_000 }])],
    [
      'a variant listed twice',
      withSplits([
        { variant: 'on', weight: 5000 },
        { variant: 'on', weight: 5000 },
      ]),
    ],
    [
      'a weight that is not an integer',
      withSplits([
        { variant: 'on', weight: 0.5 },
        { variant: 'off', weight: 9999.5 },
      ]),
    ],
    [
      'weights that do not sum to 10000',
      withSplits([
        { variant: 'on', weight: 1000 },
        { variant: 'off', weight: 1000 },
      ]),
    ],
    [
      'an undeclared variant in a rule',
      { ...flag, rules: [{ ...flag.rules[0], outcome: { kind: 'variant', variant: 'maybe' } }] },
    ],
  ])('%s', (_label, value) => {
    expect(isWellFormed(value)).toBe(false);
  });
});

describe('guards behind isWellFormed', () => {
  it('findVariant throws for an undeclared variant', () => {
    const typed: FlagConfig = JSON.parse(JSON.stringify(flag));
    expect(() => findVariant(typed, 'maybe')).toThrow('Variant maybe is not declared');
  });

  it('selectSplit throws when the weights do not cover the bucket', () => {
    expect(() => selectSplit([{ variant: 'on', weight: 10 }], 9999)).toThrow(
      'Weights do not cover the bucket',
    );
  });
});
