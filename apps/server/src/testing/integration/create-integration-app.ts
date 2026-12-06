import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { APP_OPTIONS, configureApp, createAdapter } from '#src/app.js';
import { AppModule } from '#src/app.module.js';

// The real application on the real services, with extra modules such as routes only tests need.
export async function createIntegrationApp(
  options: { modules?: Type[] } = {},
): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule, ...(options.modules ?? [])],
  }).compile();
  return configureApp(
    moduleRef.createNestApplication<NestExpressApplication>(createAdapter(), APP_OPTIONS),
  );
}
