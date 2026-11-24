import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '#src/app.js';
import { CONFIG } from '#src/config/config.module.js';
import { InvalidConfigError } from '#src/config/env.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('configuration', () => {
  it('is read from the environment at startup', async () => {
    vi.stubEnv('PORT', '8080');
    vi.stubEnv('LOG_LEVEL', 'debug');
    const app = await createApp();
    expect(app.get(CONFIG)).toEqual({ PORT: 8080, LOG_LEVEL: 'debug' });
    await app.close();
  });

  it('stops the application on an invalid value', async () => {
    vi.stubEnv('PORT', 'abc');
    await expect(createApp()).rejects.toThrow(InvalidConfigError);
  });
});
