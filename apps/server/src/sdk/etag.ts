import { createHash } from 'node:crypto';
import { FORMAT_VERSION } from '@flaglab/contracts';

/**
 * One URL serves every environment, so the tag names the environment too, without exposing its ID,
 * and the format version, so a configuration in another format is never taken for this one.
 */
export function configEtag(environmentId: string, revision: number): string {
  const environment = createHash('sha256').update(environmentId).digest('base64url').slice(0, 16);
  return `"${String(FORMAT_VERSION)}.${environment}.${String(revision)}"`;
}

const opaque = (tag: string): string => (tag.startsWith('W/') ? tag.slice(2) : tag);

/** The weak comparison of RFC 9110 for `If-None-Match`: a list of tags, or `*`. */
export function matchesIfNoneMatch(header: string | undefined, etag: string): boolean {
  if (header === undefined) {
    return false;
  }
  return header
    .split(',')
    .map((tag) => tag.trim())
    .some((tag) => tag === '*' || opaque(tag) === opaque(etag));
}
