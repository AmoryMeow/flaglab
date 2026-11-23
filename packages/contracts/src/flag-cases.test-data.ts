import { FORMAT_VERSION } from '#src/format-version.js';

export const validFlag = {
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
        { attribute: 'roles', operator: 'has', value: 'beta' },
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

export const stringFlag = {
  ...validFlag,
  key: 'theme',
  type: 'string',
  variants: [
    { key: 'light', value: 'light' },
    { key: 'dark', value: 'dark' },
  ],
  offVariant: 'light',
  rules: [],
  defaultOutcome: { kind: 'variant', variant: 'dark' },
};

export const config = (flags: Record<string, unknown>, formatVersion: unknown = 1) => ({
  formatVersion,
  flags,
});

export const withCheck = (check: unknown) => ({
  ...validFlag,
  rules: [{ ...validFlag.rules[0], condition: [check] }],
});

export const withSplits = (splits: unknown) => ({
  ...validFlag,
  defaultOutcome: { kind: 'rollout', bucketingKey: 'userId', splits },
});

// Shared with the engine's agreement test in the root project.
export const rejected: [string, unknown][] = [
  ['flag key format', config({ 'New Checkout': validFlag })],
  ['flag key constructor', config({ constructor: validFlag })],
  [
    'variant key format',
    { ...validFlag, variants: [{ key: 'On', value: true }, validFlag.variants[1]] },
  ],
  [
    'variant key prototype',
    { ...validFlag, variants: [{ key: 'prototype', value: true }, validFlag.variants[1]] },
  ],
  ['attribute name with a dot', withCheck({ attribute: 'address.country', operator: 'exists' })],
  ['attribute name constructor', withCheck({ attribute: 'constructor', operator: 'exists' })],
  ['unknown operator', withCheck({ attribute: 'plan', operator: 'matches', value: 'pro' })],
  ['wrong value kind', withCheck({ attribute: 'age', operator: 'lt', value: '18' })],
  ['mixed list in in', withCheck({ attribute: 'plan', operator: 'in', value: ['pro', 1] })],
  ['empty list in hasAny', withCheck({ attribute: 'roles', operator: 'hasAny', value: [] })],
  ['infinite number', withCheck({ attribute: 'age', operator: 'gt', value: Infinity })],
  ['empty string in contains', withCheck({ attribute: 'email', operator: 'contains', value: '' })],
  [
    'empty string in startsWith',
    withCheck({ attribute: 'email', operator: 'startsWith', value: '' }),
  ],
  [
    'weight that is not an integer',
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
    'variant listed twice in a rollout',
    withSplits([
      { variant: 'on', weight: 5000 },
      { variant: 'on', weight: 5000 },
    ]),
  ],
  [
    'undeclared variant in a rollout',
    withSplits([
      { variant: 'on', weight: 5000 },
      { variant: 'maybe', weight: 5000 },
    ]),
  ],
  [
    'undeclared variant in a rule',
    {
      ...validFlag,
      rules: [{ ...validFlag.rules[0], outcome: { kind: 'variant', variant: 'maybe' } }],
    },
  ],
  [
    'undeclared variant in the default outcome',
    { ...validFlag, defaultOutcome: { kind: 'variant', variant: 'maybe' } },
  ],
  [
    'duplicate variant keys',
    {
      ...stringFlag,
      variants: [
        { key: 'light', value: 'light' },
        { key: 'light', value: 'dark' },
      ],
    },
  ],
  [
    'duplicate variant values',
    {
      ...stringFlag,
      variants: [
        { key: 'light', value: 'light' },
        { key: 'dark', value: 'light' },
      ],
    },
  ],
  [
    'boolean flag with one variant',
    {
      ...validFlag,
      variants: [validFlag.variants[0]],
      offVariant: 'on',
      defaultOutcome: { kind: 'variant', variant: 'on' },
      rules: [],
    },
  ],
  [
    'boolean flag with three variants',
    { ...validFlag, variants: [...validFlag.variants, { key: 'maybe', value: true }] },
  ],
  ['string flag with one variant', { ...stringFlag, variants: [stringFlag.variants[0]] }],
  ['undeclared off variant', { ...validFlag, offVariant: 'maybe' }],
  ['duplicate rule ids', { ...validFlag, rules: [validFlag.rules[0], validFlag.rules[0]] }],
  ['empty rule id', { ...validFlag, rules: [{ ...validFlag.rules[0], id: '' }] }],
  ['empty salt', { ...validFlag, salt: '' }],
  [
    'empty rollout salt',
    { ...validFlag, defaultOutcome: { ...validFlag.defaultOutcome, salt: '' } },
  ],
  ['minFormatVersion below 1', { ...validFlag, minFormatVersion: 0 }],
  ['formatVersion below 1', config({ 'new-checkout': validFlag }, 0)],
  ['formatVersion above FORMAT_VERSION', config({ 'new-checkout': validFlag }, FORMAT_VERSION + 1)],
  ['flag key that differs from its key in flags', config({ checkout: validFlag })],
];

export const accepted: [string, unknown][] = [
  ['boolean flag', validFlag],
  ['string flag', stringFlag],
  ['condition with no checks', { ...validFlag, rules: [{ ...validFlag.rules[0], condition: [] }] }],
  ['flag with no rules', { ...validFlag, rules: [] }],
  ['off variant true', { ...validFlag, offVariant: 'on' }],
  [
    'weight of 0',
    withSplits([
      { variant: 'on', weight: 0 },
      { variant: 'off', weight: 10000 },
    ]),
  ],
  ['unknown field', { ...validFlag, futureField: 1 }],
];

export const isConfiguration = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && 'formatVersion' in value;
