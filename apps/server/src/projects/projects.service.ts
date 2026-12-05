import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import { DATABASE, type Database } from '#src/db/database.module.js';
import { isUniqueViolation } from '#src/db/errors.js';
import { environments, projects } from '#src/db/schema/index.js';
import { ProblemException } from '#src/errors/problem.js';

export type ProjectRow = typeof projects.$inferSelect;
export type EnvironmentRow = typeof environments.$inferSelect;

const ENVIRONMENT_KEYS = ['dev', 'staging', 'production'] as const;

@Injectable()
export class ProjectsService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(input: { key: string; name: string }): Promise<ProjectRow> {
    try {
      return await this.db.transaction(async (tx) => {
        const [project] = await tx
          .insert(projects)
          .values({ key: input.key, name: input.name })
          .returning();

        if (project === undefined) {
          throw new Error('INSERT ... RETURNING returned no row');
        }

        await tx.insert(environments).values(
          ENVIRONMENT_KEYS.map((key, position) => ({
            projectId: project.id,
            key,
            production: key === 'production',
            position,
          })),
        );
        return project;
      });
    } catch (error) {
      // The constraint decides, so two requests with the same key cannot both pass a lookup.
      if (isUniqueViolation(error, 'projects_key_unique')) {
        throw new ProblemException(409, 'PROJECT_KEY_TAKEN');
      }
      throw error;
    }
  }

  list(): Promise<ProjectRow[]> {
    return (
      this.db
        .select()
        .from(projects)
        // Byte order, the same in every database whatever its collation.
        .orderBy(sql`${projects.key} COLLATE "C"`)
    );
  }

  async find(key: string): Promise<ProjectRow | undefined> {
    const rows = await this.db.select().from(projects).where(eq(projects.key, key));
    return rows[0];
  }

  async findEnvironment(projectId: string, key: string): Promise<EnvironmentRow | undefined> {
    const rows = await this.db
      .select()
      .from(environments)
      .where(and(eq(environments.projectId, projectId), eq(environments.key, key)));
    return rows[0];
  }

  environments(projectId: string): Promise<EnvironmentRow[]> {
    return this.db
      .select()
      .from(environments)
      .where(eq(environments.projectId, projectId))
      .orderBy(asc(environments.position));
  }
}
