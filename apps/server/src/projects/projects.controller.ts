import { Body, Controller, Get, Param, Post, Res } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import {
  createProjectSchema,
  environmentListSchema,
  projectKeySchema,
  projectListSchema,
  projectSchema,
} from '@flaglab/contracts';
import type { Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import type { z } from 'zod';
import { ProblemException } from '#src/errors/problem.js';
import { ApiProblemResponse } from '#src/openapi/problem-response.js';
import {
  type EnvironmentRow,
  type ProjectRow,
  ProjectsService,
} from '#src/projects/projects.service.js';

class CreateProjectDto extends createZodDto(createProjectSchema) {}
class ProjectDto extends createZodDto(projectSchema) {}
class ProjectListDto extends createZodDto(projectListSchema) {}
class EnvironmentListDto extends createZodDto(environmentListSchema) {}

type Project = z.output<typeof projectSchema>;
type ProjectList = z.output<typeof projectListSchema>;
type EnvironmentList = z.output<typeof environmentListSchema>;

const toProject = (row: ProjectRow): Project => ({
  key: row.key,
  name: row.name,
  createdAt: row.createdAt.toISOString(),
});

const toEnvironment = (row: EnvironmentRow): EnvironmentList['items'][number] => ({
  key: row.key,
  production: row.production,
  createdAt: row.createdAt.toISOString(),
});

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Post()
  @ApiCreatedResponse({ type: ProjectDto })
  @ApiProblemResponse(400, 'The request is invalid: VALIDATION_FAILED')
  @ApiProblemResponse(409, 'A project with this key exists: PROJECT_KEY_TAKEN')
  async create(
    @Body() body: CreateProjectDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Project> {
    const project = await this.projects.create(body);
    response.location(`/api/v1/projects/${project.key}`);
    return toProject(project);
  }

  @Get()
  @ApiOkResponse({ type: ProjectListDto })
  async list(): Promise<ProjectList> {
    return { items: (await this.projects.list()).map(toProject) };
  }

  @Get(':key')
  @ApiOkResponse({ type: ProjectDto })
  @ApiProblemResponse(404, 'No project has this key: PROJECT_NOT_FOUND')
  async get(@Param('key') key: string): Promise<Project> {
    return toProject(await this.findProject(key));
  }

  @Get(':key/environments')
  @ApiOkResponse({ type: EnvironmentListDto })
  @ApiProblemResponse(404, 'No project has this key: PROJECT_NOT_FOUND')
  async environments(@Param('key') key: string): Promise<EnvironmentList> {
    const project = await this.findProject(key);
    return { items: (await this.projects.environments(project.id)).map(toEnvironment) };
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
