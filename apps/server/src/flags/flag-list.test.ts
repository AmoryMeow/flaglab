import { describe, expect, it } from 'vitest';
import { containsPattern, decodeCursor, encodeCursor } from '#src/flags/flag-list.js';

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
