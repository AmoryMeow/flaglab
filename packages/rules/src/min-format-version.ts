import type { Operator } from '#src/condition.js';
import type { EnvironmentState, FlagDefinition, FlagType } from '#src/flag.js';
import type { Outcome } from '#src/outcome.js';

// The format version that introduced each feature. A `Record` over the union means a new
// operator, flag type or outcome kind does not compile until it is given a version here.
const OPERATOR_SINCE: Readonly<Record<Operator, number>> = {
  equals: 1,
  notEquals: 1,
  in: 1,
  notIn: 1,
  contains: 1,
  startsWith: 1,
  lt: 1,
  lte: 1,
  gt: 1,
  gte: 1,
  has: 1,
  hasAny: 1,
  exists: 1,
  notExists: 1,
};

const FLAG_TYPE_SINCE: Readonly<Record<FlagType, number>> = { boolean: 1, string: 1 };

const OUTCOME_SINCE: Readonly<Record<Outcome['kind'], number>> = { variant: 1, rollout: 1 };

/** The lowest format version that can evaluate `flag` with the given environment state. */
export function minFormatVersion(flag: FlagDefinition, state: EnvironmentState): number {
  const outcomes = [state.defaultOutcome, ...state.rules.map((rule) => rule.outcome)];
  const checks = state.rules.flatMap((rule) => rule.condition);
  return Math.max(
    FLAG_TYPE_SINCE[flag.type],
    ...outcomes.map((outcome) => OUTCOME_SINCE[outcome.kind]),
    ...checks.map((check) => OPERATOR_SINCE[check.operator]),
  );
}
