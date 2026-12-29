import { describe, expect, it } from 'vitest';
import {
  checkSchema,
  createFlagSchema,
  flagListSchema,
  flagSchema,
  flagVersionListSchema,
  killFlagSchema,
  listFlagsQuerySchema,
  listVersionsQuerySchema,
  outcomeRequestSchema,
  outcomeSchema,
  MAX_CHECK_VALUE_LENGTH,
  MAX_CHECK_VALUES,
  MAX_CHECKS_PER_RULE,
  MAX_RULES,
  referencedVariants,
  rollbackSchema,
  updateFlagSchema,
  updateTargetingSchema,
} from '#src/index.js';

const booleanFlag = { type: 'boolean', key: 'new-checkout', name: 'New checkout' };

const stringFlag = {
  type: 'string',
  key: 'checkout-layout',
  name: 'Checkout layout',
  variants: [
    { key: 'one-page', value: 'One page' },
    { key: 'steps', value: 'Steps' },
  ],
  offVariant: 'one-page',
  defaultOutcome: { kind: 'variant', variant: 'steps' },
};

const rollout = {
  kind: 'rollout',
  bucketingKey: 'userId',
  splits: [
    { variant: 'true', weight: 1000 },
    { variant: 'false', weight: 9000 },
  ],
};

describe('the create flag request', () => {
  it('gives a boolean flag the off variant false and the default outcome true', () => {
    expect(createFlagSchema.parse(booleanFlag)).toEqual({
      ...booleanFlag,
      offVariant: 'false',
      defaultOutcome: { kind: 'variant', variant: 'true' },
    });
  });

  it('takes the off variant and a rollout as the default outcome of a boolean flag', () => {
    const body = { ...booleanFlag, offVariant: 'true', defaultOutcome: rollout };
    expect(createFlagSchema.parse(body)).toEqual(body);
  });

  it('takes a string flag with its variants', () => {
    expect(createFlagSchema.parse(stringFlag)).toEqual(stringFlag);
  });

  it('takes a dotted key', () => {
    expect(
      createFlagSchema.safeParse({ ...booleanFlag, key: 'checkout.split-payment' }).success,
    ).toBe(true);
  });

  it('trims the description and keeps its line breaks', () => {
    const body = { ...booleanFlag, description: '  First line\nSecond line\r\n\tIndented  ' };
    expect(createFlagSchema.parse(body)).toMatchObject({
      description: 'First line\nSecond line\r\n\tIndented',
    });
  });

  it('takes a description of 1000 characters and an owner', () => {
    const body = { ...booleanFlag, description: 'x'.repeat(1000), owner: 'Payments' };
    expect(createFlagSchema.safeParse(body).success).toBe(true);
  });

  it('takes 20 variants and a value of 1024 characters', () => {
    const variants = Array.from({ length: 20 }, (_, index) => ({
      key: `v${String(index)}`,
      value: index === 0 ? 'x'.repeat(1024) : `value ${String(index)}`,
    }));
    const body = {
      ...stringFlag,
      variants,
      offVariant: 'v0',
      defaultOutcome: { kind: 'variant', variant: 'v1' },
    };
    expect(createFlagSchema.safeParse(body).success).toBe(true);
  });

  it.each([
    ['an unknown type', { ...booleanFlag, type: 'number' }],
    ['a key outside the key format', { ...booleanFlag, key: 'New-Checkout' }],
    ['a reserved key', { ...booleanFlag, key: 'constructor' }],
    ['a blank name', { ...booleanFlag, name: '  ' }],
    ['a blank description', { ...booleanFlag, description: '  ' }],
    ['a description of 1001 characters', { ...booleanFlag, description: 'x'.repeat(1001) }],
    ['a control character in the description', { ...booleanFlag, description: 'Ring\u0007' }],
    ['a blank owner', { ...booleanFlag, owner: ' ' }],
    ['an unknown field', { ...booleanFlag, enabled: true }],
    ['a source', { ...booleanFlag, source: 'code' }],
    ['a salt', { ...booleanFlag, salt: 'a1b2c3' }],
    ['variants of a boolean flag', { ...booleanFlag, variants: stringFlag.variants }],
    ['an off variant that a boolean flag lacks', { ...booleanFlag, offVariant: 'off' }],
    [
      'a default outcome with a variant that a boolean flag lacks',
      { ...booleanFlag, defaultOutcome: { kind: 'variant', variant: 'on' } },
    ],
    [
      'a rollout with a variant that a boolean flag lacks',
      {
        ...booleanFlag,
        defaultOutcome: { ...rollout, splits: [{ variant: 'on', weight: 10000 }] },
      },
    ],
    [
      'a rollout whose weights do not sum to 10000',
      {
        ...booleanFlag,
        defaultOutcome: { ...rollout, splits: [{ variant: 'true', weight: 5000 }] },
      },
    ],
    [
      'a rollout salt, reserved for experiments',
      { ...booleanFlag, defaultOutcome: { ...rollout, salt: 'x' } },
    ],
    [
      'an unknown field in the default outcome',
      { ...booleanFlag, defaultOutcome: { kind: 'variant', variant: 'true', weight: 1 } },
    ],
    [
      'an unknown field in a split',
      {
        ...booleanFlag,
        defaultOutcome: {
          ...rollout,
          splits: [{ variant: 'true', weight: 10000, label: 'all' }],
        },
      },
    ],
    ['a string flag without a default outcome', { ...stringFlag, defaultOutcome: undefined }],
    ['a string flag without an off variant', { ...stringFlag, offVariant: undefined }],
    ['a string flag with one variant', { ...stringFlag, variants: [stringFlag.variants[0]] }],
    [
      'a string flag with 21 variants',
      {
        ...stringFlag,
        variants: Array.from({ length: 21 }, (_, index) => ({
          key: `v${String(index)}`,
          value: String(index),
        })),
      },
    ],
    [
      'a variant value of 1025 characters',
      {
        ...stringFlag,
        variants: [stringFlag.variants[0], { key: 'steps', value: 'x'.repeat(1025) }],
      },
    ],
    [
      'a variant key used twice',
      { ...stringFlag, variants: [stringFlag.variants[0], { key: 'one-page', value: 'Steps' }] },
    ],
    [
      'a variant value used twice',
      { ...stringFlag, variants: [stringFlag.variants[0], { key: 'steps', value: 'One page' }] },
    ],
    [
      'a boolean variant value',
      { ...stringFlag, variants: [stringFlag.variants[0], { key: 'steps', value: true }] },
    ],
    ['an undeclared off variant', { ...stringFlag, offVariant: 'tabs' }],
    [
      'a default outcome with an undeclared variant',
      { ...stringFlag, defaultOutcome: { kind: 'variant', variant: 'tabs' } },
    ],
    [
      'an unknown field in a variant',
      {
        ...stringFlag,
        variants: [stringFlag.variants[0], { key: 'steps', value: 'Steps', label: 'S' }],
      },
    ],
  ])('rejects %s', (_label, body) => {
    expect(createFlagSchema.safeParse(body).success).toBe(false);
  });

  it('points at the field that refers to an undeclared variant', () => {
    const result = createFlagSchema.safeParse({
      ...stringFlag,
      offVariant: 'tabs',
      defaultOutcome: { kind: 'variant', variant: 'grid' },
    });
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([
      ['offVariant'],
      ['defaultOutcome'],
    ]);
  });
});

describe('a flag in a response', () => {
  const flag = {
    key: 'new-checkout',
    name: 'New checkout',
    description: null,
    owner: null,
    type: 'boolean',
    source: 'admin',
    variants: [
      { key: 'true', value: true },
      { key: 'false', value: false },
    ],
    offVariant: 'false',
    archivedAt: null,
    createdAt: '2026-12-06T10:00:00.000Z',
    environments: [
      {
        key: 'production',
        enabled: false,
        killedAt: null,
        defaultOutcome: { kind: 'variant', variant: 'true' },
        version: 1,
        rules: [
          {
            id: 'r_1',
            condition: [{ attribute: 'country', operator: 'in', value: ['DE', 'FR'] }],
            outcome: { kind: 'variant', variant: 'false' },
          },
        ],
      },
    ],
  };

  it('takes a type, a source and a variant value it does not know', () => {
    const later = {
      ...flag,
      type: 'json',
      source: 'import',
      variants: [{ key: 'a', value: { layout: 'grid' } }],
    };
    expect(flagSchema.safeParse(later).success).toBe(true);
  });

  it.each(['description', 'owner', 'archivedAt'] as const)(
    'requires %s, which is null rather than missing when not set',
    (field) => {
      const { [field]: _, ...without } = flag;
      expect(flagSchema.safeParse(without).success).toBe(false);
    },
  );
});

describe('an outcome in a request', () => {
  // The two schemas are written side by side, so a request must never store an outcome that the
  // configuration format rejects.
  it.each([
    ['a fixed variant', { kind: 'variant', variant: 'steps' }],
    ['a rollout', rollout],
    [
      'a rollout with a weight of 0',
      {
        ...rollout,
        splits: [
          { variant: 'true', weight: 10000 },
          { variant: 'false', weight: 0 },
        ],
      },
    ],
  ])('is a valid outcome of the configuration format: %s', (_label, outcome) => {
    expect(outcomeSchema.parse(outcomeRequestSchema.parse(outcome))).toEqual(outcome);
  });
});

describe('the update flag request', () => {
  it.each([
    ['a name, trimmed', { name: '  New name  ' }, { name: 'New name' }],
    ['null to clear the description and the owner', { description: null, owner: null }, null],
    ['an off variant', { offVariant: 'steps' }, null],
    ['a new list of variants', { variants: stringFlag.variants }, null],
  ])('takes %s', (_label, body, parsed) => {
    expect(updateFlagSchema.parse(body)).toEqual(parsed ?? body);
  });

  it.each([
    ['an empty body', {}],
    ['a key', { key: 'renamed' }],
    ['a type', { type: 'string' }],
    ['an unknown field', { enabled: true }],
    ['a null name', { name: null }],
    ['a blank description', { description: ' ' }],
    ['an off variant outside the key format', { offVariant: 'Steps' }],
    ['one variant', { variants: [stringFlag.variants[0]] }],
    [
      'a variant key used twice',
      { variants: [stringFlag.variants[0], { key: 'one-page', value: 'Steps' }] },
    ],
    [
      'a variant value used twice',
      { variants: [stringFlag.variants[0], { key: 'steps', value: 'One page' }] },
    ],
  ])('rejects %s', (_label, body) => {
    expect(updateFlagSchema.safeParse(body).success).toBe(false);
  });
});

describe('the variants an outcome refers to', () => {
  it('are the variant of a fixed outcome and every variant of a rollout, weight 0 included', () => {
    expect(referencedVariants({ kind: 'variant', variant: 'steps' })).toEqual(['steps']);
    expect(
      referencedVariants({
        kind: 'rollout',
        bucketingKey: 'userId',
        splits: [
          { variant: 'true', weight: 10000 },
          { variant: 'false', weight: 0 },
        ],
      }),
    ).toEqual(['true', 'false']);
  });
});

describe('the list flags query', () => {
  it('lists active flags of every source, 50 at a time, without a query', () => {
    expect(listFlagsQuerySchema.parse({})).toEqual({ archived: false, limit: 50 });
  });

  it('reads the query string values', () => {
    expect(
      listFlagsQuerySchema.parse({
        search: '  Checkout ',
        archived: 'true',
        source: 'code',
        limit: '200',
        cursor: 'bmV3LWNoZWNrb3V0',
      }),
    ).toEqual({
      search: 'Checkout',
      archived: true,
      source: 'code',
      limit: 200,
      cursor: 'bmV3LWNoZWNrb3V0',
    });
  });

  it('treats a blank search as no search', () => {
    expect(listFlagsQuerySchema.parse({ search: '  ' })).toEqual({ archived: false, limit: 50 });
  });

  it.each([
    ['an unknown parameter', { page: '2' }],
    ['archived other than true or false', { archived: 'yes' }],
    ['an unknown source', { source: 'import' }],
    ['a limit of 0', { limit: '0' }],
    ['a limit of 201', { limit: '201' }],
    ['a fractional limit', { limit: '1.5' }],
    ['a limit that is not a number', { limit: 'ten' }],
    ['a search of 101 characters', { search: 'x'.repeat(101) }],
  ])('rejects %s', (_label, query) => {
    expect(listFlagsQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe('a flag list in a response', () => {
  const item = {
    key: 'new-checkout',
    name: 'New checkout',
    owner: null,
    type: 'boolean',
    source: 'admin',
    archivedAt: null,
    createdAt: '2026-12-06T10:00:00.000Z',
    environments: [{ key: 'production', enabled: true, killedAt: null }],
  };

  it('accepts a page with or without nextCursor', () => {
    expect(flagListSchema.safeParse({ items: [item] }).success).toBe(true);
    expect(flagListSchema.safeParse({ items: [item], nextCursor: 'x' }).success).toBe(true);
  });
});

describe('the kill request', () => {
  it.each([
    ['named environments', { environments: ['production', 'staging'] }],
    ['all environments', { allEnvironments: true }],
  ])('takes %s', (_label, body) => {
    expect(killFlagSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['an empty body', {}],
    ['both fields', { environments: ['production'], allEnvironments: true }],
    ['an empty list', { environments: [] }],
    ['allEnvironments false', { allEnvironments: false }],
    ['an environment key outside the key format', { environments: ['Production'] }],
    ['an unknown field', { environments: ['production'], reason: 'incident' }],
  ])('rejects %s', (_label, body) => {
    expect(killFlagSchema.safeParse(body).success).toBe(false);
  });
});

const issuesOf = (input: unknown) =>
  updateTargetingSchema.safeParse(input).error?.issues.map(({ path, message }) => ({
    path,
    message,
  }));

const valuesOf = (count: number) => Array.from({ length: count }, (_, index) => `v${index}`);

describe('the update targeting request', () => {
  const check = { attribute: 'country', operator: 'in', value: ['DE'] };
  const rule = { condition: [check], outcome: { kind: 'variant', variant: 'true' } };
  const body = {
    baseVersion: 3,
    rules: [{ id: 'r_1', ...rule }, rule],
    defaultOutcome: { kind: 'variant', variant: 'false' },
  };
  it('takes kept rules with their id and new rules without one', () => {
    expect(updateTargetingSchema.parse(body)).toEqual(body);
  });

  it('takes no rules at all', () => {
    expect(updateTargetingSchema.safeParse({ ...body, rules: [] }).success).toBe(true);
  });

  it('refuses an id sent twice and points at the second one', () => {
    expect(
      issuesOf({ ...body, rules: [{ id: 'r_1', ...rule }, rule, { id: 'r_1', ...rule }] }),
    ).toEqual([{ path: ['rules', 2, 'id'], message: 'Rule id r_1 is used twice' }]);
  });

  it.each([
    ['without a base version', { rules: body.rules, defaultOutcome: body.defaultOutcome }],
    ['with base version 0', { ...body, baseVersion: 0 }],
    ['with a field it does not know', { ...body, comment: 'x' }],
    ['with a rule field it does not know', { ...body, rules: [{ ...rule, name: 'x' }] }],
    [
      'with a check field it does not know',
      { ...body, rules: [{ ...rule, condition: [{ ...check, negate: true }] }] },
    ],
    [
      'with a rollout salt',
      {
        ...body,
        defaultOutcome: {
          kind: 'rollout',
          bucketingKey: 'userId',
          salt: 'x',
          splits: [{ variant: 'true', weight: 10000 }],
        },
      },
    ],
  ])('refuses a body %s', (_label, input) => {
    expect(updateTargetingSchema.safeParse(input).success).toBe(false);
  });

  const withCheck = (value: unknown, operator = 'in') => ({
    ...body,
    rules: [{ ...rule, condition: [{ attribute: 'country', operator, value }] }],
  });

  it.each([
    ['rules', { ...body, rules: Array.from({ length: MAX_RULES + 1 }, () => rule) }],
    [
      'checks in a rule',
      {
        ...body,
        rules: [
          { ...rule, condition: Array.from({ length: MAX_CHECKS_PER_RULE + 1 }, () => check) },
        ],
      },
    ],
    ['values in a check', withCheck(valuesOf(MAX_CHECK_VALUES + 1))],
    ['characters in a list value', withCheck(['x'.repeat(MAX_CHECK_VALUE_LENGTH + 1)])],
    ['characters in a value', withCheck('x'.repeat(MAX_CHECK_VALUE_LENGTH + 1), 'equals')],
    ['characters in a has value', withCheck('x'.repeat(MAX_CHECK_VALUE_LENGTH + 1), 'has')],
    ['characters in a prefix', withCheck('x'.repeat(MAX_CHECK_VALUE_LENGTH + 1), 'startsWith')],
  ])('refuses one more than the limit of %s', (_label, input) => {
    expect(updateTargetingSchema.safeParse(input).success).toBe(false);
  });

  // PostgreSQL cannot store them in jsonb.
  it.each([
    ['a U+0000 in a value', withCheck('a\u0000b', 'equals')],
    ['an unpaired surrogate in a list value', withCheck(['\uD800'])],
  ])('refuses %s', (_label, input) => {
    expect(updateTargetingSchema.safeParse(input).success).toBe(false);
  });

  it.each([
    ['rules', { ...body, rules: Array.from({ length: MAX_RULES }, () => rule) }],
    [
      'checks in a rule',
      {
        ...body,
        rules: [{ ...rule, condition: Array.from({ length: MAX_CHECKS_PER_RULE }, () => check) }],
      },
    ],
    ['values in a check', withCheck(valuesOf(MAX_CHECK_VALUES))],
    ['characters in a value', withCheck('x'.repeat(MAX_CHECK_VALUE_LENGTH), 'equals')],
  ])('takes exactly the limit of %s', (_label, input) => {
    expect(updateTargetingSchema.safeParse(input).success).toBe(true);
  });
});

describe('a check in the configuration', () => {
  it('has no limits: they are server policy for requests (ADR 0001)', () => {
    const value = Array.from({ length: MAX_CHECK_VALUES + 1 }, () =>
      'x'.repeat(MAX_CHECK_VALUE_LENGTH + 1),
    );
    expect(checkSchema.safeParse({ attribute: 'country', operator: 'in', value }).success).toBe(
      true,
    );
  });

  it('drops a field it does not know, unlike a request', () => {
    expect(checkSchema.parse({ attribute: 'country', operator: 'exists', negate: true })).toEqual({
      attribute: 'country',
      operator: 'exists',
    });
  });
});

describe('the list versions query', () => {
  it('reads 50 versions at a time without a query, and the query string values', () => {
    expect(listVersionsQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(listVersionsQuerySchema.parse({ limit: '200', cursor: 'Mw' })).toEqual({
      limit: 200,
      cursor: 'Mw',
    });
  });

  it.each([{ limit: '0' }, { limit: '201' }, { page: '2' }])('refuses %j', (query) => {
    expect(listVersionsQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe('a version list in a response', () => {
  const item = {
    version: 4,
    publishedAt: '2026-12-06T10:00:00.000Z',
    change: 'rollback',
    restoredVersion: 2,
    content: {
      key: 'new-checkout',
      type: 'boolean',
      variants: [
        { key: 'true', value: true },
        { key: 'false', value: false },
      ],
      offVariant: 'false',
      enabled: true,
      rules: [],
      defaultOutcome: { kind: 'variant', variant: 'true' },
      minFormatVersion: 1,
    },
  };

  it('takes a change and a flag type it does not know', () => {
    const later = { ...item, change: 'schedule', content: { ...item.content, type: 'json' } };
    expect(flagVersionListSchema.safeParse({ items: [later] }).success).toBe(true);
  });

  it('requires restoredVersion, which is null rather than missing for other changes', () => {
    const { restoredVersion: _, ...without } = item;
    expect(flagVersionListSchema.safeParse({ items: [without] }).success).toBe(false);
  });
});

describe('the rollback request', () => {
  it.each([{}, { baseVersion: 0 }, { baseVersion: 1, version: 2 }])('refuses %j', (body) => {
    expect(rollbackSchema.safeParse(body).success).toBe(false);
  });
});
