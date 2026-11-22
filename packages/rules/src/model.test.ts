import { describe, expectTypeOf, it } from 'vitest';
import type {
  Check,
  Context,
  EnvironmentConfig,
  FlagDefinition,
  FORMAT_VERSION,
  Operator,
  Outcome,
} from '#src/index.js';

// These tests run in the type checker: each `@ts-expect-error` fails the build
// if the line below it compiles, that is, if the model allows an invalid value.
describe('the model rejects invalid shapes at compile time', () => {
  it('checks', () => {
    // @ts-expect-error exists takes no value
    const exists: Check = { attribute: 'plan', operator: 'exists', value: 'pro' };
    // @ts-expect-error in takes a list of strings or a list of numbers, not both
    const mixed: Check = { attribute: 'plan', operator: 'in', value: ['pro', 1] };
    // @ts-expect-error contains takes a string
    const contains: Check = { attribute: 'email', operator: 'contains', value: 1 };
    // @ts-expect-error has takes one string, hasAny takes a list
    const has: Check = { attribute: 'roles', operator: 'has', value: ['beta'] };
    // @ts-expect-error unknown operator
    const unknown: Check = { attribute: 'plan', operator: 'matches', value: 'pro' };
    expectTypeOf([exists, mixed, contains, has, unknown]).toBeArray();
  });

  it('outcomes', () => {
    // @ts-expect-error a rollout needs a bucketing key
    const noKey: Outcome = { kind: 'rollout', splits: [] };
    // @ts-expect-error a fixed outcome has no splits
    const fixed: Outcome = { kind: 'variant', variant: 'on', splits: [] };
    expectTypeOf([noKey, fixed]).toBeArray();
  });

  it('flags', () => {
    const base = { key: 'theme', offVariant: 'light', salt: 's' } as const;
    // @ts-expect-error a string flag has string values
    const wrongValues: FlagDefinition = {
      ...base,
      type: 'string',
      variants: [{ key: 'a', value: true }],
    };
    expectTypeOf(wrongValues).toEqualTypeOf<FlagDefinition>();
  });

  it('context identifiers are strings', () => {
    // @ts-expect-error userId is a string
    const numericId: Context = { userId: 42 };
    expectTypeOf(numericId).toEqualTypeOf<Context>();
  });
});

describe('derived types', () => {
  it('Operator lists every operator', () => {
    expectTypeOf<Operator>().toEqualTypeOf<
      | 'equals'
      | 'notEquals'
      | 'in'
      | 'notIn'
      | 'contains'
      | 'startsWith'
      | 'lt'
      | 'lte'
      | 'gt'
      | 'gte'
      | 'has'
      | 'hasAny'
      | 'exists'
      | 'notExists'
    >();
  });

  it('FORMAT_VERSION has a literal type', () => {
    expectTypeOf<typeof FORMAT_VERSION>().toEqualTypeOf<1>();
  });

  it('a configuration holds full and unsupported flags', () => {
    expectTypeOf<EnvironmentConfig['flags'][string]>().toHaveProperty('minFormatVersion');
  });
});
