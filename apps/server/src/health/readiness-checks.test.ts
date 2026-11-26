import { describe, expect, it, vi } from 'vitest';
import { createReadinessChecks, RedisNotConnectedError } from '#src/health/readiness-checks.js';

type Ping = () => Promise<string>;

const pool = { query: vi.fn<(text: string) => Promise<void>>(() => Promise.resolve()) };
const pong = (): Promise<string> => Promise.resolve('PONG');

function checksWith(redis: {
  status: string;
  ping: Ping;
}): ReturnType<typeof createReadinessChecks> {
  return createReadinessChecks(pool, redis);
}

describe('the readiness checks', () => {
  it('ask PostgreSQL for SELECT 1', async () => {
    await checksWith({ status: 'ready', ping: pong }).postgres();
    expect(pool.query).toHaveBeenCalledWith('SELECT 1');
  });

  it('ping Redis when the client is connected', async () => {
    const ping = vi.fn<Ping>(pong);
    await checksWith({ status: 'ready', ping }).redis();
    expect(ping).toHaveBeenCalledOnce();
  });

  it('fail at once without a command when the Redis client is not connected', async () => {
    const ping = vi.fn<Ping>(pong);
    await expect(checksWith({ status: 'reconnecting', ping }).redis()).rejects.toThrow(
      RedisNotConnectedError,
    );
    expect(ping).not.toHaveBeenCalled();
  });
});
