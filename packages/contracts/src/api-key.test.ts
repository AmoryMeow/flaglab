import { describe, expect, it } from 'vitest';
import { apiKeySchema, createApiKeySchema } from '#src/index.js';

describe('the create API key request', () => {
  it.each(['client', 'server'])('accepts the type %s', (type) => {
    expect(createApiKeySchema.parse({ type, name: '  Web app  ' })).toEqual({
      type,
      name: 'Web app',
    });
  });

  it.each([
    ['an unknown type', { type: 'admin', name: 'Web app' }],
    ['a missing type', { name: 'Web app' }],
    ['a blank name', { type: 'client', name: '  ' }],
    ['a name of 101 characters', { type: 'client', name: 'x'.repeat(101) }],
    ['a control character in the name', { type: 'client', name: 'Web\napp' }],
    ['an unknown field', { type: 'client', name: 'Web app', key: 'flaglab_client_x' }],
  ])('rejects %s', (_label, body) => {
    expect(createApiKeySchema.safeParse(body).success).toBe(false);
  });
});

describe('an API key in a response', () => {
  const key = {
    id: '0193a8f2-7c4e-7d3a-9b1f-2c3d4e5f6a7b',
    type: 'client',
    name: 'Web app',
    hint: 'x9Qa',
    createdAt: '2026-12-05T10:00:00.000Z',
    revokedAt: null,
  };

  it('takes a type it does not know, so new key types do not break clients', () => {
    expect(apiKeySchema.safeParse({ ...key, type: 'ci' }).success).toBe(true);
  });

  it('requires revokedAt, which is null rather than missing until the key is revoked', () => {
    const { revokedAt: _, ...withoutRevokedAt } = key;
    expect(apiKeySchema.safeParse(withoutRevokedAt).success).toBe(false);
  });
});
