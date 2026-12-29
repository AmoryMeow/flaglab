import { keySchema } from '@flaglab/contracts';

export function encodeCursor(key: string): string {
  return Buffer.from(key).toString('base64url');
}

export function decodeCursor(cursor: string): string | undefined {
  const key = Buffer.from(cursor, 'base64url').toString('utf8');
  // Decoding skips characters outside base64url, so only the exact encoding of a key is accepted.
  return keySchema.safeParse(key).success && encodeCursor(key) === cursor ? key : undefined;
}

export function containsPattern(text: string): string {
  // The backslash goes first, so the backslashes added before % and _ are not escaped again.
  const escaped = text.split('\\').join('\\\\').split('%').join('\\%').split('_').join('\\_');
  return `%${escaped}%`;
}

// The largest value of a PostgreSQL integer column.
const MAX_VERSION = 2_147_483_647;

/** A version number from a path or a cursor, or undefined when the text is not one. */
export function parseVersion(text: string): number | undefined {
  const version = /^[1-9]\d{0,9}$/.test(text) ? Number(text) : Number.NaN;
  return version <= MAX_VERSION ? version : undefined;
}

export function encodeVersionCursor(version: number): string {
  return Buffer.from(String(version)).toString('base64url');
}

export function decodeVersionCursor(cursor: string): number | undefined {
  const version = parseVersion(Buffer.from(cursor, 'base64url').toString('utf8'));
  return version !== undefined && encodeVersionCursor(version) === cursor ? version : undefined;
}
