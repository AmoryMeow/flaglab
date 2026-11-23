import { describe, expect, it } from 'vitest';
import type { Check, Context } from '#src/index.js';
import { matches } from '#src/match.js';

const context: Context = {
  country: 'DE',
  age: 30,
  beta: true,
  roles: ['beta', 'staff'],
  email: 'qa@example.com',
  empty: '',
};

// A context parsed from JSON or built in plain JavaScript can carry what the type forbids.
const loose: Context = Object.assign(JSON.parse(JSON.stringify(context)), {
  nothing: null,
  unset: undefined,
  mixed: ['beta', 1],
});

type Case = [label: string, check: Check, expected: boolean];

const cases: Case[] = [
  ['equals: same value', { attribute: 'country', operator: 'equals', value: 'DE' }, true],
  ['equals: other value', { attribute: 'country', operator: 'equals', value: 'FR' }, false],
  ['equals: wrong type', { attribute: 'country', operator: 'equals', value: 5 }, false],
  ['equals: boolean is not a number', { attribute: 'beta', operator: 'equals', value: 1 }, false],
  ['equals: number is not a boolean', { attribute: 'age', operator: 'equals', value: true }, false],
  ['notEquals: other value', { attribute: 'country', operator: 'notEquals', value: 'FR' }, true],
  ['notEquals: same value', { attribute: 'country', operator: 'notEquals', value: 'DE' }, false],
  ['notEquals: wrong type', { attribute: 'country', operator: 'notEquals', value: 5 }, false],
  ['in: listed', { attribute: 'country', operator: 'in', value: ['DE', 'FR'] }, true],
  ['in: not listed', { attribute: 'country', operator: 'in', value: ['FR'] }, false],
  ['in: numbers', { attribute: 'age', operator: 'in', value: [30, 40] }, true],
  ['in: wrong type', { attribute: 'country', operator: 'in', value: [1, 2] }, false],
  ['notIn: not listed', { attribute: 'country', operator: 'notIn', value: ['FR'] }, true],
  ['notIn: listed', { attribute: 'country', operator: 'notIn', value: ['DE'] }, false],
  ['notIn: wrong type', { attribute: 'country', operator: 'notIn', value: [1, 2] }, false],
  ['contains: substring', { attribute: 'email', operator: 'contains', value: '@example' }, true],
  [
    'contains: case-sensitive',
    { attribute: 'email', operator: 'contains', value: 'EXAMPLE' },
    false,
  ],
  ['contains: wrong type', { attribute: 'age', operator: 'contains', value: '3' }, false],
  ['startsWith: prefix', { attribute: 'email', operator: 'startsWith', value: 'qa@' }, true],
  ['startsWith: not a prefix', { attribute: 'email', operator: 'startsWith', value: 'dev' }, false],
  ['startsWith: wrong type', { attribute: 'roles', operator: 'startsWith', value: 'beta' }, false],
  ['lt', { attribute: 'age', operator: 'lt', value: 31 }, true],
  ['lt: equal is not less', { attribute: 'age', operator: 'lt', value: 30 }, false],
  ['lte: equal', { attribute: 'age', operator: 'lte', value: 30 }, true],
  ['lte: greater', { attribute: 'age', operator: 'lte', value: 29 }, false],
  ['gt', { attribute: 'age', operator: 'gt', value: 29 }, true],
  ['gt: equal is not greater', { attribute: 'age', operator: 'gt', value: 30 }, false],
  ['gte: equal', { attribute: 'age', operator: 'gte', value: 30 }, true],
  ['gte: less', { attribute: 'age', operator: 'gte', value: 31 }, false],
  ['comparison: wrong type', { attribute: 'country', operator: 'gt', value: 1 }, false],
  ['has: element', { attribute: 'roles', operator: 'has', value: 'staff' }, true],
  ['has: no element', { attribute: 'roles', operator: 'has', value: 'admin' }, false],
  ['has: a string is not a list', { attribute: 'country', operator: 'has', value: 'DE' }, false],
  ['hasAny: one of', { attribute: 'roles', operator: 'hasAny', value: ['admin', 'beta'] }, true],
  ['hasAny: none of', { attribute: 'roles', operator: 'hasAny', value: ['admin'] }, false],
  ['hasAny: wrong type', { attribute: 'age', operator: 'hasAny', value: ['30'] }, false],
  ['exists: present', { attribute: 'country', operator: 'exists' }, true],
  ['exists: an empty string is present', { attribute: 'empty', operator: 'exists' }, true],
  ['notExists: present', { attribute: 'country', operator: 'notExists' }, false],
];

describe('matches', () => {
  it.each(cases)('%s', (_label, check, expected) => {
    expect(matches(check, context)).toBe(expected);
  });
});

describe('missing attributes', () => {
  const allOperators: Check[] = [
    { attribute: 'x', operator: 'equals', value: 'a' },
    { attribute: 'x', operator: 'notEquals', value: 'a' },
    { attribute: 'x', operator: 'in', value: ['a'] },
    { attribute: 'x', operator: 'notIn', value: ['a'] },
    { attribute: 'x', operator: 'contains', value: 'a' },
    { attribute: 'x', operator: 'startsWith', value: 'a' },
    { attribute: 'x', operator: 'lt', value: 1 },
    { attribute: 'x', operator: 'lte', value: 1 },
    { attribute: 'x', operator: 'gt', value: 1 },
    { attribute: 'x', operator: 'gte', value: 1 },
    { attribute: 'x', operator: 'has', value: 'a' },
    { attribute: 'x', operator: 'hasAny', value: ['a'] },
    { attribute: 'x', operator: 'exists' },
    { attribute: 'x', operator: 'notExists' },
  ];

  it.each(['absent', 'nothing', 'unset'])('%s: only notExists matches', (attribute) => {
    for (const check of allOperators) {
      expect(matches({ ...check, attribute }, loose)).toBe(check.operator === 'notExists');
    }
  });

  it.each(['toString', 'constructor', 'hasOwnProperty'])(
    '%s is not read from Object.prototype',
    (attribute) => {
      expect(matches({ attribute, operator: 'exists' }, context)).toBe(false);
    },
  );

  it('works with a context without a prototype', () => {
    const bare: Context = Object.assign(Object.create(null), { country: 'DE' });
    expect(matches({ attribute: 'country', operator: 'equals', value: 'DE' }, bare)).toBe(true);
  });
});

describe('list attributes', () => {
  it('a list with a non-string element has the wrong type for has and hasAny', () => {
    expect(matches({ attribute: 'mixed', operator: 'has', value: 'beta' }, loose)).toBe(false);
    expect(matches({ attribute: 'mixed', operator: 'hasAny', value: ['beta'] }, loose)).toBe(false);
  });
});

describe('unvalidated checks', () => {
  it('an unknown operator does not match', () => {
    const unknown: Check = JSON.parse('{"attribute":"country","operator":"matches","value":"DE"}');
    expect(matches(unknown, context)).toBe(false);
  });
});
