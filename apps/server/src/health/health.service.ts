import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import {
  type CheckName,
  READINESS_CHECKS,
  type ReadinessChecks,
} from '#src/health/readiness-checks.js';

export const CHECK_TIMEOUT_MS = 1000;
export const CACHE_MS = 5000;

export type CheckStatus = 'ok' | 'down';

export type Readiness = { ready: boolean; checks: Record<CheckName, CheckStatus> };

// Only what the service uses, so tests can pass a plain object; PinoLogger fits this type.
type ReadinessLogger = {
  setContext: (context: string) => void;
  info: (fields: object, message: string) => void;
  warn: (fields: object, message: string) => void;
};

export class CheckTimeoutError extends Error {
  override readonly name = 'CheckTimeoutError';
}

@Injectable()
export class HealthService {
  private cached: { readiness: Readiness; at: number } | undefined;
  private running: Promise<Readiness> | undefined;
  // Before the first check, a service is assumed up, so the first failure is logged.
  private readonly last: Record<CheckName, CheckStatus> = { postgres: 'ok', redis: 'ok' };

  constructor(
    @Inject(READINESS_CHECKS) private readonly checks: ReadinessChecks,
    @Inject(PinoLogger) private readonly logger: ReadinessLogger,
  ) {
    logger.setContext(HealthService.name);
  }

  readiness(): Promise<Readiness> {
    if (this.cached !== undefined && Date.now() - this.cached.at < CACHE_MS) {
      return Promise.resolve(this.cached.readiness);
    }
    this.running ??= this.checkAll().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async checkAll(): Promise<Readiness> {
    const [postgres, redis] = await Promise.all([this.check('postgres'), this.check('redis')]);
    const readiness = { ready: postgres === 'ok' && redis === 'ok', checks: { postgres, redis } };
    this.cached = { readiness, at: Date.now() };
    return readiness;
  }

  private async check(name: CheckName): Promise<CheckStatus> {
    try {
      await withTimeout(this.checks[name](), CHECK_TIMEOUT_MS);
      this.record(name, 'ok');
      return 'ok';
    } catch (error) {
      this.record(name, 'down', error);
      return 'down';
    }
  }

  private record(name: CheckName, status: CheckStatus, error?: unknown): void {
    if (this.last[name] === status) {
      return;
    }
    this.last[name] = status;
    if (status === 'ok') {
      this.logger.info({ check: name }, 'Readiness check passes again');
    } else {
      this.logger.warn({ check: name, error: describe(error) }, 'Readiness check failed');
    }
  }
}

async function withTimeout(promise: Promise<unknown>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new CheckTimeoutError(`No answer within ${ms} ms`));
    }, ms);
  });

  try {
    await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// Not pino's error serializer: a stack says nothing about a service being down.
function describe(error: unknown): { name: string; code?: unknown; message: string } {
  return error instanceof Error
    ? { name: error.name, code: Reflect.get(error, 'code'), message: error.message }
    : { name: typeof error, message: String(error) };
}
