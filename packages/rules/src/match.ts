import type { Check } from '#src/condition.js';
import type { Context } from '#src/context.js';

function readAttribute(context: Context, name: string): unknown {
  if (!Object.hasOwn(context, name)) {
    return undefined;
  }
  const value: unknown = context[name];
  return value ?? undefined;
}

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * Whether one check holds for the context (ADR 0003). A missing attribute (absent, `null` or
 * `undefined`) satisfies only `notExists`; an attribute of the wrong type satisfies no check.
 */
export function matches(check: Check, context: Context): boolean {
  const value = readAttribute(context, check.attribute);

  switch (check.operator) {
    case 'exists':
      return value !== undefined;
    case 'notExists':
      return value === undefined;
    case 'equals':
    case 'notEquals': {
      if (typeof value !== typeof check.value) {
        return false;
      }
      return check.operator === 'equals' ? value === check.value : value !== check.value;
    }
    case 'in':
    case 'notIn': {
      if (typeof value !== typeof check.value[0]) {
        return false;
      }
      const found = (check.value as readonly unknown[]).includes(value);
      return check.operator === 'in' ? found : !found;
    }
    case 'contains':
      return typeof value === 'string' && value.includes(check.value);
    case 'startsWith':
      return typeof value === 'string' && value.startsWith(check.value);
    case 'lt':
      return typeof value === 'number' && value < check.value;
    case 'lte':
      return typeof value === 'number' && value <= check.value;
    case 'gt':
      return typeof value === 'number' && value > check.value;
    case 'gte':
      return typeof value === 'number' && value >= check.value;
    case 'has':
      return isStringList(value) && value.includes(check.value);
    case 'hasAny':
      return isStringList(value) && check.value.some((item) => value.includes(item));
    default: {
      check satisfies never;
      return false;
    }
  }
}
