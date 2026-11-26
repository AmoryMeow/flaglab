import type { NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from '#src/app.module.js';
import { useJsonBody } from '#src/errors/json-body.js';
import { assignRequestId } from '#src/logging/request-id.js';
import { buildOpenApiDocument } from '#src/openapi/openapi.js';
import { OpenApiDocument } from '#src/openapi/openapi-document.js';

export const APP_OPTIONS: NestApplicationOptions = {
  // Nest calls process.abort() on a startup error by default; throwing lets tests assert on it.
  abortOnError: false,
  // Nest's own console logger stays silent; its startup messages wait for pino.
  logger: false,
  bufferLogs: true,
  bodyParser: false,
};

export async function createApp(): Promise<NestExpressApplication> {
  return configureApp(await NestFactory.create<NestExpressApplication>(AppModule, APP_OPTIONS));
}

// Shared with the tests, which build the application with replaced providers.
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  app.useLogger(app.get(Logger));
  app.flushLogs();
  app.disable('x-powered-by');
  app.use(assignRequestId);
  useJsonBody(app);

  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  app.get(OpenApiDocument).set(buildOpenApiDocument(app));

  return app;
}
