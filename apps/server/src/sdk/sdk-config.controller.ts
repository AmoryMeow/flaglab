import { Controller, Get, Headers, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiResponse } from '@nestjs/swagger';
import { sdkConfigSchema } from '@flaglab/contracts';
import type { Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import { ApiProblemResponse } from '#src/openapi/problem-response.js';
import { CurrentSdkClient, type SdkClient } from '#src/sdk/sdk-client.js';
import { type SdkConfig, SdkConfigService } from '#src/sdk/sdk-config.service.js';
import { configEtag, matchesIfNoneMatch } from '#src/sdk/etag.js';

class SdkConfigDto extends createZodDto(sdkConfigSchema) {}

@Controller('sdk')
@ApiBearerAuth()
export class SdkConfigController {
  constructor(private readonly configs: SdkConfigService) {}

  @Get('config')
  @ApiHeader({
    name: 'If-None-Match',
    required: false,
    description: 'The ETag of the configuration the SDK has.',
  })
  @ApiOkResponse({
    type: SdkConfigDto,
    headers: { ETag: { description: 'Names this configuration.', schema: { type: 'string' } } },
  })
  @ApiResponse({ status: 304, description: 'The configuration named by If-None-Match is current.' })
  @ApiProblemResponse(401, 'The key is missing, unknown or revoked: INVALID_API_KEY')
  @ApiProblemResponse(403, 'A server key was sent by a browser: SERVER_KEY_IN_BROWSER')
  async config(
    @CurrentSdkClient() client: SdkClient,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SdkConfig | undefined> {
    response.setHeader('Cache-Control', 'private, no-cache');
    response.setHeader('Vary', 'Authorization');

    // Express's req.fresh is not used: fetch adds Cache-Control: no-cache to a request that sets
    // If-None-Match itself, and req.fresh then always reports the configuration as stale.
    if (ifNoneMatch !== undefined) {
      const etag = configEtag(
        client.environmentId,
        await this.configs.revision(client.environmentId),
      );
      if (matchesIfNoneMatch(ifNoneMatch, etag)) {
        response.setHeader('ETag', etag);
        response.status(304);
        return undefined;
      }
    }

    const config = await this.configs.config(client.environmentId);
    response.setHeader('ETag', configEtag(client.environmentId, config.revision));
    return config;
  }
}
