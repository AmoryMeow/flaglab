import { describe, expect, it } from 'vitest';
import type { EnvironmentState, FlagDefinition } from '#src/index.js';
import { FORMAT_VERSION, minFormatVersion } from '#src/index.js';

const flag: FlagDefinition = {
  key: 'new-checkout',
  type: 'boolean',
  variants: [
    { key: 'on', value: true },
    { key: 'off', value: false },
  ],
  offVariant: 'off',
  salt: 'a1b2c3',
};

const everyOperator: EnvironmentState = {
  enabled: true,
  rules: [
    {
      id: 'r1',
      condition: [
        { attribute: 'plan', operator: 'equals', value: 'pro' },
        { attribute: 'plan', operator: 'notEquals', value: 'free' },
        { attribute: 'country', operator: 'in', value: ['DE', 'FR'] },
        { attribute: 'age', operator: 'notIn', value: [1, 2] },
        { attribute: 'email', operator: 'contains', value: '@' },
        { attribute: 'email', operator: 'startsWith', value: 'qa' },
        { attribute: 'age', operator: 'lt', value: 65 },
        { attribute: 'age', operator: 'lte', value: 64 },
        { attribute: 'age', operator: 'gt', value: 17 },
        { attribute: 'age', operator: 'gte', value: 18 },
        { attribute: 'roles', operator: 'has', value: 'beta' },
        { attribute: 'roles', operator: 'hasAny', value: ['beta', 'staff'] },
        { attribute: 'plan', operator: 'exists' },
        { attribute: 'trial', operator: 'notExists' },
      ],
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

describe('FORMAT_VERSION', () => {
  it('is 1', () => {
    expect(FORMAT_VERSION).toBe(1);
  });
});

describe('minFormatVersion', () => {
  it('is 1 for a flag that uses every operator, outcome kind and flag type of this version', () => {
    expect(minFormatVersion(flag, everyOperator)).toBe(1);
    expect(
      minFormatVersion(
        {
          key: 'theme',
          type: 'string',
          variants: [
            { key: 'light', value: 'light' },
            { key: 'dark', value: 'dark' },
          ],
          offVariant: 'light',
          salt: 'd4e5',
        },
        everyOperator,
      ),
    ).toBe(1);
  });

  it('is 1 for a flag with no rules', () => {
    expect(
      minFormatVersion(flag, {
        enabled: false,
        rules: [],
        defaultOutcome: { kind: 'variant', variant: 'off' },
      }),
    ).toBe(1);
  });

  it('never exceeds FORMAT_VERSION', () => {
    expect(minFormatVersion(flag, everyOperator)).toBeLessThanOrEqual(FORMAT_VERSION);
  });
});
