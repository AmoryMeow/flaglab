import { BUCKET_COUNT } from '#src/bucket.js';
import type { FlagConfig } from '#src/config.js';
import { FORMAT_VERSION } from '#src/format-version.js';

type Fields = Readonly<Record<string, unknown>>;

const KEY_FORMAT = /^[a-z0-9]+(?:[-_.][a-z0-9]+)*$/;
const ATTRIBUTE_FORMAT = /^[A-Za-z][A-Za-z0-9_-]*$/;
const RESERVED = new Set(['constructor', 'prototype']);
const MAX_NAME_LENGTH = 64;
const BUCKETING_KEYS = new Set(['userId', 'accountId', 'deviceId']);

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isName(value: unknown, format: RegExp): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_NAME_LENGTH &&
    format.test(value) &&
    !RESERVED.has(value)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && typeof value === 'number' && value >= min && value <= max;
}

function isNonEmptyList(value: unknown, isItem: (item: unknown) => boolean): boolean {
  return Array.isArray(value) && value.length > 0 && value.every(isItem);
}

const isString = (value: unknown): boolean => typeof value === 'string';

function isCheck(value: unknown): boolean {
  if (!isFields(value) || !isName(value['attribute'], ATTRIBUTE_FORMAT)) {
    return false;
  }
  const checkValue = value['value'];
  switch (value['operator']) {
    case 'equals':
    case 'notEquals':
      return (
        typeof checkValue === 'string' ||
        typeof checkValue === 'boolean' ||
        isFiniteNumber(checkValue)
      );
    case 'in':
    case 'notIn':
      return isNonEmptyList(checkValue, isString) || isNonEmptyList(checkValue, isFiniteNumber);
    case 'contains':
    case 'startsWith':
      return isNonEmptyString(checkValue);
    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte':
      return isFiniteNumber(checkValue);
    case 'has':
      return typeof checkValue === 'string';
    case 'hasAny':
      return isNonEmptyList(checkValue, isString);
    case 'exists':
    case 'notExists':
      return true;
    default:
      return false;
  }
}

function isOutcome(value: unknown, declared: ReadonlySet<string>): boolean {
  if (!isFields(value)) {
    return false;
  }
  if (value['kind'] === 'variant') {
    return isName(value['variant'], KEY_FORMAT) && declared.has(value['variant']);
  }
  if (value['kind'] !== 'rollout') {
    return false;
  }
  const splits = value['splits'];
  if (
    typeof value['bucketingKey'] !== 'string' ||
    !BUCKETING_KEYS.has(value['bucketingKey']) ||
    (Object.hasOwn(value, 'salt') && !isNonEmptyString(value['salt'])) ||
    !Array.isArray(splits) ||
    splits.length === 0
  ) {
    return false;
  }
  const used = new Set<string>();
  let total = 0;
  for (const split of splits) {
    if (
      !isFields(split) ||
      !isName(split['variant'], KEY_FORMAT) ||
      !declared.has(split['variant']) ||
      used.has(split['variant']) ||
      !isIntegerIn(split['weight'], 0, BUCKET_COUNT)
    ) {
      return false;
    }
    used.add(split['variant']);
    total += split['weight'];
  }
  return total === BUCKET_COUNT;
}

function declaredVariants(flag: Fields): ReadonlySet<string> | undefined {
  const variants = flag['variants'];
  if (!Array.isArray(variants)) {
    return undefined;
  }
  const valueType = flag['type'] === 'boolean' ? 'boolean' : 'string';
  const keys = new Set<string>();
  const values = new Set<unknown>();
  for (const variant of variants) {
    if (
      !isFields(variant) ||
      !isName(variant['key'], KEY_FORMAT) ||
      typeof variant['value'] !== valueType ||
      keys.has(variant['key']) ||
      values.has(variant['value'])
    ) {
      return undefined;
    }
    keys.add(variant['key']);
    values.add(variant['value']);
  }
  const enough = flag['type'] === 'boolean' ? variants.length === 2 : variants.length >= 2;
  return enough ? keys : undefined;
}

function checkFlag(flag: unknown): flag is FlagConfig {
  if (
    !isFields(flag) ||
    !isName(flag['key'], KEY_FORMAT) ||
    !isName(flag['offVariant'], KEY_FORMAT) ||
    (flag['type'] !== 'boolean' && flag['type'] !== 'string') ||
    !isNonEmptyString(flag['salt']) ||
    typeof flag['enabled'] !== 'boolean' ||
    !isIntegerIn(flag['minFormatVersion'], 1, FORMAT_VERSION)
  ) {
    return false;
  }
  const declared = declaredVariants(flag);
  if (
    declared === undefined ||
    !declared.has(flag['offVariant']) ||
    !isOutcome(flag['defaultOutcome'], declared)
  ) {
    return false;
  }
  const rules = flag['rules'];
  if (!Array.isArray(rules)) {
    return false;
  }
  const ids = new Set<string>();
  for (const rule of rules) {
    if (
      !isFields(rule) ||
      !isNonEmptyString(rule['id']) ||
      ids.has(rule['id']) ||
      !Array.isArray(rule['condition']) ||
      !rule['condition'].every(isCheck) ||
      !isOutcome(rule['outcome'], declared)
    ) {
      return false;
    }
    ids.add(rule['id']);
  }
  return true;
}

const checked = new WeakMap<object, boolean>();

/**
 * Whether a flag can be evaluated as the format describes (ADR 0003, "Malformed flags"). The result
 * is cached per flag object, which configurations never mutate.
 */
export function isWellFormed(flag: unknown): flag is FlagConfig {
  if (typeof flag !== 'object' || flag === null) {
    return false;
  }
  const cached = checked.get(flag);
  if (cached !== undefined) {
    return cached;
  }
  const result = checkFlag(flag);
  checked.set(flag, result);
  return result;
}
