import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type * as express from 'express';

export const SDK_PREFIX = '/api/v1/sdk/';

/** Who sent an SDK request: taken from the stored API key, never from the request itself. */
export type SdkClient = {
  /** The API key, so its streams can be closed when it is revoked. */
  keyId: string;
  projectId: string;
  environmentId: string;
  // A string, not a union: key types are open (ADR 0006).
  keyType: string;
};

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by SdkAuthGuard on every request under /api/v1/sdk/. */
    sdkClient?: SdkClient;
  }
}

// The guard runs before every route under /api/v1/sdk/, so a missing client is a wiring error.
export const CurrentSdkClient = createParamDecorator(
  (_data: unknown, context: ExecutionContext): SdkClient => {
    const { sdkClient } = context.switchToHttp().getRequest<express.Request>();
    if (sdkClient === undefined) {
      throw new Error('CurrentSdkClient is used outside /api/v1/sdk/');
    }
    return sdkClient;
  },
);
