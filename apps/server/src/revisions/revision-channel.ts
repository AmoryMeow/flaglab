// Environment IDs are unique, so instances, and test files sharing one Redis, hear only their own.
export function revisionChannel(environmentId: string): string {
  return `revisions:${environmentId}`;
}
