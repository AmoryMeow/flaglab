import { Module } from '@nestjs/common';
import { OpenApiController } from '#src/openapi/openapi.controller.js';
import { OpenApiDocument } from '#src/openapi/openapi-document.js';

@Module({
  controllers: [OpenApiController],
  providers: [OpenApiDocument],
})
export class OpenApiModule {}
