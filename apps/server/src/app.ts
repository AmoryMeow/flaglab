import { type DynamicModule, Module, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from '#src/app.module.js';
import { useJsonBody } from '#src/errors/json-body.js';
import { assignRequestId } from '#src/logging/request-id.js';
import { buildOpenApiDocument } from '#src/openapi/openapi.js';
import { OpenApiDocument } from '#src/openapi/openapi-document.js';

@Module({})
class TestRoot {}

// Tests pass extra modules, such as routes that throw, next to the real application.
export async function createApp(
  options: { modules?: Type[] } = {},
): Promise<NestExpressApplication> {
  const root: Type | DynamicModule =
    options.modules === undefined
      ? AppModule
      : { module: TestRoot, imports: [AppModule, ...options.modules] };
  // Nest calls process.abort() on a startup error by default; throwing lets tests assert on it.
  const app = await NestFactory.create<NestExpressApplication>(root, {
    abortOnError: false,
    // Nest's own console logger stays silent; its startup messages wait for pino.
    logger: false,
    bufferLogs: true,
    bodyParser: false,
  });
  app.useLogger(app.get(Logger));
  app.flushLogs();
  app.disable('x-powered-by');
  app.use(assignRequestId);
  useJsonBody(app);

  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  app.get(OpenApiDocument).set(buildOpenApiDocument(app));

  return app;
}
