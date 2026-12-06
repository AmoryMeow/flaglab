import { Body, Controller, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import {
  createFlagSchema,
  flagListSchema,
  flagSchema,
  keySchema,
  listFlagsQuerySchema,
  projectKeySchema,
  updateFlagSchema,
} from '@flaglab/contracts';
import type { Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import type { z } from 'zod';
import { ProblemException } from '#src/errors/problem.js';
import { RequestValidationPipe } from '#src/errors/validation.js';
import { decodeCursor, encodeCursor } from '#src/flags/flag-list.js';
import {
  type CreateFlagInput,
  type FlagWithStates,
  FlagsService,
} from '#src/flags/flags.service.js';
import { ApiProblemResponse } from '#src/openapi/problem-response.js';
import { type ProjectRow, ProjectsService } from '#src/projects/projects.service.js';

// A class cannot extend the DTO of a union, so `body` has no DTO class for the global pipe to find in
// its metadata. The pipe on @Body validates it instead, and @ApiBody describes it.
const CreateFlagDto = createZodDto(createFlagSchema);
class UpdateFlagDto extends createZodDto(updateFlagSchema) {}
class FlagDto extends createZodDto(flagSchema) {}
class ListFlagsQueryDto extends createZodDto(listFlagsQuerySchema) {}
class FlagListDto extends createZodDto(flagListSchema) {}

type Flag = z.output<typeof flagSchema>;
type FlagList = z.output<typeof flagListSchema>;

const toListItem = ({ flag, states }: FlagWithStates): FlagList['items'][number] => ({
  key: flag.key,
  name: flag.name,
  owner: flag.owner,
  type: flag.type,
  source: flag.source,
  archivedAt: flag.archivedAt?.toISOString() ?? null,
  createdAt: flag.createdAt.toISOString(),
  environments: states.map((state) => ({
    key: state.environment,
    enabled: state.enabled,
    killedAt: state.killedAt?.toISOString() ?? null,
  })),
});

const toFlag = ({ flag, states }: FlagWithStates): Flag => ({
  key: flag.key,
  name: flag.name,
  description: flag.description,
  owner: flag.owner,
  type: flag.type,
  source: flag.source,
  variants: flag.variants,
  offVariant: flag.offVariant,
  archivedAt: flag.archivedAt?.toISOString() ?? null,
  createdAt: flag.createdAt.toISOString(),
  environments: states.map((state) => ({
    key: state.environment,
    enabled: state.enabled,
    killedAt: state.killedAt?.toISOString() ?? null,
    defaultOutcome: state.defaultOutcome,
  })),
});

@Controller('projects/:key/flags')
export class FlagsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly flags: FlagsService,
  ) {}

  @Post()
  @ApiBody({ type: CreateFlagDto })
  @ApiCreatedResponse({ type: FlagDto })
  @ApiProblemResponse(400, 'The request is invalid: VALIDATION_FAILED')
  @ApiProblemResponse(404, 'No project has this key: PROJECT_NOT_FOUND')
  @ApiProblemResponse(409, 'A flag with this key exists in the project: FLAG_KEY_TAKEN')
  async create(
    @Param('key') key: string,
    @Body(new RequestValidationPipe(createFlagSchema)) body: CreateFlagInput,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Flag> {
    const project = await this.findProject(key);

    const created = await this.flags.create(project.id, body);

    response.location(`/api/v1/projects/${key}/flags/${created.flag.key}`);

    return toFlag(created);
  }

  @Get()
  @ApiOkResponse({ type: FlagListDto })
  @ApiProblemResponse(400, 'The query is invalid: VALIDATION_FAILED, INVALID_CURSOR')
  @ApiProblemResponse(404, 'No project has this key: PROJECT_NOT_FOUND')
  async list(@Param('key') key: string, @Query() query: ListFlagsQueryDto): Promise<FlagList> {
    const project = await this.findProject(key);

    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);

    if (query.cursor !== undefined && after === undefined) {
      throw new ProblemException(400, 'INVALID_CURSOR');
    }
    const { page, more } = await this.flags.list(project.id, {
      search: query.search,
      archived: query.archived,
      source: query.source,
      limit: query.limit,
      after,
    });

    const last = page.at(-1);
    return {
      items: page.map(toListItem),
      ...(more && last !== undefined ? { nextCursor: encodeCursor(last.flag.key) } : {}),
    };
  }

  @Get(':flag')
  @ApiOkResponse({ type: FlagDto })
  @ApiProblemResponse(404, 'No such project or flag: PROJECT_NOT_FOUND, FLAG_NOT_FOUND')
  async get(@Param('key') key: string, @Param('flag') flagKey: string): Promise<Flag> {
    const project = await this.findProject(key);
    const found = keySchema.safeParse(flagKey).success
      ? await this.flags.find(project.id, flagKey)
      : undefined;

    if (found === undefined) {
      throw new ProblemException(404, 'FLAG_NOT_FOUND');
    }

    return toFlag(found);
  }

  @Patch(':flag')
  @ApiOkResponse({ type: FlagDto })
  @ApiProblemResponse(
    400,
    'The request is invalid: VALIDATION_FAILED, BOOLEAN_VARIANTS_FIXED, UNKNOWN_VARIANT',
  )
  @ApiProblemResponse(404, 'No such project or flag: PROJECT_NOT_FOUND, FLAG_NOT_FOUND')
  @ApiProblemResponse(
    409,
    'The flag is archived, or a variant to remove is in use: FLAG_ARCHIVED, VARIANT_IN_USE',
  )
  async update(
    @Param('key') key: string,
    @Param('flag') flagKey: string,
    @Body() body: UpdateFlagDto,
  ): Promise<Flag> {
    const project = await this.findProject(key);
    const updated = keySchema.safeParse(flagKey).success
      ? await this.flags.update(project.id, flagKey, body)
      : undefined;
    if (updated === undefined) {
      throw new ProblemException(404, 'FLAG_NOT_FOUND');
    }
    return toFlag(updated);
  }

  // A key outside the key format cannot belong to a project, so it is not looked up.
  private async findProject(key: string): Promise<ProjectRow> {
    const project = projectKeySchema.safeParse(key).success
      ? await this.projects.find(key)
      : undefined;
    if (project === undefined) {
      throw new ProblemException(404, 'PROJECT_NOT_FOUND');
    }
    return project;
  }
}
