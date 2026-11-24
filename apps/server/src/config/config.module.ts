import { Module } from '@nestjs/common';
import { parseEnv } from '#src/config/env.js';

export const CONFIG = Symbol('CONFIG');

@Module({
  providers: [{ provide: CONFIG, useFactory: () => parseEnv(process.env) }],
  exports: [CONFIG],
})
export class ConfigModule {}
