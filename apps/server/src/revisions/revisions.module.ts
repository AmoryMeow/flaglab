import { Module } from '@nestjs/common';
import { Redis } from 'ioredis';
import { CONFIG, ConfigModule } from '#src/config/config.module.js';
import type { Env } from '#src/config/env.js';
import { DatabaseModule } from '#src/db/database.module.js';
import { RedisModule } from '#src/redis/redis.module.js';
import { RevisionAnnouncer } from '#src/revisions/revision-announcer.js';
import { REDIS_SUBSCRIBER, RevisionSubscriber } from '#src/revisions/revision-subscriber.js';

@Module({
  imports: [ConfigModule, DatabaseModule, RedisModule],
  providers: [
    {
      provide: REDIS_SUBSCRIBER,
      inject: [CONFIG],
      // Without the offline queue a subscription fails at once while Redis is down, instead of
      // waiting for a reconnect, so a stream can be refused rather than left hanging.
      useFactory: (config: Env) =>
        new Redis(config.REDIS_URL, { lazyConnect: true, enableOfflineQueue: false }),
    },
    RevisionAnnouncer,
    RevisionSubscriber,
  ],
  exports: [RevisionAnnouncer, RevisionSubscriber],
})
export class RevisionsModule {}
