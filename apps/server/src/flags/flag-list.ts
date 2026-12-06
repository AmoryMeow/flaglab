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
