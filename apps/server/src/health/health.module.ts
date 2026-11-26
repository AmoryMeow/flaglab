import { Module } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { DatabaseModule, PG_POOL } from '#src/db/database.module.js';
import { HealthController } from '#src/health/health.controller.js';
import { HealthService } from '#src/health/health.service.js';
import { createReadinessChecks, READINESS_CHECKS } from '#src/health/readiness-checks.js';
import { REDIS, RedisModule } from '#src/redis/redis.module.js';

@Module({
  imports: [DatabaseModule, RedisModule],
  controllers: [HealthController],
  providers: [
    HealthService,
    {
      provide: READINESS_CHECKS,
      inject: [PG_POOL, REDIS],
      useFactory: (pool: Pool, redis: Redis) => createReadinessChecks(pool, redis),
    },
  ],
})
export class HealthModule {}
