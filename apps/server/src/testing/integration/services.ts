import { vi } from 'vitest';
import { TEST_ENV } from '#src/testing/test-env.js';

// Each test file has its own database and its own prefix for Redis keys and channels, so files run
// in parallel without sharing state.
export type TestServices = { databaseUrl: string; redisUrl: string; redisPrefix: string };

let current: TestServices | undefined;

export function setTestServices(services: TestServices): void {
  current = services;
}

export function testServices(): TestServices {
  if (current === undefined) {
    throw new Error(
      'testServices() works only in hooks and tests: the per-file setup creates the database in beforeAll',
    );
  }
  return current;
}

export function stubIntegrationEnv(): void {
  const { databaseUrl, redisUrl } = testServices();
  Object.entries({ ...TEST_ENV, DATABASE_URL: databaseUrl, REDIS_URL: redisUrl }).forEach(
    ([name, value]) => {
      vi.stubEnv(name, value);
    },
  );
}
