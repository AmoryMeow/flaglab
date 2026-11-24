import { Module } from '@nestjs/common';
import { ConfigModule } from '#src/config/config.module.js';
import { HealthModule } from '#src/health/health.module.js';
import { LoggingModule } from '#src/logging/logging.module.js';
import { ErrorsModule } from '#src/errors/errors.module.js';
import { OpenApiModule } from '#src/openapi/openapi.module.js';

@Module({
  imports: [ConfigModule, LoggingModule, ErrorsModule, HealthModule, OpenApiModule],
})
export class AppModule {}
