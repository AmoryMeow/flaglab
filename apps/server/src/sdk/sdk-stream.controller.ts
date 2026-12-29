import { Controller, type MessageEvent, Res, Sse, SseSignal } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProduces } from '@nestjs/swagger';
import type { Response } from 'express';
import type { Observable } from 'rxjs';
import { ProblemException } from '#src/errors/problem.js';
import { ApiProblemResponse } from '#src/openapi/problem-response.js';
import { ConfigStreams, StreamUnavailableException } from '#src/sdk/config-streams.js';
import { CurrentSdkClient, type SdkClient } from '#src/sdk/sdk-client.js';

// Seconds; SDKs add jitter, so refused clients do not all come back at once.
const RETRY_AFTER = '10';

@Controller('sdk')
@ApiBearerAuth()
export class SdkStreamController {
  constructor(private readonly streams: ConfigStreams) {}

  @Sse('stream')
  @ApiProduces('text/event-stream')
  @ApiOkResponse({
    description:
      'Server-sent events. The headers are sent once updates are heard: fetch `GET /api/v1/sdk/config` with `If-None-Match` then. ' +
      'Each later change sends a `config` event whose data is the payload of `GET /api/v1/sdk/config` and whose `id` is its `revision`; ' +
      'ignore one whose `revision` is not newer than yours. A comment is sent every 15 seconds.',
    content: { 'text/event-stream': { schema: { type: 'string' } } },
  })
  @ApiProblemResponse(
    401,
    'The key is missing, unknown or revoked: INVALID_API_KEY. A stream ends when its key is revoked or rotated, and reconnecting then answers 401.',
  )
  @ApiProblemResponse(403, 'A server key was sent by a browser: SERVER_KEY_IN_BROWSER')
  @ApiProblemResponse(
    503,
    'Updates cannot be delivered now, or the server holds as many streams as it accepts: STREAM_UNAVAILABLE. Retry after `Retry-After` seconds, and fetch the configuration meanwhile.',
  )
  async stream(
    @CurrentSdkClient() client: SdkClient,
    @SseSignal() signal: AbortSignal,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Observable<MessageEvent>> {
    try {
      return await this.streams.open(client, signal);
    } catch (error) {
      if (error instanceof StreamUnavailableException) {
        response.setHeader('Retry-After', RETRY_AFTER);
      } else if (error instanceof ProblemException && error.status === 401) {
        // The key was revoked after the SDK guard checked it; RFC 6750 names the scheme.
        response.setHeader('WWW-Authenticate', 'Bearer');
      }
      throw error;
    }
  }
}
