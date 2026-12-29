import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import {
  createFlagSchema,
  environmentKeySchema,
  flagListSchema,
  flagSchema,
  flagVersionListSchema,
  keySchema,
  killFlagSchema,
  listFlagsQuerySchema,
  listVersionsQuerySchema,
  projectKeySchema,
  rollbackSchema,
  updateFlagSchema,
  updateTargetingSchema,
} from '@flaglab/contracts';
import type { Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import type { z } from 'zod';
import { ProblemException } from '#src/errors/problem.js';
import { RequestValidationPipe } from '#src/errors/validation.js';
import {
  decodeCursor,
  decodeVersionCursor,
  encodeCursor,
  encodeVersionCursor,
  parseVersion,
} from '#src/flags/flag-list.js';
import {
  type CreateFlagInput,
  type FlagListItem,
  type FlagWithStates,
  FlagsService,
  type KillFlagInput,
} from '#src/flags/flags.service.js';
import { ApiProblemResponse } from '#src/openapi/problem-response.js';
import {
  type EnvironmentRow,
  type ProjectRow,
  ProjectsService,
} from '#src/projects/projects.service.js';

// A class cannot extend the DTO of a union, so these bodies have no DTO class for the global pipe to
// find in their metadata. The pipe on @Body validates them instead, and @ApiBody describes them.
// createZodDto calls every class it makes AugmentedZodDto, and Swagger keeps one model per class
// name, so each gets its own.
const CreateFlagDto = Object.defineProperty(createZodDto(createFlagSchema), 'name', {
  value: 'CreateFlagDto',
});
const KillFlagDto = Object.defineProperty(createZodDto(killFlagSchema), 'name', {
  value: 'KillFlagDto',
});
class UpdateFlagDto extends createZodDto(updateFlagSchema) {}
class UpdateTargetingDto extends createZodDto(updateTargetingSchema) {}
class FlagDto extends createZodDto(flagSchema) {}
class ListFlagsQueryDto extends createZodDto(listFlagsQuerySchema) {}
class FlagListDto extends createZodDto(flagListSchema) {}
class ListVersionsQueryDto extends createZodDto(listVersionsQuerySchema) {}
class FlagVersionListDto extends createZodDto(flagVersionListSchema) {}
class RollbackDto extends createZodDto(rollbackSchema) {}

type Flag = z.output<typeof flagSchema>;
type FlagList = z.output<typeof flagListSchema>;
type FlagVersionList = z.output<typeof flagVersionListSchema>;

const toListItem = ({ flag, states }: FlagListItem): FlagList['items'][number] => ({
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
    version: state.version,
    rules: [...state.rules],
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

  @Post(':flag/environments/:environment/enable')
  @HttpCode(200)
  @ApiOkResponse({ type: FlagDto })
  @ApiProblemResponse(
    404,
    'No such project, flag or environment: PROJECT_NOT_FOUND, FLAG_NOT_FOUND, ENVIRONMENT_NOT_FOUND',
  )
  @ApiProblemResponse(409, 'The flag is archived: FLAG_ARCHIVED')
  async enable(
    @Param('key') key: string,
    @Param('flag') flagKey: string,
    @Param('environment') environmentKey: string,
  ): Promise<Flag> {
    const project = await this.findProject(key);
    const environment = await this.findEnvironment(project, environmentKey);
    return this.changeFlag(flagKey, () =>
      this.flags.setEnabled(project.id, flagKey, environment.id, true),
    );
  }

  @Post(':flag/environments/:environment/disable')
  @HttpCode(200)
  @ApiOkResponse({ type: FlagDto })
  @ApiProblemResponse(
    404,
    'No such project, flag or environment: PROJECT_NOT_FOUND, FLAG_NOT_FOUND, ENVIRONMENT_NOT_FOUND',
  )
  @ApiProblemResponse(409, 'The flag is archived: FLAG_ARCHIVED')
  async disable(
    @Param('key') key: string,
    @Param('flag') flagKey: string,
    @Param('environment') environmentKey: string,
  ): Promise<Flag> {
    const project = await this.findProject(key);
    const environment = await this.findEnvironment(project, environmentKey);
    return this.changeFlag(flagKey, () =>
      this.flags.setEnabled(project.id, flagKey, environment.id, false),
    );
  }

  @Post(':flag/kill')
  @HttpCode(200)
  @ApiBody({ type: KillFlagDto })
  @ApiOkResponse({ type: FlagDto })
  @ApiProblemResponse(400, 'The request is invalid: VALIDATION_FAILED, UNKNOWN_ENVIRONMENT')
  @ApiProblemResponse(404, 'No such project or flag: PROJECT_NOT_FOUND, FLAG_NOT_FOUND')
  @ApiProblemResponse(409, 'The flag is archived: FLAG_ARCHIVED')
  async kill(
    @Param('key') key: string,
    @Param('flag') flagKey: string,
    @Body(new RequestValidationPipe(killFlagSchema)) body: KillFlagInput,
  ): Promise<Flag> {
    const project = await this.findProject(key);
    return this.changeFlag(flagKey, () => this.flags.kill(project.id, flagKey, body));
  }

  @Put(':flag/environments/:environment/targeting')
  @ApiOkResponse({ type: FlagDto })
  @ApiProblemResponse(
    400,
    'The request is invalid: VALIDATION_FAILED, UNKNOWN_RULE, UNKNOWN_VARIANT',
  )
  @ApiProblemResponse(
    404,
    'No such project, flag or environment: PROJECT_NOT_FOUND, FLAG_NOT_FOUND, ENVIRONMENT_NOT_FOUND',
  )
  @ApiProblemResponse(
    409,
    'The flag is archived, or baseVersion is not the current version (the member currentVersion has it): FLAG_ARCHIVED, VERSION_CONFLICT',
  )
  @ApiProblemResponse(413, 'The request body is over 100 KB: PAYLOAD_TOO_LARGE')
  async setTargeting(
    @Param('key') key: string,
    @Param('flag') flagKey: string,
    @Param('environment') environmentKey: string,
    @Body() body: UpdateTargetingDto,
  ): Promise<Flag> {
    const project = await this.findProject(key);
    const environment = await this.findEnvironment(project, environmentKey);
    return this.changeFlag(flagKey, () =>
      this.flags.setTargeting(project.id, flagKey, environment.id, body),
    );
  }

  @Get(':flag/environments/:environment/versions')
  @ApiOkResponse({ type: FlagVersionListDto })
  @ApiProblemResponse(400, 'The query is invalid: VALIDATION_FAILED, INVALID_CURSOR')
  @ApiProblemResponse(
    404,
    'No such project, flag or environment: PROJECT_NOT_FOUND, FLAG_NOT_FOUND, ENVIRONMENT_NOT_FOUND',
  )
  async listVersions(
    @Param('key') key: string,
    @Param('flag') flagKey: string,
    @Param('environment') environmentKey: string,
    @Query() query: ListVersionsQueryDto,
  ): Promise<FlagVersionList> {
    const project = await this.findProject(key);
    const environment = await this.findEnvironment(project, environmentKey);
    const before = query.cursor === undefined ? undefined : decodeVersionCursor(query.cursor);
    if (query.cursor !== undefined && before === undefined) {
      throw new ProblemException(400, 'INVALID_CURSOR');
    }
    const found = keySchema.safeParse(flagKey).success
      ? await this.flags.listVersions(project.id, flagKey, environment.id, {
          limit: query.limit,
          before,
        })
      : undefined;
    if (found === undefined) {
      throw new ProblemException(404, 'FLAG_NOT_FOUND');
    }
    const last = found.page.at(-1);
    return {
      items: found.page,
      ...(found.more && last !== undefined
        ? { nextCursor: encodeVersionCursor(last.version) }
        : {}),
    };
  }

  @Post(':flag/environments/:environment/versions/:version/rollback')
  @HttpCode(200)
  @ApiOkResponse({ type: FlagDto })
  @ApiProblemResponse(400, 'The request is invalid: VALIDATION_FAILED')
  @ApiProblemResponse(
    404,
    'No such project, flag, environment or version: PROJECT_NOT_FOUND, FLAG_NOT_FOUND, ENVIRONMENT_NOT_FOUND, VERSION_NOT_FOUND',
  )
  @ApiProblemResponse(
    409,
    'The flag is archived, baseVersion is not the current version (the member currentVersion has it), or the version uses a variant the flag no longer has: FLAG_ARCHIVED, VERSION_CONFLICT, VARIANT_REMOVED',
  )
  async rollback(
    @Param('key') key: string,
    @Param('flag') flagKey: string,
    @Param('environment') environmentKey: string,
    @Param('version') versionText: string,
    @Body() body: RollbackDto,
  ): Promise<Flag> {
    const project = await this.findProject(key);
    const environment = await this.findEnvironment(project, environmentKey);
    // No version is 0, so the service answers it like any unknown version, after its other checks.
    const version = parseVersion(versionText) ?? 0;
    return this.changeFlag(flagKey, () =>
      this.flags.rollback(project.id, flagKey, environment.id, version, body.baseVersion),
    );
  }

  @Post(':flag/reshuffle-salt')
  @HttpCode(200)
  @ApiOkResponse({ type: FlagDto })
  @ApiProblemResponse(404, 'No such project or flag: PROJECT_NOT_FOUND, FLAG_NOT_FOUND')
  @ApiProblemResponse(409, 'The flag is archived: FLAG_ARCHIVED')
  async reshuffleSalt(@Param('key') key: string, @Param('flag') flagKey: string): Promise<Flag> {
    const project = await this.findProject(key);
    return this.changeFlag(flagKey, () => this.flags.reshuffleSalt(project.id, flagKey));
  }

  @Post(':flag/archive')
  @HttpCode(200)
  @ApiOkResponse({ type: FlagDto })
  @ApiProblemResponse(404, 'No such project or flag: PROJECT_NOT_FOUND, FLAG_NOT_FOUND')
  async archive(@Param('key') key: string, @Param('flag') flagKey: string): Promise<Flag> {
    const project = await this.findProject(key);
    return this.changeFlag(flagKey, () => this.flags.archive(project.id, flagKey));
  }

  @Post(':flag/unarchive')
  @HttpCode(200)
  @ApiOkResponse({ type: FlagDto })
  @ApiProblemResponse(404, 'No such project or flag: PROJECT_NOT_FOUND, FLAG_NOT_FOUND')
  async unarchive(@Param('key') key: string, @Param('flag') flagKey: string): Promise<Flag> {
    const project = await this.findProject(key);
    return this.changeFlag(flagKey, () => this.flags.unarchive(project.id, flagKey));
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

  private async findEnvironment(
    project: ProjectRow,
    environmentKey: string,
  ): Promise<EnvironmentRow> {
    const environment = environmentKeySchema.safeParse(environmentKey).success
      ? await this.projects.findEnvironment(project.id, environmentKey)
      : undefined;
    if (environment === undefined) {
      throw new ProblemException(404, 'ENVIRONMENT_NOT_FOUND');
    }
    return environment;
  }

  private async changeFlag(
    flagKey: string,
    change: () => Promise<FlagWithStates | undefined>,
  ): Promise<Flag> {
    const changed = keySchema.safeParse(flagKey).success ? await change() : undefined;
    if (changed === undefined) {
      throw new ProblemException(404, 'FLAG_NOT_FOUND');
    }
    return toFlag(changed);
  }
}
