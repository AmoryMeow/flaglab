import { readFileSync } from 'node:fs';
import { parseEnvelope } from '@flaglab/contracts/envelope';
import { FORMAT_VERSION } from '@flaglab/rules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FlaglabClient } from '#src/client.js';
import { FakeClock, FakeServer } from '#src/fake-environment.test-data.js';
import type { Context, FlagDetails, FlagValue } from '#src/index.js';

type Served = { readonly key: string; readonly value: FlagValue };
type Expected = {
  readonly reason: string;
  readonly variant?: Served;
  readonly ruleId?: string;
  readonly bucket?: number;
};
type Case = {
  readonly name: string;
  readonly configuration: string;
  readonly flagKey: string;
  readonly context: Context;
  readonly expected: Expected;
};
type Configuration = { readonly formatVersion: number; readonly flags: Record<string, unknown> };
type Fixtures = {
  readonly configurations: Record<string, Configuration>;
  readonly cases: readonly Case[];
};

const parsed: unknown = JSON.parse(
  readFileSync(
    new URL(`../../rules/fixtures/evaluation-v${String(FORMAT_VERSION)}.json`, import.meta.url),
    'utf8',
  ),
);

// The root tests check the fixtures against their schema; this only keeps the runner from
// passing vacuously.
function isFixtures(value: unknown): value is Fixtures {
  return (
    typeof value === 'object' &&
    value !== null &&
    'configurations' in value &&
    typeof value.configurations === 'object' &&
    'cases' in value &&
    Array.isArray(value.cases) &&
    value.cases.length > 0
  );
}
if (!isFixtures(parsed)) {
  throw new Error('The rules fixtures have an unexpected shape');
}
const fixtures = parsed;

/**
 * The client refuses a whole configuration when one flag has no valid `minFormatVersion`, so such
 * flags are removed; the `rules` tests cover the cases that target them.
 */
function envelopeFlags(configuration: Configuration): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(configuration.flags).filter(
      ([key, flag]) =>
        parseEnvelope({ formatVersion: configuration.formatVersion, flags: { [key]: flag } })
          .kind === 'supported',
    ),
  );
}

const configurations = new Map(
  Object.entries(fixtures.configurations)
    .filter(([, configuration]) => configuration.formatVersion <= FORMAT_VERSION)
    .map(([name, configuration]) => [
      name,
      {
        formatVersion: configuration.formatVersion,
        revision: 1,
        flags: envelopeFlags(configuration),
      },
    ]),
);

const cases = fixtures.cases.filter(({ configuration, flagKey }) => {
  const flags = configurations.get(configuration)?.flags;
  return (
    flags !== undefined &&
    (Object.hasOwn(flags, flagKey) ||
      !Object.hasOwn(fixtures.configurations[configuration]?.flags ?? {}, flagKey))
  );
});

function expectedDetails({ reason, variant, ruleId, bucket }: Expected, defaultValue: FlagValue) {
  return {
    value: variant?.value ?? defaultValue,
    reason,
    ...(variant !== undefined && { variant: variant.key }),
    ...(ruleId !== undefined && { ruleId }),
    ...(bucket !== undefined && { bucket }),
  };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('evaluation fixtures through the client', () => {
  it('leaves to the rules tests only the cases the client cannot receive', () => {
    const excluded = fixtures.cases.filter((testCase) => !cases.includes(testCase));

    expect(excluded).toHaveLength(10);
    expect(new Set(excluded.map(({ expected }) => expected.reason))).toStrictEqual(
      new Set(['UNSUPPORTED_FORMAT_VERSION', 'MALFORMED_FLAG']),
    );
  });

  it.each(cases)('$name', async ({ configuration, flagKey, context, expected }) => {
    const clock = new FakeClock();
    const server = new FakeServer(clock);
    server.config = configurations.get(configuration);
    const client = new FlaglabClient(
      { key: 'flk_client_fixtures', baseUrl: 'https://flags.test' },
      { transport: server.transport, clock, random: () => 0 },
    );
    await client.ready();
    client.close();
    // A default of the served type, so the case checks evaluation rather than TYPE_MISMATCH.
    const defaultValue = typeof expected.variant?.value === 'string' ? 'default' : false;

    const details: FlagDetails<FlagValue> =
      typeof defaultValue === 'string'
        ? client.getDetails(flagKey, defaultValue, context)
        : client.getDetails(flagKey, defaultValue, context);

    expect(details).toStrictEqual(expectedDetails(expected, defaultValue));
  });
});
