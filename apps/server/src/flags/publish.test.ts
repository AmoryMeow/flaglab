import { describe, expect, it } from 'vitest';
import type { flagEnvironments, flags } from '#src/db/schema/index.js';
import { buildSnapshot } from '#src/flags/publish.js';

const FLAG: typeof flags.$inferSelect = {
  id: '00000000-0000-4000-8000-000000000005',
  projectId: '00000000-0000-4000-8000-000000000001',
  key: 'checkout-layout',
  name: 'Checkout layout',
  description: 'Not for SDKs',
  owner: 'Payments',
  type: 'string',
  source: 'admin',
  variants: [
    { key: 'one-page', value: 'One page' },
    { key: 'steps', value: 'Steps' },
  ],
  offVariant: 'one-page',
  salt: 'Jm3x0pQe5kq9VZb1n2sT4w',
  archivedAt: null,
  createdAt: new Date('2026-12-06T10:00:00Z'),
};

const STATE: typeof flagEnvironments.$inferSelect = {
  flagId: FLAG.id,
  environmentId: '00000000-0000-4000-8000-00000000000a',
  enabled: true,
  killedAt: null,
  defaultOutcome: { kind: 'variant', variant: 'steps' },
  rules: [],
  version: 1,
};

describe('buildSnapshot', () => {
  it('keeps only what SDKs receive and adds the minimum format version', () => {
    expect(buildSnapshot(FLAG, STATE)).toEqual({
      key: 'checkout-layout',
      type: 'string',
      variants: FLAG.variants,
      offVariant: 'one-page',
      salt: 'Jm3x0pQe5kq9VZb1n2sT4w',
      enabled: true,
      rules: [],
      defaultOutcome: { kind: 'variant', variant: 'steps' },
      minFormatVersion: 1,
    });
  });

  it('refuses a state that names a variant the flag does not declare', () => {
    expect(() =>
      buildSnapshot(FLAG, { ...STATE, defaultOutcome: { kind: 'variant', variant: 'nope' } }),
    ).toThrow('Variant nope is not declared');
  });
});
