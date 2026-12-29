import { describe, expect, it } from 'vitest';
import { configEtag, matchesIfNoneMatch } from '#src/sdk/etag.js';

const PRODUCTION = '00000000-0000-4000-8000-00000000000a';
const STAGING = '00000000-0000-4000-8000-00000000000b';

describe('the ETag of a configuration', () => {
  it('is a quoted tag with the format version, the environment and the revision', () => {
    expect(configEtag(PRODUCTION, 7)).toMatch(/^"1\.[\w-]{16}\.7"$/);
  });

  it('differs between environments at the same revision, and never shows the environment ID', () => {
    expect(configEtag(PRODUCTION, 7)).not.toBe(configEtag(STAGING, 7));
    expect(configEtag(PRODUCTION, 7)).not.toContain(PRODUCTION);
  });

  it('differs between revisions of one environment', () => {
    expect(configEtag(PRODUCTION, 7)).not.toBe(configEtag(PRODUCTION, 8));
  });
});

describe('If-None-Match', () => {
  const etag = configEtag(PRODUCTION, 7);

  it.each([
    ['the tag', etag],
    ['the weak tag', `W/${etag}`],
    ['a list with the tag', `"other", ${etag}`],
    ['a list without spaces', `"other",${etag}`],
    ['*', '*'],
  ])('matches %s', (_label, header) => {
    expect(matchesIfNoneMatch(header, etag)).toBe(true);
  });

  it.each([
    ['no header', undefined],
    ['another tag', configEtag(PRODUCTION, 6)],
    ['the tag without quotes', etag.slice(1, -1)],
    ['an empty header', ''],
  ])('does not match %s', (_label, header) => {
    expect(matchesIfNoneMatch(header, etag)).toBe(false);
  });
});
