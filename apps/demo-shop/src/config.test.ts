import { describe, expect, it } from 'vitest';
import { readConfig } from './config.js';

const KEY = 'flaglab_client_abc123';
const URL = 'http://127.0.0.1:3000';

describe('readConfig', () => {
  it('connects with a client key and an http URL', () => {
    expect(readConfig({ VITE_FLAGLAB_CLIENT_KEY: KEY, VITE_FLAGLAB_URL: URL })).toEqual({
      connected: true,
      key: KEY,
      url: URL,
    });
  });

  it('names both variables when nothing is set', () => {
    expect(readConfig({})).toEqual({
      connected: false,
      problems: ['VITE_FLAGLAB_URL is not set.', 'VITE_FLAGLAB_CLIENT_KEY is not set.'],
    });
  });

  it.each([
    ['not a URL', 'flags.example.com'],
    ['another protocol', 'ftp://flags.example.com'],
  ])('refuses a URL that is %s', (_, url) => {
    expect(readConfig({ VITE_FLAGLAB_CLIENT_KEY: KEY, VITE_FLAGLAB_URL: url })).toEqual({
      connected: false,
      problems: ['VITE_FLAGLAB_URL is not an http or https URL.'],
    });
  });

  it('refuses a server key without repeating it', () => {
    const serverKey = 'flaglab_server_secret';
    const config = readConfig({ VITE_FLAGLAB_CLIENT_KEY: serverKey, VITE_FLAGLAB_URL: URL });

    expect(config).toEqual({
      connected: false,
      problems: [
        'VITE_FLAGLAB_CLIENT_KEY is not a client key: it must start with flaglab_client_.',
      ],
    });
    expect(JSON.stringify(config)).not.toContain('secret');
  });

  it('treats a value that is not a string as missing', () => {
    expect(readConfig({ VITE_FLAGLAB_CLIENT_KEY: true, VITE_FLAGLAB_URL: 3000 })).toMatchObject({
      connected: false,
      problems: ['VITE_FLAGLAB_URL is not set.', 'VITE_FLAGLAB_CLIENT_KEY is not set.'],
    });
  });
});
