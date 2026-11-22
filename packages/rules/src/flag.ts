import type { Condition } from '#src/condition.js';
import type { Outcome } from '#src/outcome.js';

export type Variant<Value> = { readonly key: string; readonly value: Value };
export type Rule = {
  readonly id: string;
  readonly condition: Condition;
  readonly outcome: Outcome;
};
export type EnvironmentState = {
  readonly enabled: boolean;
  readonly rules: readonly Rule[];
  readonly defaultOutcome: Outcome;
};

type FlagBase = {
  readonly key: string;
  readonly offVariant: string;
  readonly salt: string;
};
export type FlagDefinition =
  | (FlagBase & {
      readonly type: 'boolean';
      readonly variants: readonly Variant<boolean>[];
    })
  | (FlagBase & {
      readonly type: 'string';
      readonly variants: readonly Variant<string>[];
    });
export type FlagType = FlagDefinition['type'];
export type Environment = 'dev' | 'staging' | 'production';
