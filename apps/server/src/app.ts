import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '#src/app.module.js';

// main.ts and the request tests build the application the same way, so tests cover the real setup.
export async function createApp(): Promise<NestExpressApplication> {
  // By default Nest calls process.abort() when startup fails; throwing lets main.ts exit with the
  // error and lets tests assert on it.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { abortOnError: false });
  app.disable('x-powered-by');
  return app;
}
