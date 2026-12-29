import type { RequestHandler } from 'express';
import { SDK_PREFIX } from '#src/sdk/sdk-client.js';

// Client keys are public and SDK endpoints read no cookies, so any origin may call them (ADR 0008).
// This runs before the SDK guard: a preflight carries no key, and a browser can only read a 401 or
// 403 that has these headers.
export const sdkCors: RequestHandler = (req, res, next) => {
  if (!req.path.startsWith(SDK_PREFIX)) {
    next();
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'OPTIONS') {
    res.setHeader('Access-Control-Expose-Headers', 'ETag, Retry-After, X-Request-Id');
    next();
    return;
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, If-None-Match');
  res.setHeader('Access-Control-Max-Age', '7200');
  res.status(204).end();
};
