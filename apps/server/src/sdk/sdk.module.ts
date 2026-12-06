import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ApiKeysModule } from '#src/api-keys/api-keys.module.js';
import { SdkAuthGuard } from '#src/sdk/sdk-auth.guard.js';

// A global guard that checks the path, so a new SDK route is authenticated without a decorator
// that could be forgotten.
@Module({
  imports: [ApiKeysModule],
  providers: [{ provide: APP_GUARD, useClass: SdkAuthGuard }],
})
export class SdkModule {}
