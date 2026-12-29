import { FORMAT_VERSION } from '#src/format-version.js';

// Written without Zod: SDKs bundle only this check, and even the zod/mini core is above their size budget.

/** A flag as far as the envelope checks it; every other field is kept for evaluation but not validated. */
export type EnvelopeFlag = { readonly minFormatVersion: number };

export type Envelope = {
  readonly formatVersion: number;
  readonly flags: Readonly<Record<string, EnvelopeFlag>>;
  /** The environment revision, which the SDK payload adds to the configuration. */
  readonly revision?: number;
};

export type EnvelopeResult =
  | { readonly kind: 'supported'; readonly envelope: Envelope }
  | { readonly kind: 'newerFormat'; readonly formatVersion: number }
  | { readonly kind: 'invalid' };

const INVALID: EnvelopeResult = { kind: 'invalid' };

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function hasFlagVersions(
  flags: Readonly<Record<string, unknown>>,
): flags is Readonly<Record<string, EnvelopeFlag>> {
  return Object.values(flags).every(
    (flag) => isRecord(flag) && isVersion(flag['minFormatVersion']),
  );
}

/**
 * Reads only the envelope of an environment configuration, so an SDK can tell a configuration
 * in a newer format (keep the last one it understood) from an invalid one (report it).
 */
export function parseEnvelope(input: unknown): EnvelopeResult {
  if (!isRecord(input)) {
    return INVALID;
  }
  const formatVersion = input['formatVersion'];
  if (!isVersion(formatVersion)) {
    return INVALID;
  }
  if (formatVersion > FORMAT_VERSION) {
    return { kind: 'newerFormat', formatVersion };
  }
  const flags = input['flags'];
  if (!isRecord(flags) || !hasFlagVersions(flags)) {
    return INVALID;
  }
  const revision = input['revision'];
  if (revision === undefined) {
    return { kind: 'supported', envelope: { formatVersion, flags } };
  }
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
    return INVALID;
  }
  return { kind: 'supported', envelope: { formatVersion, flags, revision } };
}
