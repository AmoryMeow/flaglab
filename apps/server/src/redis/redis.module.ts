import { Inject, Module, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';
import { CONFIG, ConfigModule } from '#src/config/config.module.js';
import type { Env } from '#src/config/env.js';
import { CLIENT_CLOSE_MS, waitAtMost } from '#src/lifecycle/wait-at-most.js';

export const REDIS = Symbol('REDIS');

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: REDIS,
      inject: [CONFIG],
      useFactory: (config: Env) => new Redis(config.REDIS_URL, { lazyConnect: true }),
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnModuleInit, OnApplicationShutdown {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly logger: PinoLogger,
  ) {
    logger.setContext(RedisModule.name);
    // ioredis reports every reconnect attempt while Redis is down; readiness logs the change of state once.
    redis.on('error', (error) => {
      logger.debug({ err: error }, 'Redis connection attempt failed');
    });
  }

  onModuleInit(): void {
    // ioredis keeps reconnecting after the first attempt fails, so startup does not wait for it.
    this.redis.connect().catch(() => undefined);
  }

  async onApplicationShutdown(): Promise<void> {
    // QUIT on a client that is not connected starts a connection, and a hung server never answers it.
    if (this.redis.status === 'ready') {
      await waitAtMost(this.redis.quit(), CLIENT_CLOSE_MS);
    }
    if (this.redis.status !== 'end') {
      this.redis.disconnect();
    }
  }
}
