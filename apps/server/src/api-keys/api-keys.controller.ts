import { Body, Controller, Get, Header, HttpCode, Param, Post, Res } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse } from '@nestjs/swagger';
import {
  apiKeyListSchema,
  apiKeySchema,
  createApiKeySchema,
  createdApiKeySchema,
  environmentKeySchema,
  projectKeySchema,
} from '@flaglab/contracts';
import type { Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  type ApiKeyRow,
  ApiKeysService,
  type CreatedApiKey,
} from '#src/api-keys/api-keys.service.js';
import { ProblemException } from '#src/errors/problem.js';
import { ApiProblemResponse } from '#src/openapi/problem-response.js';
import { type EnvironmentRow, ProjectsService } from '#src/projects/projects.service.js';

class CreateApiKeyDto extends createZodDto(createApiKeySchema) {}
class ApiKeyDto extends createZodDto(apiKeySchema) {}
class CreatedApiKeyDto extends createZodDto(createdApiKeySchema) {}
class ApiKeyListDto extends createZodDto(apiKeyListSchema) {}

type ApiKey = z.output<typeof apiKeySchema>;
type CreatedApiKeyBody = z.output<typeof createdApiKeySchema>;
type ApiKeyList = z.output<typeof apiKeyListSchema>;

// Built field by field, so the hash and the environment ID cannot reach a response.
const toApiKey = (row: ApiKeyRow): ApiKey => ({
  id: row.id,
  type: row.type,
  name: row.name,
  hint: row.hint,
  createdAt: row.createdAt.toISOString(),
  revokedAt: row.revokedAt?.toISOString() ?? null,
});

const toCreatedApiKey = ({ row, key }: CreatedApiKey): CreatedApiKeyBody => ({
  ...toApiKey(row),
  key,
});

// An ID that is not a UUID cannot belong to a key, so it is not looked up.
const isApiKeyId = (id: string): boolean => z.uuid().safeParse(id).success;

@Controller('projects/:key/environments/:environment/api-keys')
export class ApiKeysController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly apiKeys: ApiKeysService,
  ) {}

  private async findEnvironment(
    projectKey: string,
    environmentKey: string,
  ): Promise<EnvironmentRow> {
    const project = projectKeySchema.safeParse(projectKey).success
      ? await this.projects.find(projectKey)
      : undefined;

    if (project === undefined) {
      throw new ProblemException(404, 'PROJECT_NOT_FOUND');
    }

    const environment = environmentKeySchema.safeParse(environmentKey).success
      ? await this.projects.findEnvironment(project.id, environmentKey)
      : undefined;

    if (environment === undefined) {
      throw new ProblemException(404, 'ENVIRONMENT_NOT_FOUND');
    }
    return environment;
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: CreatedApiKeyDto })
  @ApiProblemResponse(400, 'The request is invalid: VALIDATION_FAILED')
  @ApiProblemResponse(
    404,
    'No such project or environment: PROJECT_NOT_FOUND, ENVIRONMENT_NOT_FOUND',
  )
  @ApiProblemResponse(
    409,
    'The environment has 10 keys that are not revoked: API_KEY_LIMIT_REACHED',
  )
  async create(
    @Param('key') key: string,
    @Param('environment') environmentKey: string,
    @Body() body: CreateApiKeyDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CreatedApiKeyBody> {
    const environment = await this.findEnvironment(key, environmentKey);
    const created = await this.apiKeys.create(environment.id, body);
    response.location(
      `/api/v1/projects/${key}/environments/${environmentKey}/api-keys/${created.row.id}`,
    );
    return toCreatedApiKey(created);
  }

  @Get()
  @ApiOkResponse({ type: ApiKeyListDto })
  @ApiProblemResponse(
    404,
    'No such project or environment: PROJECT_NOT_FOUND, ENVIRONMENT_NOT_FOUND',
  )
  async list(
    @Param('key') key: string,
    @Param('environment') environmentKey: string,
  ): Promise<ApiKeyList> {
    const environment = await this.findEnvironment(key, environmentKey);
    return { items: (await this.apiKeys.list(environment.id)).map(toApiKey) };
  }

  @Get(':id')
  @ApiOkResponse({ type: ApiKeyDto })
  @ApiProblemResponse(
    404,
    'No such project, environment or key: PROJECT_NOT_FOUND, ENVIRONMENT_NOT_FOUND, API_KEY_NOT_FOUND',
  )
  async get(
    @Param('key') key: string,
    @Param('environment') environmentKey: string,
    @Param('id') id: string,
  ): Promise<ApiKey> {
    const environment = await this.findEnvironment(key, environmentKey);
    const apiKey = isApiKeyId(id) ? await this.apiKeys.find(environment.id, id) : undefined;
    if (apiKey === undefined) {
      throw new ProblemException(404, 'API_KEY_NOT_FOUND');
    }
    return toApiKey(apiKey);
  }

  @Post(':id/rotate')
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: CreatedApiKeyDto })
  @ApiProblemResponse(
    404,
    'No such project, environment or key: PROJECT_NOT_FOUND, ENVIRONMENT_NOT_FOUND, API_KEY_NOT_FOUND',
  )
  @ApiProblemResponse(409, 'The key is already revoked: API_KEY_REVOKED')
  async rotate(
    @Param('key') key: string,
    @Param('environment') environmentKey: string,
    @Param('id') id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CreatedApiKeyBody> {
    const environment = await this.findEnvironment(key, environmentKey);
    if (!isApiKeyId(id)) {
      throw new ProblemException(404, 'API_KEY_NOT_FOUND');
    }
    const created = await this.apiKeys.rotate(environment.id, id);
    // The new key's address, not the old one's.
    response.location(
      `/api/v1/projects/${key}/environments/${environmentKey}/api-keys/${created.row.id}`,
    );
    return toCreatedApiKey(created);
  }

  @Post(':id/revoke')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'The key is revoked' })
  @ApiProblemResponse(
    404,
    'No such project, environment or key: PROJECT_NOT_FOUND, ENVIRONMENT_NOT_FOUND, API_KEY_NOT_FOUND',
  )
  async revoke(
    @Param('key') key: string,
    @Param('environment') environmentKey: string,
    @Param('id') id: string,
  ): Promise<void> {
    const environment = await this.findEnvironment(key, environmentKey);
    if (!isApiKeyId(id)) {
      throw new ProblemException(404, 'API_KEY_NOT_FOUND');
    }
    await this.apiKeys.revoke(environment.id, id);
  }
}
