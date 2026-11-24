import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc, createZodDto } from 'nestjs-zod';
import { problemSchema } from '#src/errors/problem.js';

// No route takes or returns a ProblemDto, so the document lists it only through extraModels.
class ProblemDto extends createZodDto(problemSchema) {}

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder().setTitle('Flaglab').setVersion('1').build();
  const doc = SwaggerModule.createDocument(app, config, { extraModels: [ProblemDto] });
  return cleanupOpenApiDoc(doc);
}
