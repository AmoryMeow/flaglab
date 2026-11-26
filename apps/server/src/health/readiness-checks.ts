export const READINESS_CHECKS = Symbol('READINESS_CHECKS');

export type CheckName = 'postgres' | 'redis';

// A check resolves when the service answers and rejects with the reason when it does not.
export type ReadinessChecks = Record<CheckName, () => Promise<unknown>>;

export class RedisNotConnectedError extends Error {
  override readonly name = 'RedisNotConnectedError';
}

// Only what the checks use, so tests can pass plain objects; Pool and Redis fit these types.
type Queryable = { query: (text: string) => Promise<unknown> };
type Pingable = { readonly status: string; ping: () => Promise<unknown> };

export function createReadinessChecks(pool: Queryable, redis: Pingable): ReadinessChecks {
  return {
    postgres: () => pool.query('SELECT 1'),
    redis: async () => {
      // ioredis queues commands while disconnected, so a PING would wait for the reconnect.
      if (redis.status === 'ready') {
        return redis.ping();
      } else {
        throw new RedisNotConnectedError(`The Redis client is ${redis.status}`);
      }
    },
  };
}
