import type {
  Check,
  Condition,
  EnvironmentConfig,
  EnvironmentState,
  FlagConfig,
  FlagDefinition,
  Outcome,
  FORMAT_VERSION as RULES_FORMAT_VERSION,
  UnsupportedFlagConfig,
} from '@flaglab/rules';
import { describe, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import type {
  checkSchema,
  conditionSchema,
  environmentConfigSchema,
  environmentStateSchema,
  flagConfigSchema,
  flagDefinitionSchema,
  FORMAT_VERSION,
  outcomeSchema,
  unsupportedFlagConfigSchema,
} from '#src/index.js';

// toEqualTypeOf tells `{ a } & { b }` from `{ a; b }`; the rules types use intersections,
// so both sides are flattened one level (per union member) before comparing.
type Flat<T> = T extends unknown ? { [K in keyof T]: T[K] } : never;

describe('schemas and rules types are equal in both directions', () => {
  it('check and condition', () => {
    expectTypeOf<Flat<z.output<typeof checkSchema>>>().toEqualTypeOf<Flat<Check>>();
    expectTypeOf<z.output<typeof conditionSchema>>().toEqualTypeOf<Condition>();
  });

  it('outcome', () => {
    expectTypeOf<Flat<z.output<typeof outcomeSchema>>>().toEqualTypeOf<Flat<Outcome>>();
  });

  it('flag definition, environment state and flag config', () => {
    expectTypeOf<Flat<z.output<typeof flagDefinitionSchema>>>().toEqualTypeOf<
      Flat<FlagDefinition>
    >();
    expectTypeOf<z.output<typeof environmentStateSchema>>().toEqualTypeOf<EnvironmentState>();
    expectTypeOf<Flat<z.output<typeof flagConfigSchema>>>().toEqualTypeOf<Flat<FlagConfig>>();
  });

  it('environment configuration', () => {
    expectTypeOf<
      z.output<typeof unsupportedFlagConfigSchema>
    >().toEqualTypeOf<UnsupportedFlagConfig>();
    type Output = z.output<typeof environmentConfigSchema>;
    // Flat flattens one level, and FlagConfig sits inside `flags`: compare the values separately.
    expectTypeOf<Flat<Output['flags'][string]>>().toEqualTypeOf<
      Flat<EnvironmentConfig['flags'][string]>
    >();
    expectTypeOf<Omit<Output, 'flags'>>().toEqualTypeOf<Omit<EnvironmentConfig, 'flags'>>();
    expectTypeOf<keyof Output>().toEqualTypeOf<keyof EnvironmentConfig>();
  });
});

describe('schemas have no defaults or transforms', () => {
  it('input equals output', () => {
    expectTypeOf<z.input<typeof flagConfigSchema>>().toEqualTypeOf<
      z.output<typeof flagConfigSchema>
    >();
    expectTypeOf<z.input<typeof environmentConfigSchema>>().toEqualTypeOf<
      z.output<typeof environmentConfigSchema>
    >();
  });
});

describe('FORMAT_VERSION', () => {
  it('repeats the value from rules', () => {
    expectTypeOf<typeof FORMAT_VERSION>().toEqualTypeOf<typeof RULES_FORMAT_VERSION>();
  });
});
