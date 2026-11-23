import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Context, EnvironmentConfig, EvaluationResult } from '#src/index.js';
import { evaluate, FORMAT_VERSION } from '#src/index.js';

type Case = {
  name: string;
  configuration: string;
  flagKey: string;
  context: Context;
  expected: EvaluationResult;
};
type Fixtures = {
  supportedFormatVersion: number;
  configurations: Record<string, EnvironmentConfig>;
  cases: Case[];
};

const file = `evaluation-v${FORMAT_VERSION}.json`;
const fixtures: unknown = JSON.parse(
  readFileSync(new URL(`../fixtures/${file}`, import.meta.url), 'utf8'),
);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// The root tests check the whole format with its schema; this only keeps the runner from
// passing vacuously.
function isFixtures(value: unknown): value is Fixtures {
  return (
    isObject(value) &&
    value['supportedFormatVersion'] === FORMAT_VERSION &&
    isObject(value['configurations']) &&
    Array.isArray(value['cases']) &&
    value['cases'].length > 0
  );
}
if (!isFixtures(fixtures)) {
  throw new Error(`fixtures/${file} has an unexpected shape`);
}

describe('evaluation fixtures for the supported format version', () => {
  it.each(fixtures.cases)('$name', ({ configuration, flagKey, context, expected }) => {
    const config = Object.hasOwn(fixtures.configurations, configuration)
      ? fixtures.configurations[configuration]
      : undefined;
    if (config === undefined) {
      throw new Error(`Unknown configuration ${configuration}`);
    }
    expect(evaluate(config, flagKey, context)).toStrictEqual(expected);
  });
});
