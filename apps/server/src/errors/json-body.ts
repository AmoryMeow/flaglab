import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ErrorRequestHandler } from 'express';
import { ProblemException } from '#src/errors/problem.js';

const field = (error: unknown, name: string): unknown =>
  typeof error === 'object' && error !== null ? Reflect.get(error, name) : undefined;

// Nest turns a parse error into a plain 400 whose message may quote the body, so the parser's
// errors are translated right after it, while their type is still known.
const translateBodyErrors: ErrorRequestHandler = (error: unknown, _req, _res, next) => {
  const type = field(error, 'type');
  const status = field(error, 'status');
  if (type === 'entity.parse.failed') {
    next(new ProblemException(400, 'MALFORMED_JSON', 'The request body is not valid JSON.'));
  } else if (type === 'entity.too.large') {
    next(new ProblemException(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.'));
  } else if (typeof status === 'number' && status >= 400 && status < 500) {
    next(new ProblemException(status, 'HTTP_ERROR'));
  } else {
    next(error);
  }
};

export function useJsonBody(app: NestExpressApplication): void {
  app.useBodyParser('json', { limit: '100kb' });
  app.use(translateBodyErrors);
}
