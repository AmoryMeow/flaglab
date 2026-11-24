import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

const VALID_REQUEST_ID = /^[\w.-]{1,128}$/;

// An invalid incoming ID could forge or bloat log lines.
export function requestIdFrom(header: string | readonly string[] | undefined): string {
  return typeof header === 'string' && VALID_REQUEST_ID.test(header) ? header : randomUUID();
}

// Runs before the body parser, so a request it rejects still has an ID; pino-http keeps req.id.
export const assignRequestId: RequestHandler = (req, res, next) => {
  req.id = requestIdFrom(req.headers['x-request-id']);
  res.setHeader('X-Request-Id', req.id);
  next();
};
