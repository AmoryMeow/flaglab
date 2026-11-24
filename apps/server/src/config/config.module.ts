import { Module } from '@nestjs/common';
import { parseEnv } from '#src/config/env.js';

// The key under which the configuration is stored in the container. `Env` is a type, which does not
// exist at runtime, so it cannot be the key the way a class is; a unique symbol takes its place.
export const CONFIG = Symbol('CONFIG');

@Module({
  providers: [{ provide: CONFIG, useFactory: () => parseEnv(process.env) }],
  exports: [CONFIG],
})
export class ConfigModule {}
