import { Module } from '@nestjs/common';
import { ApiKeysModule } from '#src/api-keys/api-keys.module.js';
import { ConfigModule } from '#src/config/config.module.js';
import { DatabaseModule } from '#src/db/database.module.js';
import { HealthModule } from '#src/health/health.module.js';
import { LoggingModule } from '#src/logging/logging.module.js';
import { ErrorsModule } from '#src/errors/errors.module.js';
import { FlagsModule } from '#src/flags/flags.module.js';
import { OpenApiModule } from '#src/openapi/openapi.module.js';
import { ProjectsModule } from '#src/projects/projects.module.js';
import { RedisModule } from '#src/redis/redis.module.js';
import { SdkModule } from '#src/sdk/sdk.module.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    RedisModule,
    LoggingModule,
    ErrorsModule,
    HealthModule,
    OpenApiModule,
    ProjectsModule,
    ApiKeysModule,
    FlagsModule,
    SdkModule,
  ],
})
export class AppModule {}
