import type { IncomingMessage } from 'node:http';
import { Module } from '@nestjs/common';
import type { Request } from 'express';
import { LoggerModule } from 'nestjs-pino';
import { stdTimeFunctions } from 'pino';
import type { Options } from 'pino-http';
import { CONFIG, ConfigModule } from '#src/config/config.module.js';
import type { Env } from '#src/config/env.js';
import { errorFields } from '#src/logging/error-fields.js';

const HEALTH_PATHS = new Set(['/healthz', '/readyz']);

const baseOptions = {
  // Not pino's own file descriptor, so tests can read the lines.
  stream: process.stdout,
  // No host name or process ID: a laptop's host name is personal data.
  base: null,
  timestamp: stdTimeFunctions.isoTime,
  formatters: { level: (label: string) => ({ level: label }) },
  // Platform probes call these every few seconds.
  autoLogging: {
    ignore: (req: IncomingMessage) => HEALTH_PATHS.has((req.url ?? '').split('?')[0] ?? ''),
  },
  // Express matches the route after this middleware, so the pattern is read when the response ends.
  customSuccessObject: (req: IncomingMessage, _res: unknown, line: object) => ({
    ...line,
    route: routeOf(req),
  }),
  customErrorObject: (req: IncomingMessage, _res: unknown, _error: Error, line: object) => ({
    ...line,
    route: routeOf(req),
  }),
} satisfies Options;

function routeOf(req: IncomingMessage): unknown {
  const route: unknown = Reflect.get(req, 'route');
  return typeof route === 'object' && route !== null ? Reflect.get(route, 'path') : undefined;
}

type SerializedRequest = { id: unknown; method: string; raw: Request };
type SerializedResponse = { statusCode: number };

@Module({
  imports: [
    LoggerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [CONFIG],
      useFactory: (config: Env) => ({
        pinoHttp: {
          ...baseOptions,
          level: config.LOG_LEVEL,
          serializers: {
            req: (req: SerializedRequest) => ({
              id: req.id,
              method: req.method,
              path: req.raw.path,
            }),
            res: (res: SerializedResponse) => ({
              statusCode: res.statusCode,
            }),
            err: errorFields,
          },
        },
      }),
    }),
  ],
})
export class LoggingModule {}
