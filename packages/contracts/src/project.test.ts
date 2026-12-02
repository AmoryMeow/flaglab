import { describe, expect, it } from 'vitest';
import { createProjectSchema, environmentSchema, projectKeySchema } from '#src/index.js';

describe('project keys', () => {
  it.each(['cartly', 'a', 'web-shop-2', '2fa', 'a'.repeat(32)])('accept %s', (key) => {
    expect(projectKeySchema.safeParse(key).success).toBe(true);
  });

  it.each([
    ['an empty key', ''],
    ['33 characters', 'a'.repeat(33)],
    ['an uppercase letter', 'Cartly'],
    ['an underscore', 'web_shop'],
    ['a dot', 'web.shop'],
    ['a leading dash', '-shop'],
    ['a trailing dash', 'shop-'],
    ['two dashes in a row', 'web--shop'],
    ['a space', 'web shop'],
    ['a non-ASCII letter', 'café'],
  ])('reject %s', (_label, key) => {
    expect(projectKeySchema.safeParse(key).success).toBe(false);
  });

  it.each(['api', 'constructor', 'new', 'prototype', 'sdk', 'settings'])(
    'reject the reserved name %s',
    (key) => {
      expect(projectKeySchema.safeParse(key).success).toBe(false);
    },
  );
});

describe('the create project request', () => {
  it('trims the name', () => {
    expect(createProjectSchema.parse({ key: 'cartly', name: '  Cartly  ' })).toEqual({
      key: 'cartly',
      name: 'Cartly',
    });
  });

  it.each([
    ['one character', 'x'],
    ['100 characters', 'x'.repeat(100)],
    ['100 characters inside spaces', ` ${'x'.repeat(100)} `],
    ['100 emoji: Zod counts characters, not UTF-16 code units', '😀'.repeat(100)],
  ])('accepts a name of %s', (_label, name) => {
    expect(createProjectSchema.safeParse({ key: 'cartly', name }).success).toBe(true);
  });

  it.each([
    ['a missing name', { key: 'cartly' }],
    ['a blank name', { key: 'cartly', name: '   ' }],
    ['a name of 101 characters', { key: 'cartly', name: 'x'.repeat(101) }],
    ['a name of 101 emoji', { key: 'cartly', name: '😀'.repeat(101) }],
    ['a line break in the name', { key: 'cartly', name: 'Cart\nly' }],
    ['a control character in the name', { key: 'cartly', name: 'Cart\u0007ly' }],
    ['an unknown field', { key: 'cartly', name: 'Cartly', owner: 'anna' }],
    ['an invalid key', { key: 'Cartly', name: 'Cartly' }],
  ])('rejects %s', (_label, body) => {
    expect(createProjectSchema.safeParse(body).success).toBe(false);
  });
});

const environment = (key: string): object => ({
  key,
  production: false,
  createdAt: '2026-12-02T10:00:00.000Z',
});

describe('environments', () => {
  it.each(['qa', 'new', 'sdk'])(
    'take %s: any key in the key format, including names reserved for projects',
    (key) => {
      expect(environmentSchema.safeParse(environment(key)).success).toBe(true);
    },
  );

  it('reject a key outside the key format', () => {
    expect(environmentSchema.safeParse(environment('QA')).success).toBe(false);
  });
});
