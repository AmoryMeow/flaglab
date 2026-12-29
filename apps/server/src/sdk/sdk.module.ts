import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ApiKeysModule } from '#src/api-keys/api-keys.module.js';
import { ConfigModule } from '#src/config/config.module.js';
import { DatabaseModule } from '#src/db/database.module.js';
import { RevisionsModule } from '#src/revisions/revisions.module.js';
import { ConfigStreams } from '#src/sdk/config-streams.js';
import { SdkAuthGuard } from '#src/sdk/sdk-auth.guard.js';
import { SdkConfigController } from '#src/sdk/sdk-config.controller.js';
import { SdkConfigService } from '#src/sdk/sdk-config.service.js';
import { SdkStreamController } from '#src/sdk/sdk-stream.controller.js';

// A global guard that checks the path, so a new SDK route is authenticated without a decorator
// that could be forgotten.
@Module({
  imports: [ApiKeysModule, ConfigModule, DatabaseModule, RevisionsModule],
  controllers: [SdkConfigController, SdkStreamController],
  providers: [{ provide: APP_GUARD, useClass: SdkAuthGuard }, SdkConfigService, ConfigStreams],
})
export class SdkModule {}
