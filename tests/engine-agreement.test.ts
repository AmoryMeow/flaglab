// The engine checks flags without Zod; this keeps its verdict equal to the contracts schemas.
import { environmentConfigSchema, flagConfigSchema } from '@flaglab/contracts';
import type { EnvironmentConfig, FlagConfig } from '@flaglab/rules';
import { evaluate, evaluateFlag, MALFORMED_FLAG } from '@flaglab/rules';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  accepted,
  config,
  isConfiguration,
  rejected,
  validFlag,
} from '../packages/contracts/src/flag-cases.test-data.js';

// A JSON round trip gives both sides the same input and an untyped value for evaluateFlag().
function asFlag(value: unknown): FlagConfig {
  return JSON.parse(JSON.stringify(value));
}

const isContainer = (value: unknown): value is Record<string | number, unknown> =>
  typeof value === 'object' && value !== null;

const engineAccepts = (flag: FlagConfig): boolean =>
  evaluateFlag(flag, {}).reason !== MALFORMED_FLAG;

describe('engine and schemas agree', () => {
  it.each(accepted)('both accept: %s', (_label, value) => {
    const flag = asFlag(value);
    expect(flagConfigSchema.safeParse(flag).success).toBe(true);
    expect(engineAccepts(flag)).toBe(true);
  });

  it.each(rejected.filter(([, value]) => !isConfiguration(value)))(
    'both reject: %s',
    (_label, value) => {
      const flag = asFlag(value);
      expect(flagConfigSchema.safeParse(flag).success).toBe(false);
      expect(engineAccepts(flag)).toBe(false);
    },
  );

  it('agree on flags with one field replaced by anything', () => {
    const paths = [
      ['key'],
      ['type'],
      ['variants'],
      ['offVariant'],
      ['salt'],
      ['enabled'],
      ['minFormatVersion'],
      ['rules'],
      ['defaultOutcome'],
      ['rules', 0, 'id'],
      ['rules', 0, 'condition', 0],
      ['rules', 0, 'condition', 0, 'operator'],
      ['rules', 0, 'condition', 0, 'value'],
      ['rules', 0, 'outcome'],
      ['defaultOutcome', 'splits', 0, 'weight'],
      ['defaultOutcome', 'splits', 1, 'variant'],
      ['variants', 0, 'value'],
    ] as const;
    const operators = [
      'equals',
      'notEquals',
      'in',
      'notIn',
      'contains',
      'startsWith',
      'lt',
      'gt',
      'has',
      'hasAny',
      'exists',
      'matches',
    ];
    const replacement = fc.oneof(
      fc.jsonValue(),
      fc.constantFrom(...operators),
      fc.integer({ min: -1, max: 10_001 }),
      fc.record({
        attribute: fc.string(),
        operator: fc.constantFrom(...operators),
        value: fc.jsonValue(),
      }),
    );
    fc.assert(
      fc.property(fc.constantFrom(...paths), replacement, (path, value) => {
        const flag: Record<string, unknown> = JSON.parse(JSON.stringify(validFlag));
        let target: Record<string | number, unknown> = flag;
        for (const step of path.slice(0, -1)) {
          const next = target[step];
          if (!isContainer(next)) {
            return;
          }
          target = next;
        }
        target[path[path.length - 1] ?? ''] = value;
        const typed = asFlag(flag);
        expect(engineAccepts(typed)).toBe(flagConfigSchema.safeParse(typed).success);
      }),
      { seed: 20261123, numRuns: 2000 },
    );
  });

  it('both reject a flag whose key differs from its key in flags (ADR 0004)', () => {
    const renamed: EnvironmentConfig = JSON.parse(JSON.stringify(config({ checkout: validFlag })));
    expect(environmentConfigSchema.safeParse(renamed).success).toBe(false);
    expect(evaluate(renamed, 'checkout', {})).toEqual({ reason: MALFORMED_FLAG });
  });

  it('both reject a minFormatVersion that is not an integer, above the supported version too (ADR 0005)', () => {
    for (const minFormatVersion of [0.5, 1.5, 2.5]) {
      const invalid: EnvironmentConfig = JSON.parse(
        JSON.stringify(config({ 'new-checkout': { ...validFlag, minFormatVersion } })),
      );
      expect(environmentConfigSchema.safeParse(invalid).success).toBe(false);
      expect(evaluate(invalid, 'new-checkout', {})).toEqual({ reason: MALFORMED_FLAG });
    }
  });
});
