import { Injectable } from '@nestjs/common';
import type { OpenAPIObject } from '@nestjs/swagger';

// The document is built from the finished application, after DI has created every provider, so
// it cannot be a provider's value: createApp stores it here.
@Injectable()
export class OpenApiDocument {
  private document: OpenAPIObject | undefined;

  set(document: OpenAPIObject): void {
    this.document = document;
  }

  get(): OpenAPIObject {
    if (this.document === undefined) {
      throw new Error('The OpenAPI document is not built yet');
    }
    return this.document;
  }
}
