// Environment IDs are unique, so instances, and test files sharing one Redis, hear only their own.
export function revisionChannel(environmentId: string): string {
  return `revisions:${environmentId}`;
}

// One channel for every environment: revocations are rare, and a stream checks the key ID.
export const REVOKED_KEYS_CHANNEL = 'keys:revoked';
