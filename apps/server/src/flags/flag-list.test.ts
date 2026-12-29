import { describe, expect, it } from 'vitest';
import {
  containsPattern,
  decodeCursor,
  decodeVersionCursor,
  encodeCursor,
  encodeVersionCursor,
  parseVersion,
} from '#src/flags/flag-list.js';

describe('a list cursor', () => {
  it.each(['new-checkout', 'checkout.split-payment', 'a'])('turns back into the key %s', (key) => {
    expect(decodeCursor(encodeCursor(key))).toBe(key);
  });

  it.each([
    ['text that is not base64url', '!!!'],
    ['a key outside the key format', encodeCursor('New Checkout')],
    ['another encoding of the same key', `${encodeCursor('a')}=`],
    ['an empty cursor', ''],
  ])('is refused when it is %s', (_label, cursor) => {
    expect(decodeCursor(cursor)).toBeUndefined();
  });
});

describe('a contains pattern', () => {
  it('matches the text anywhere', () => {
    expect(containsPattern('checkout')).toBe('%checkout%');
  });

  it('matches %, _ and \\ as themselves', () => {
    expect(containsPattern('50%_off\\')).toBe('%50\\%\\_off\\\\%');
  });
});

describe('a version number', () => {
  it.each([
    ['1', 1],
    ['42', 42],
    ['2147483647', 2_147_483_647],
  ])('reads %s', (text, version) => {
    expect(parseVersion(text)).toBe(version);
  });

  it.each(['0', '01', '-1', '1.5', '1e3', ' 1', '2147483648', '99999999999', 'latest', ''])(
    'refuses %j',
    (text) => {
      expect(parseVersion(text)).toBeUndefined();
    },
  );
});

describe('a version cursor', () => {
  it.each([1, 7, 2_147_483_647])('turns back into version %i', (version) => {
    expect(decodeVersionCursor(encodeVersionCursor(version))).toBe(version);
  });

  it.each([
    ['text that is not base64url', '!!!'],
    ['the encoding of something that is not a version', encodeCursor('new-checkout')],
    ['the encoding of version 0', Buffer.from('0').toString('base64url')],
    ['a version with characters base64url decoding skips', `${encodeVersionCursor(12)}!`],
  ])('refuses %s', (_label, cursor) => {
    expect(decodeVersionCursor(cursor)).toBeUndefined();
  });
});
