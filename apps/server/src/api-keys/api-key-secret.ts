import { createHash, randomBytes } from 'node:crypto';
import { API_KEY_PREFIXES } from '@flaglab/contracts';

export type ApiKeyType = keyof typeof API_KEY_PREFIXES;

export type GeneratedApiKey = {
  /** The plaintext key: returned to the caller once, never stored or logged. */
  key: string;
  hash: Buffer;
  hint: string;
};

export function generateApiKey(type: ApiKeyType): GeneratedApiKey {
  const key = API_KEY_PREFIXES[type] + randomBytes(32).toString('base64url');
  return { key, hash: hashApiKey(key), hint: key.slice(-4) };
}

// A fast hash is enough for 256 random bits, and it can be looked up by index (ADR 0006).
export function hashApiKey(key: string): Buffer {
  return createHash('sha256').update(key).digest();
}
