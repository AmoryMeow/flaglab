import { vi } from 'vitest';

// Port 1 is never open, so a placeholder URL that is used by mistake fails at once.
export const TEST_ENV = {
  PORT: '3000',
  LOG_LEVEL: 'info',
  DATABASE_URL: 'postgres://127.0.0.1:1',
  REDIS_URL: 'redis://127.0.0.1:1',
} as const;

export function stubTestEnv(): void {
  Object.entries(TEST_ENV).forEach(([name, value]) => {
    vi.stubEnv(name, value);
  });
}
