import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CACHE_MS, CHECK_TIMEOUT_MS, HealthService } from '#src/health/health.service.js';
import type { ReadinessChecks } from '#src/health/readiness-checks.js';

type Log = (fields: object, message: string) => void;

const logger = {
  setContext: vi.fn<(context: string) => void>(),
  info: vi.fn<Log>(),
  warn: vi.fn<Log>(),
};

function serviceWith(checks: ReadinessChecks): HealthService {
  return new HealthService(checks, logger);
}

type Check = () => Promise<void>;

const up = (): Promise<void> => Promise.resolve();
const down = (): Promise<void> =>
  Promise.reject(
    Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }),
  );
const never = (): Promise<void> => new Promise(() => undefined);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('readiness', () => {
  it('is ready when every check passes', async () => {
    const service = serviceWith({ postgres: up, redis: up });
    await expect(service.readiness()).resolves.toEqual({
      ready: true,
      checks: { postgres: 'ok', redis: 'ok' },
    });
  });

  it('is not ready when a check fails', async () => {
    const service = serviceWith({ postgres: up, redis: down });
    await expect(service.readiness()).resolves.toEqual({
      ready: false,
      checks: { postgres: 'ok', redis: 'down' },
    });
  });

  it('reports a check that never answers as down after its timeout', async () => {
    const service = serviceWith({ postgres: never, redis: up });
    const readiness = service.readiness();
    await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS);
    await expect(readiness).resolves.toEqual({
      ready: false,
      checks: { postgres: 'down', redis: 'ok' },
    });
  });

  it('reuses the result for 5 seconds and checks again after', async () => {
    const postgres = vi.fn<Check>(up);
    const service = serviceWith({ postgres, redis: up });
    await service.readiness();
    await vi.advanceTimersByTimeAsync(CACHE_MS - 1);
    await service.readiness();
    expect(postgres).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await service.readiness();
    expect(postgres).toHaveBeenCalledTimes(2);
  });

  it('runs each check once for concurrent requests', async () => {
    const postgres = vi.fn<Check>(up);
    const redis = vi.fn<Check>(up);
    const service = serviceWith({ postgres, redis });
    const results = await Promise.all([service.readiness(), service.readiness()]);
    expect(results[0]).toBe(results[1]);
    expect(postgres).toHaveBeenCalledTimes(1);
    expect(redis).toHaveBeenCalledTimes(1);
  });
});

describe('readiness logs', () => {
  it('logs a failure once with the error name, code and message', async () => {
    const service = serviceWith({ postgres: down, redis: up });
    await service.readiness();
    await vi.advanceTimersByTimeAsync(CACHE_MS);
    await service.readiness();
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.warn).toHaveBeenCalledWith(
      {
        check: 'postgres',
        error: {
          name: 'Error',
          code: 'ECONNREFUSED',
          message: 'connect ECONNREFUSED 127.0.0.1:5432',
        },
      },
      'Readiness check failed',
    );
  });

  it('logs a recovery once at info', async () => {
    const postgres = vi.fn<Check>(down);
    const service = serviceWith({ postgres, redis: up });
    await service.readiness();
    postgres.mockImplementation(up);
    await vi.advanceTimersByTimeAsync(CACHE_MS);
    await service.readiness();
    await vi.advanceTimersByTimeAsync(CACHE_MS);
    await service.readiness();
    expect(logger.info).toHaveBeenCalledOnce();
    expect(logger.info).toHaveBeenCalledWith({ check: 'postgres' }, 'Readiness check passes again');
  });

  it('logs nothing while every check passes', async () => {
    const service = serviceWith({ postgres: up, redis: up });
    await service.readiness();
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalled();
  });
});
