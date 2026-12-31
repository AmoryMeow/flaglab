// Lint stops sdk-js from importing zod itself; this also follows what its imports import.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'packages/sdk-js/dist');

/** Reads a string from the package.json of a directory, such as its `imports` for `#src/*.js`. */
function packageField(directory: string, ...keys: readonly string[]): string | undefined {
  let value: unknown = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
  for (const key of keys) {
    value = typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
  }
  return typeof value === 'string' ? value : undefined;
}

function packageRoot(file: string): string {
  let directory = dirname(file);
  while (!existsSync(join(directory, 'package.json'))) {
    directory = dirname(directory);
  }
  return directory;
}

/** Resolves a specifier the way Node does for these packages, or returns undefined for npm ones. */
function resolveImport(specifier: string, from: string): string | undefined {
  if (specifier.startsWith('.')) {
    return resolve(dirname(from), specifier);
  }
  if (specifier.startsWith('#src/')) {
    const root = packageRoot(from);
    const target = packageField(root, 'imports', '#src/*.js', 'default');
    if (target === undefined) {
      throw new Error(`${relative(ROOT, root)} does not map #src/*.js`);
    }
    return join(root, target.split('*').join(specifier.slice('#src/'.length, -'.js'.length)));
  }
  const match = /^@flaglab\/([^/]+)(\/.*)?$/.exec(specifier);
  if (match?.[1] === undefined) {
    return undefined;
  }
  const root = join(ROOT, 'packages', match[1]);
  const target = packageField(root, 'exports', `.${match[2] ?? ''}`, 'import');
  if (target === undefined) {
    throw new Error(`${specifier} is not exported`);
  }
  return join(root, target);
}

function bundledModules(entry: string): { files: string[]; external: string[] } {
  const files = new Set<string>();
  const external = new Set<string>();
  const pending = [join(DIST, entry)];
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (files.has(file)) {
      continue;
    }
    files.add(file);
    const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true);
    for (const { fileName: specifier } of importedFiles) {
      const target = resolveImport(specifier, file);
      if (target === undefined) {
        external.add(specifier);
      } else {
        pending.push(target);
      }
    }
  }
  return {
    files: [...files].map((file) => relative(ROOT, file)).toSorted(),
    external: [...external],
  };
}

describe('the built sdk-js', () => {
  it('imports no npm package, so no zod, through any of its modules', () => {
    const { files, external } = bundledModules('index.js');

    expect(external).toStrictEqual([]);
    expect(files).toContain('packages/rules/dist/index.js');
    expect(files).toContain('packages/contracts/dist/envelope.js');
    expect(files).not.toContain('packages/contracts/dist/index.js');
  });

  it('imports no npm package other than react through its React entry point', () => {
    const { files, external } = bundledModules('react/index.js');

    expect(external.filter((name) => name !== 'react' && !name.startsWith('react/'))).toStrictEqual(
      [],
    );
    expect(external).toContain('react');
    expect(files).toContain('packages/sdk-js/dist/react/use-flag.js');
  });
});
