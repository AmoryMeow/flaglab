import { murmur3 } from '#src/murmur3.js';
import { encodeUtf8 } from '#src/utf8.js';

export const BUCKET_COUNT = 10_000;

/** The bucketing algorithm implemented here; a configuration without an algorithm field means 1 (ADR 0002). */
export const BUCKETING_ALGORITHM = 1;

/**
 * The bucket, from 0 to 9999, of a subject in a rollout (ADR 0002).
 * `subjectId` is the value of the rollout's bucketing key; `salt` is the rollout's salt or the flag's.
 */
export function bucket(salt: string, subjectId: string): number {
  return murmur3(encodeUtf8(`${salt}:${subjectId}`), 0) % BUCKET_COUNT;
}
