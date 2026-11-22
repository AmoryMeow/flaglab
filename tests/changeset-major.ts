export function isBelowOne(version: string): boolean {
  const [major] = version.split('.');
  return major === '0';
}

export function readFrontmatter(text: string): string | undefined {
  const lines = text.split('\n');

  if (lines[0]?.trim() !== '---') {
    return undefined;
  }

  const end = lines.findIndex((value, index) => index > 0 && value.trim() === '---');

  if (end === -1) {
    return undefined;
  }

  return lines.slice(1, end).join('\n');
}

export function hasMajor(frontmatter: string): boolean {
  return frontmatter.split('\n').some((line) => {
    const bump = line.split(':').at(-1)?.trim().replaceAll('"', '').replaceAll("'", '');
    return bump === 'major';
  });
}

export function findMajorChangesets(
  changesets: ReadonlyMap<string, string>,
  version: string,
): string[] {
  if (!isBelowOne(version)) return [];

  const result: string[] = [];

  for (const [name, text] of changesets) {
    if (!name.endsWith('.md') || name === 'README.md') {
      continue;
    }

    const frontmatter = readFrontmatter(text);
    if (frontmatter === undefined) {
      continue;
    }
    if (hasMajor(frontmatter)) {
      result.push(name);
    }
  }

  return result;
}
