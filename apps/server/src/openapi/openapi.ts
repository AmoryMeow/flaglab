import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, getSchemaPath, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { ProblemDto } from '#src/openapi/problem-response.js';

export const OPERATION_METHODS = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
] as const;

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Flaglab')
    .setVersion('1')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      description: 'An API key of the environment.',
    })
    .build();
  // Listed even when no route declares a problem response, so clients always get the schema.
  const doc = SwaggerModule.createDocument(app, config, { extraModels: [ProblemDto] });
  addDefaultProblemResponse(doc);
  return cleanupOpenApiDoc(doc);
}

function addDefaultProblemResponse(doc: OpenAPIObject): void {
  for (const path of Object.values(doc.paths)) {
    for (const method of OPERATION_METHODS) {
      const operation = path[method];
      if (operation !== undefined) {
        operation.responses['default'] ??= {
          description: 'An error not listed above, as Problem Details',
          content: {
            'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDto) } },
          },
        };
      }
    }
  }
}
