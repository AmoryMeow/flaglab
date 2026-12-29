import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { hashApiKey, isApiKeyFormat } from '#src/api-keys/api-key-secret.js';
import { ApiKeysService } from '#src/api-keys/api-keys.service.js';
import { ProblemException } from '#src/errors/problem.js';
import { SDK_PREFIX } from '#src/sdk/sdk-client.js';

@Injectable()
export class SdkAuthGuard implements CanActivate {
  constructor(private readonly apiKeys: ApiKeysService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();

    if (!request.path.startsWith(SDK_PREFIX)) {
      return true;
    }

    const match = /^bearer +(\S+)$/i.exec(request.headers.authorization ?? '');
    const key: string | undefined = match?.[1];

    if (key === undefined) {
      throw this.invalidKey(response);
    }

    if (!isApiKeyFormat(key)) {
      throw this.invalidKey(response);
    }

    const client = await this.apiKeys.findActiveByHash(hashApiKey(key));
    if (client === undefined) {
      throw this.invalidKey(response);
    }

    if (
      client.keyType === 'server' &&
      (request.headers.origin !== undefined || request.headers['sec-fetch-site'] !== undefined)
    ) {
      throw new ProblemException(
        403,
        'SERVER_KEY_IN_BROWSER',
        'This server key was sent by a browser, so treat it as leaked: rotate it, and use a client key in browser code.',
      );
    }

    request.sdkClient = client;
    return true;
  }

  // RFC 6750: a 401 names the scheme. A missing, malformed, unknown and revoked key look the same,
  // so a caller learns nothing about which keys exist.
  private invalidKey(response: Response): ProblemException {
    response.setHeader('WWW-Authenticate', 'Bearer');
    return new ProblemException(401, 'INVALID_API_KEY');
  }
}
