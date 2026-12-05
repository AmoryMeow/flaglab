import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generateApiKey, hashApiKey } from '#src/api-keys/api-key-secret.js';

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
