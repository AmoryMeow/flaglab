import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generateApiKey, hashApiKey, isApiKeyFormat } from '#src/api-keys/api-key-secret.js';

describe('generateApiKey', () => {
  it.each(['client', 'server'] as const)('makes a %s key in the key format', (type) => {
    const { key } = generateApiKey(type);
    expect(key).toMatch(new RegExp(`^flaglab_${type}_[A-Za-z0-9_-]{43}$`));
  });

  it('returns the SHA-256 of the whole key and its last 4 characters', () => {
    const { key, hash, hint } = generateApiKey('client');
    expect(hash).toEqual(createHash('sha256').update(key).digest());
    expect(hash).toHaveLength(32);
    expect(hint).toBe(key.slice(-4));
  });

  it('makes a different key every time', () => {
    const keys = new Set(Array.from({ length: 100 }, () => generateApiKey('server').key));
    expect(keys.size).toBe(100);
  });
});

describe('hashApiKey', () => {
  it('hashes the same key to the same bytes', () => {
    const { key, hash } = generateApiKey('server');
    expect(hashApiKey(key)).toEqual(hash);
  });
});

describe('isApiKeyFormat', () => {
  it.each(['client', 'server'] as const)('accepts a generated %s key', (type) => {
    expect(isApiKeyFormat(generateApiKey(type).key)).toBe(true);
  });

  it.each([
    ['an empty string', ''],
    ['another prefix', `flaglab_admin_${'a'.repeat(43)}`],
    ['an uppercase prefix', `FLAGLAB_CLIENT_${'a'.repeat(43)}`],
    ['42 characters after the prefix', `flaglab_client_${'a'.repeat(42)}`],
    ['44 characters after the prefix', `flaglab_client_${'a'.repeat(44)}`],
    ['a character outside base64url', `flaglab_client_${'a'.repeat(42)}+`],
    ['padding', `flaglab_client_${'a'.repeat(42)}=`],
    ['a trailing line break', `flaglab_client_${'a'.repeat(43)}\n`],
  ])('rejects %s', (_label, key) => {
    expect(isApiKeyFormat(key)).toBe(false);
  });
});
