import { describe, expect, it } from 'vitest';
import { InvalidConfigError, parseEnv, parseMigrationEnv } from '#src/config/env.js';

const urls = {
  DATABASE_URL: 'postgres://flaglab:flaglab@127.0.0.1:5432/flaglab',
  REDIS_URL: 'redis://127.0.0.1:6379',
};

describe('parseEnv', () => {
  it('applies the defaults', () => {
    expect(parseEnv({ ...urls })).toEqual({
      PORT: 3000,
      LOG_LEVEL: 'info',
      SDK_STREAM_LIMIT: 10_000,
      ...urls,
    });
  });

  it('reads the variables', () => {
    expect(parseEnv({ PORT: '8080', LOG_LEVEL: 'debug', SDK_STREAM_LIMIT: '50', ...urls })).toEqual(
      {
        PORT: 8080,
        LOG_LEVEL: 'debug',
        SDK_STREAM_LIMIT: 50,
        ...urls,
      },
    );
  });

  it.each([
    ['not a number', { PORT: 'abc', ...urls }, 'PORT'],
    ['out of range', { PORT: '70000', ...urls }, 'PORT'],
    ['not an integer', { PORT: '80.5', ...urls }, 'PORT'],
    ['in hexadecimal', { PORT: '0x1F90', ...urls }, 'PORT'],
    ['with spaces', { PORT: ' 80 ', ...urls }, 'PORT'],
    ['an unknown log level', { LOG_LEVEL: 'verbose', ...urls }, 'LOG_LEVEL'],
    ['a stream limit of 0', { SDK_STREAM_LIMIT: '0', ...urls }, 'SDK_STREAM_LIMIT'],
    [
      'a stream limit that is not a number',
      { SDK_STREAM_LIMIT: 'many', ...urls },
      'SDK_STREAM_LIMIT',
    ],
    ['a missing DATABASE_URL', { REDIS_URL: urls.REDIS_URL }, 'DATABASE_URL'],
    [
      'a DATABASE_URL of another database',
      { ...urls, DATABASE_URL: 'mysql://u:p@h/db' },
      'DATABASE_URL',
    ],
    ['a REDIS_URL over HTTP', { ...urls, REDIS_URL: 'http://127.0.0.1:6379' }, 'REDIS_URL'],
    [
      'a DATABASE_URL with one slash and so no host',
      { ...urls, DATABASE_URL: 'postgres:/db.example.com/flaglab' },
      'DATABASE_URL',
    ],
    ['a DATABASE_URL without a host', { ...urls, DATABASE_URL: 'postgres:' }, 'DATABASE_URL'],
    ['a REDIS_URL without a host', { ...urls, REDIS_URL: 'redis:' }, 'REDIS_URL'],
  ])('rejects %s and names the variable', (_label, source, name) => {
    expect(() => parseEnv(source)).toThrow(InvalidConfigError);
    expect(() => parseEnv(source)).toThrow(new RegExp(`^ {2}${name}: `, 'm'));
  });

  it('treats an empty value as unset', () => {
    expect(parseEnv({ PORT: '', LOG_LEVEL: '', SDK_STREAM_LIMIT: '', ...urls })).toEqual({
      PORT: 3000,
      LOG_LEVEL: 'info',
      SDK_STREAM_LIMIT: 10_000,
      ...urls,
    });
  });

  it.each([
    { PORT: 'secret-1234' },
    { LOG_LEVEL: 'secret-1234' },
    { ...urls, DATABASE_URL: 'mysql://u:secret-1234@h/db' },
    { ...urls, REDIS_URL: 'http://:secret-1234@h:6379' },
  ])('never prints the value of %o', (source) => {
    expect(() => parseEnv(source)).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('secret-1234') }),
    );
  });
});

describe('parseMigrationEnv', () => {
  it('reads only DATABASE_URL', () => {
    expect(parseMigrationEnv({ DATABASE_URL: urls.DATABASE_URL })).toEqual({
      DATABASE_URL: urls.DATABASE_URL,
    });
  });

  it('rejects an invalid DATABASE_URL without printing it', () => {
    const source = { DATABASE_URL: 'mysql://u:secret-1234@h/db' };
    expect(() => parseMigrationEnv(source)).toThrow(/^ {2}DATABASE_URL: /m);
    expect(() => parseMigrationEnv(source)).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('secret-1234') }),
    );
  });
});
