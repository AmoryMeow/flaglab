import { Module } from '@nestjs/common';
import { ConfigModule } from '#src/config/config.module.js';
import { HealthModule } from '#src/health/health.module.js';

@Module({
  imports: [ConfigModule, HealthModule],
})
export class AppModule {}
