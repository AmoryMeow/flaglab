import { Controller, Get } from '@nestjs/common';
import { ApiExcludeController, type OpenAPIObject } from '@nestjs/swagger';
import { OpenApiDocument } from '#src/openapi/openapi-document.js';

@ApiExcludeController()
@Controller()
export class OpenApiController {
  constructor(private readonly doc: OpenApiDocument) {}

  @Get('openapi.json')
  document(): OpenAPIObject {
    return this.doc.get();
  }
}
