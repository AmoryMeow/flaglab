import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findMajorChangesets, hasMajor, isBelowOne, readFrontmatter } from './changeset-major.js';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('isBelowOne', () => {
  it('is true for 0.y.z and false from 1.0.0', () => {
    expect(isBelowOne('0.0.0')).toBe(true);
    expect(isBelowOne('0.12.3')).toBe(true);
    expect(isBelowOne('1.0.0')).toBe(false);
    expect(isBelowOne('2.3.4')).toBe(false);
  });
});

const minorChangeset = '---\n"@flaglab/rules": minor\n---\n\nAdd a rule.\n';
const majorChangeset = '---\n"@flaglab/rules": major\n---\n\nBreak the rule format.\n';

describe('readFrontmatter', () => {
  it('returns the lines between the first two --- lines', () => {
    expect(readFrontmatter(minorChangeset)).toBe('"@flaglab/rules": minor');
  });

  it('returns undefined when the text does not start with ---', () => {
    expect(readFrontmatter('# Changesets\n\nSee the docs.\n')).toBeUndefined();
  });

  it('returns undefined when the closing --- is missing', () => {
    expect(readFrontmatter('---\n"@flaglab/rules": major\n\nNo closing line.\n')).toBeUndefined();
  });
});

describe('hasMajor', () => {
  it('is false for minor and patch', () => {
    expect(hasMajor('"@flaglab/rules": minor\n"@flaglab/contracts": patch')).toBe(false);
  });

  it('is true when one of several packages is major', () => {
    expect(hasMajor('"@flaglab/rules": patch\n"@flaglab/contracts": major')).toBe(true);
  });

  it('accepts the bump type with and without quotes', () => {
    expect(hasMajor('"@flaglab/rules": major')).toBe(true);
    expect(hasMajor('"@flaglab/rules": "major"')).toBe(true);
    expect(hasMajor("'@flaglab/rules': 'major'")).toBe(true);
  });
});

describe('findMajorChangesets', () => {
  it('returns files with a major bump below 1.0', () => {
    const changesets = new Map([
      ['brave-cats.md', majorChangeset],
      ['quiet-dogs.md', minorChangeset],
    ]);
    expect(findMajorChangesets(changesets, '0.3.2')).toEqual(['brave-cats.md']);
  });

  it('returns nothing from 1.0', () => {
    expect(findMajorChangesets(new Map([['brave-cats.md', majorChangeset]]), '1.0.0')).toEqual([]);
  });

  it('ignores README.md, non-Markdown files and files without frontmatter', () => {
    const changesets = new Map([
      ['README.md', majorChangeset],
      ['config.json', majorChangeset],
      ['notes.md', '"@flaglab/rules": major\n'],
    ]);
    expect(findMajorChangesets(changesets, '0.3.2')).toEqual([]);
  });

  it('does not count "major" in the summary below the frontmatter', () => {
    const changeset = '---\n"@flaglab/rules": patch\n---\n\nFix a major bug.\n';
    expect(findMajorChangesets(new Map([['small-fix.md', changeset]]), '0.3.2')).toEqual([]);
  });

  it('returns nothing when there are no changesets', () => {
    expect(findMajorChangesets(new Map(), '0.3.2')).toEqual([]);
  });
});

describe('the repository', () => {
  it('has no major changeset below 1.0', async () => {
    const dir = join(root, '.changeset');
    const changesets = new Map<string, string>();
    for (const name of await readdir(dir)) {
      changesets.set(name, await readFile(join(dir, name), 'utf8'));
    }
    const pkg: unknown = JSON.parse(
      await readFile(join(root, 'packages/rules/package.json'), 'utf8'),
    );
    if (typeof pkg !== 'object' || pkg === null || !('version' in pkg)) {
      throw new Error('packages/rules/package.json has no version');
    }
    const { version } = pkg;
    if (typeof version !== 'string') {
      throw new Error('packages/rules/package.json has no version');
    }

    expect(findMajorChangesets(changesets, version)).toEqual([]);
  });
});
