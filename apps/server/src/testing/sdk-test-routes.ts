import { Controller, Get, Module } from '@nestjs/common';
import { CurrentSdkClient, type SdkClient } from '#src/sdk/sdk-client.js';

// An SDK route for tests only: the real ones come with the configuration endpoints.
@Controller('sdk/test')
class SdkTestController {
  @Get('client')
  client(@CurrentSdkClient() client: SdkClient): SdkClient {
    return client;
  }
}

// The decorator outside /api/v1/sdk/, where the guard sets no client.
@Controller('test/outside-sdk')
class OutsideSdkController {
  @Get('client')
  client(@CurrentSdkClient() client: SdkClient): SdkClient {
    return client;
  }
}

@Module({ controllers: [SdkTestController, OutsideSdkController] })
export class SdkTestModule {}
