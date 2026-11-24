import { describe, expect, it } from 'vitest';
import { InvalidConfigError, parseEnv } from '#src/config/env.js';

describe('parseEnv', () => {
  it('applies the defaults', () => {
    expect(parseEnv({})).toEqual({ PORT: 3000, LOG_LEVEL: 'info' });
  });

  it('reads the variables', () => {
    expect(parseEnv({ PORT: '8080', LOG_LEVEL: 'debug' })).toEqual({
      PORT: 8080,
      LOG_LEVEL: 'debug',
    });
  });

  it.each([
    ['not a number', { PORT: 'abc' }, 'PORT'],
    ['out of range', { PORT: '70000' }, 'PORT'],
    ['not an integer', { PORT: '80.5' }, 'PORT'],
    ['in hexadecimal', { PORT: '0x1F90' }, 'PORT'],
    ['with spaces', { PORT: ' 80 ' }, 'PORT'],
    ['an unknown log level', { LOG_LEVEL: 'verbose' }, 'LOG_LEVEL'],
  ])('rejects %s and names the variable', (_label, source, name) => {
    expect(() => parseEnv(source)).toThrow(InvalidConfigError);
    expect(() => parseEnv(source)).toThrow(new RegExp(`^ {2}${name}: `, 'm'));
  });

  it('treats an empty value as unset', () => {
    expect(parseEnv({ PORT: '', LOG_LEVEL: '' })).toEqual({ PORT: 3000, LOG_LEVEL: 'info' });
  });

  it.each([{ PORT: 'secret-1234' }, { LOG_LEVEL: 'secret-1234' }])(
    'never prints the value of %o',
    (source) => {
      expect(() => parseEnv(source)).toThrow(
        expect.objectContaining({ message: expect.not.stringContaining('secret-1234') }),
      );
    },
  );
});
