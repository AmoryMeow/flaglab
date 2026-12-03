import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { ProblemDto } from '#src/openapi/problem-response.js';

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder().setTitle('Flaglab').setVersion('1').build();
  // Listed even when no route declares a problem response, so clients always get the schema.
  const doc = SwaggerModule.createDocument(app, config, { extraModels: [ProblemDto] });
  return cleanupOpenApiDoc(doc);
}
