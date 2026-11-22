import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from '#src/index.js';

describe('@flaglab/rules', () => {
  it('exposes its entry point', () => {
    expect(PACKAGE_NAME).toBe('@flaglab/rules');
  });
});
