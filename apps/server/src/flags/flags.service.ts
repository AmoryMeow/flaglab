import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Inject, Injectable } from '@nestjs/common';
import {
  BOOLEAN_FLAG_VARIANTS,
  type createFlagSchema,
  type flagVersionListSchema,
  type killFlagSchema,
  referencedVariants,
  type updateFlagSchema,
  type updateTargetingSchema,
} from '@flaglab/contracts';
import type { Rule } from '@flaglab/rules';
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { z } from 'zod';
import { DATABASE, type Database, type Transaction } from '#src/db/database.module.js';
import { isUniqueViolation } from '#src/db/errors.js';
import {
  environments,
  flagEnvironments,
  flags,
  flagVersions,
  type Outcome,
} from '#src/db/schema/index.js';
import { ProblemException } from '#src/errors/problem.js';
import { containsPattern } from '#src/flags/flag-list.js';
import { flagEnvironmentIds, publish, raiseRevisions } from '#src/flags/publish.js';
import { RevisionAnnouncer } from '#src/revisions/revision-announcer.js';

export type FlagRow = typeof flags.$inferSelect;
export type CreateFlagInput = z.output<typeof createFlagSchema>;
export type UpdateFlagInput = z.output<typeof updateFlagSchema>;
export type KillFlagInput = z.output<typeof killFlagSchema>;
export type UpdateTargetingInput = z.output<typeof updateTargetingSchema>;
export type FlagVersion = z.output<typeof flagVersionListSchema>['items'][number];

/** A page of versions, newest first; `more` says whether another page follows. */
export type VersionPage = { page: FlagVersion[]; more: boolean };

/** The state of a flag in one environment, with the environment's key. */
export type FlagState = {
  environment: string;
  enabled: boolean;
  killedAt: Date | null;
  defaultOutcome: Outcome;
  version: number;
  rules: readonly Rule[];
};

export type FlagWithStates = { flag: FlagRow; states: FlagState[] };

/** A list query with its cursor already turned back into the key it stands for (`after`). */
export type FlagListQuery = {
  search: string | undefined;
  archived: boolean;
  source: string | undefined;
  limit: number;
  after: string | undefined;
};

/** One page of flags; `more` says whether another page follows. A list shows no rules. */
export type FlagPage = { page: FlagListItem[]; more: boolean };

export type FlagListItem = { flag: FlagRow; states: Omit<FlagState, 'rules'>[] };

@Injectable()
export class FlagsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly revisions: RevisionAnnouncer,
  ) {}

  async create(projectId: string, input: CreateFlagInput): Promise<FlagWithStates> {
    try {
      await this.revisions.transaction(async (tx) => {
        const [row] = await tx
          .insert(flags)
          .values({
            projectId,
            key: input.key,
            name: input.name,
            description: input.description,
            owner: input.owner,
            type: input.type,
            source: 'admin',
            variants: input.type === 'boolean' ? [...BOOLEAN_FLAG_VARIANTS] : input.variants,
            offVariant: input.offVariant,
            salt: newSalt(),
          })
          .returning();

        if (row === undefined) {
          throw new Error('INSERT ... RETURNING returned no row');
        }

        const projectEnvironments = await tx
          .select({ id: environments.id })
          .from(environments)
          .where(eq(environments.projectId, projectId));

        await tx.insert(flagEnvironments).values(
          projectEnvironments.map((environment) => ({
            flagId: row.id,
            environmentId: environment.id,
            defaultOutcome: input.defaultOutcome,
          })),
        );

        await publish(
          tx,
          row.id,
          projectEnvironments.map(({ id }) => id),
          'create',
        );
      });
    } catch (error) {
      if (isUniqueViolation(error, 'flags_project_id_key_unique')) {
        throw new ProblemException(409, 'FLAG_KEY_TAKEN');
      }
      throw error;
    }

    const created = await this.find(projectId, input.key);
    if (created === undefined) {
      throw new Error('The flag just created was not found');
    }
    return created;
  }

  async update(
    projectId: string,
    key: string,
    input: UpdateFlagInput,
  ): Promise<FlagWithStates | undefined> {
    return this.change(projectId, key, { rejectArchived: true }, async (tx, flag) => {
      if (flag.type === 'boolean' && input.variants !== undefined) {
        throw new ProblemException(400, 'BOOLEAN_VARIANTS_FIXED');
      }

      const variants = input.variants ?? flag.variants;
      const declared = new Set(variants.map((variant) => variant.key));

      if (input.offVariant !== undefined && !declared.has(input.offVariant)) {
        throw new ProblemException(
          400,
          'UNKNOWN_VARIANT',
          `Variant ${input.offVariant} is not declared`,
        );
      }

      if (input.offVariant === undefined && !declared.has(flag.offVariant)) {
        throw new ProblemException(
          409,
          'VARIANT_IN_USE',
          `Variant ${flag.offVariant} is the off variant`,
        );
      }

      const outcomes = await tx
        .select({
          environment: environments.key,
          defaultOutcome: flagEnvironments.defaultOutcome,
          rules: flagEnvironments.rules,
        })
        .from(flagEnvironments)
        .innerJoin(environments, eq(environments.id, flagEnvironments.environmentId))
        .where(eq(flagEnvironments.flagId, flag.id));

      for (const row of outcomes) {
        for (const variant of referencedVariants(row.defaultOutcome)) {
          if (!declared.has(variant)) {
            throw new ProblemException(
              409,
              'VARIANT_IN_USE',
              `Variant ${variant} is the default outcome in ${row.environment}`,
            );
          }
        }
        for (const rule of row.rules) {
          for (const variant of referencedVariants(rule.outcome)) {
            if (!declared.has(variant)) {
              throw new ProblemException(
                409,
                'VARIANT_IN_USE',
                `Variant ${variant} is used by rule ${rule.id} in ${row.environment}`,
              );
            }
          }
        }
      }

      await tx
        .update(flags)
        .set({
          name: input.name,
          description: input.description,
          owner: input.owner,
          variants: input.variants,
          offVariant: input.offVariant,
        })
        .where(eq(flags.id, flag.id));

      const variantsChanged =
        input.variants !== undefined && !isDeepStrictEqual(input.variants, flag.variants);
      const offVariantChanged =
        input.offVariant !== undefined && input.offVariant !== flag.offVariant;
      if (variantsChanged || offVariantChanged) {
        await publish(tx, flag.id, await flagEnvironmentIds(tx, flag.id), 'variants');
      }
    });
  }

  async setEnabled(
    projectId: string,
    key: string,
    environmentId: string,
    enabled: boolean,
  ): Promise<FlagWithStates | undefined> {
    return this.change(projectId, key, { rejectArchived: true }, async (tx, flag) => {
      const changed = await tx
        .update(flagEnvironments)
        .set(enabled ? { enabled: true, killedAt: null } : { enabled: false })
        .where(
          and(
            eq(flagEnvironments.flagId, flag.id),
            eq(flagEnvironments.environmentId, environmentId),
            eq(flagEnvironments.enabled, !enabled),
          ),
        )
        .returning({ id: flagEnvironments.environmentId });
      await publish(
        tx,
        flag.id,
        changed.map(({ id }) => id),
        enabled ? 'enable' : 'disable',
      );
    });
  }

  async kill(
    projectId: string,
    key: string,
    input: KillFlagInput,
  ): Promise<FlagWithStates | undefined> {
    return this.change(projectId, key, { rejectArchived: true }, async (tx, flag) => {
      const projectEnvironments = await tx
        .select({ id: environments.id, key: environments.key })
        .from(environments)
        .where(eq(environments.projectId, projectId));

      const ids: string[] = [];
      if ('allEnvironments' in input) {
        for (const environment of projectEnvironments) {
          ids.push(environment.id);
        }
      } else {
        for (const name of input.environments) {
          const environment = projectEnvironments.find((candidate) => candidate.key === name);
          if (environment === undefined) {
            throw new ProblemException(
              400,
              'UNKNOWN_ENVIRONMENT',
              `Environment ${name} does not exist`,
            );
          }
          ids.push(environment.id);
        }
      }

      const killed = await tx
        .update(flagEnvironments)
        .set({ enabled: false, killedAt: new Date() })
        .where(
          and(
            eq(flagEnvironments.flagId, flag.id),
            inArray(flagEnvironments.environmentId, ids),
            eq(flagEnvironments.enabled, true),
          ),
        )
        .returning({ id: flagEnvironments.environmentId });
      await publish(
        tx,
        flag.id,
        killed.map(({ id }) => id),
        'kill',
      );
    });
  }

  async setTargeting(
    projectId: string,
    key: string,
    environmentId: string,
    input: UpdateTargetingInput,
  ): Promise<FlagWithStates | undefined> {
    return this.change(projectId, key, { rejectArchived: true }, async (tx, flag) => {
      const state = await this.currentTargeting(tx, flag.id, environmentId, input.baseVersion);

      const kept = new Set(state.rules.map((rule) => rule.id));
      const taken = new Set(kept);
      const rules: Rule[] = input.rules.map((rule) => {
        if (rule.id !== undefined && !kept.has(rule.id)) {
          throw new ProblemException(400, 'UNKNOWN_RULE', `Rule ${rule.id} does not exist`);
        }
        const id = rule.id ?? newRuleId(taken);
        taken.add(id);
        return { id, condition: rule.condition, outcome: rule.outcome };
      });

      const declared = new Set(flag.variants.map((variant) => variant.key));
      const outcomes = [input.defaultOutcome, ...rules.map((rule) => rule.outcome)];
      for (const variant of outcomes.flatMap(referencedVariants)) {
        if (!declared.has(variant)) {
          throw new ProblemException(400, 'UNKNOWN_VARIANT', `Variant ${variant} is not declared`);
        }
      }

      // Compared as stored: jsonb keeps -0 as 0.
      if (
        isDeepStrictEqual(JSON.parse(JSON.stringify(rules)), state.rules) &&
        isDeepStrictEqual(input.defaultOutcome, state.defaultOutcome)
      ) {
        return;
      }

      await tx
        .update(flagEnvironments)
        .set({ rules, defaultOutcome: input.defaultOutcome })
        .where(
          and(
            eq(flagEnvironments.flagId, flag.id),
            eq(flagEnvironments.environmentId, environmentId),
          ),
        );
      await publish(tx, flag.id, [environmentId], 'targeting');
    });
  }

  async rollback(
    projectId: string,
    key: string,
    environmentId: string,
    version: number,
    baseVersion: number,
  ): Promise<FlagWithStates | undefined> {
    return this.change(projectId, key, { rejectArchived: true }, async (tx, flag) => {
      const state = await this.currentTargeting(tx, flag.id, environmentId, baseVersion);

      const [restored] = await tx
        .select({ snapshot: flagVersions.snapshot })
        .from(flagVersions)
        .where(
          and(
            eq(flagVersions.flagId, flag.id),
            eq(flagVersions.environmentId, environmentId),
            eq(flagVersions.version, version),
          ),
        );
      if (restored === undefined) {
        throw new ProblemException(404, 'VERSION_NOT_FOUND');
      }

      const { rules, defaultOutcome } = restored.snapshot;
      const declared = new Set(flag.variants.map((variant) => variant.key));
      const outcomes = [defaultOutcome, ...rules.map((rule) => rule.outcome)];
      for (const variant of outcomes.flatMap(referencedVariants)) {
        if (!declared.has(variant)) {
          throw new ProblemException(
            409,
            'VARIANT_REMOVED',
            `Version ${String(version)} uses variant ${variant}, which the flag no longer has`,
          );
        }
      }

      if (
        isDeepStrictEqual(rules, state.rules) &&
        isDeepStrictEqual(defaultOutcome, state.defaultOutcome)
      ) {
        return;
      }

      await tx
        .update(flagEnvironments)
        .set({ rules, defaultOutcome })
        .where(
          and(
            eq(flagEnvironments.flagId, flag.id),
            eq(flagEnvironments.environmentId, environmentId),
          ),
        );
      await publish(tx, flag.id, [environmentId], 'rollback', version);
    });
  }

  async reshuffleSalt(projectId: string, key: string): Promise<FlagWithStates | undefined> {
    return this.change(projectId, key, { rejectArchived: true }, async (tx, flag) => {
      await tx.update(flags).set({ salt: newSalt() }).where(eq(flags.id, flag.id));
      await publish(tx, flag.id, await flagEnvironmentIds(tx, flag.id), 'salt');
    });
  }

  /** Undefined when the project has no such flag. */
  async listVersions(
    projectId: string,
    key: string,
    environmentId: string,
    query: { limit: number; before: number | undefined },
  ): Promise<VersionPage | undefined> {
    const [flag] = await this.db
      .select({ id: flags.id })
      .from(flags)
      .where(and(eq(flags.projectId, projectId), eq(flags.key, key)));
    if (flag === undefined) {
      return undefined;
    }

    const rows = await this.db
      .select()
      .from(flagVersions)
      .where(
        and(
          eq(flagVersions.flagId, flag.id),
          eq(flagVersions.environmentId, environmentId),
          query.before === undefined ? undefined : lt(flagVersions.version, query.before),
        ),
      )
      .orderBy(desc(flagVersions.version))
      .limit(query.limit + 1);

    return {
      page: rows.slice(0, query.limit).map((row) => {
        const { salt: _, ...content } = row.snapshot;
        return {
          version: row.version,
          publishedAt: row.publishedAt.toISOString(),
          change: row.change,
          restoredVersion: row.restoredVersion,
          content: { ...content, variants: [...content.variants], rules: [...content.rules] },
        };
      }),
      more: rows.length > query.limit,
    };
  }

  async archive(projectId: string, key: string): Promise<FlagWithStates | undefined> {
    return this.change(projectId, key, { rejectArchived: false }, async (tx, flag) => {
      if (flag.archivedAt === null) {
        await tx.update(flags).set({ archivedAt: new Date() }).where(eq(flags.id, flag.id));
        // The flag leaves the configuration SDKs receive, so it changes without a new version.
        await raiseRevisions(tx, await flagEnvironmentIds(tx, flag.id));
      }
    });
  }

  async unarchive(projectId: string, key: string): Promise<FlagWithStates | undefined> {
    return this.change(projectId, key, { rejectArchived: false }, async (tx, flag) => {
      if (flag.archivedAt !== null) {
        await tx.update(flags).set({ archivedAt: null }).where(eq(flags.id, flag.id));
        await tx
          .update(flagEnvironments)
          .set({ enabled: false, killedAt: null })
          .where(eq(flagEnvironments.flagId, flag.id));
        await publish(tx, flag.id, await flagEnvironmentIds(tx, flag.id), 'unarchive');
      }
    });
  }

  async list(projectId: string, query: FlagListQuery): Promise<FlagPage> {
    const conditions: (SQL | undefined)[] = [
      eq(flags.projectId, projectId),
      query.archived ? isNotNull(flags.archivedAt) : isNull(flags.archivedAt),
    ];

    if (query.source !== undefined) {
      conditions.push(eq(flags.source, query.source));
    }
    if (query.search !== undefined) {
      const pattern = containsPattern(query.search);
      conditions.push(or(ilike(flags.key, pattern), ilike(flags.name, pattern)));
    }
    if (query.after !== undefined) {
      conditions.push(sql`${flags.key} COLLATE "C" > ${query.after}`);
    }

    const rows = await this.db
      .select()
      .from(flags)
      .where(and(...conditions))
      .orderBy(sql`${flags.key} COLLATE "C"`)
      .limit(query.limit + 1);
    const more = rows.length > query.limit;
    const page = rows.slice(0, query.limit);

    if (page.length === 0) {
      return { page: [], more: false };
    }

    const states = await this.db
      .select({
        flagId: flagEnvironments.flagId,
        environment: environments.key,
        enabled: flagEnvironments.enabled,
        killedAt: flagEnvironments.killedAt,
        defaultOutcome: flagEnvironments.defaultOutcome,
        version: flagEnvironments.version,
      })
      .from(flagEnvironments)
      .innerJoin(environments, eq(environments.id, flagEnvironments.environmentId))
      .where(
        inArray(
          flagEnvironments.flagId,
          page.map((flag) => flag.id),
        ),
      )
      .orderBy(asc(environments.position));

    return {
      page: page.map((flag) => ({
        flag,
        states: states
          .filter((state) => state.flagId === flag.id)
          .map(({ environment, enabled, killedAt, defaultOutcome, version }) => ({
            environment,
            enabled,
            killedAt,
            defaultOutcome,
            version,
          })),
      })),
      more,
    };
  }

  async find(projectId: string, key: string): Promise<FlagWithStates | undefined> {
    const [flag] = await this.db
      .select()
      .from(flags)
      .where(and(eq(flags.projectId, projectId), eq(flags.key, key)));

    if (flag === undefined) {
      return undefined;
    }

    const states = await this.db
      .select({
        environment: environments.key,
        enabled: flagEnvironments.enabled,
        killedAt: flagEnvironments.killedAt,
        defaultOutcome: flagEnvironments.defaultOutcome,
        version: flagEnvironments.version,
        rules: flagEnvironments.rules,
      })
      .from(flagEnvironments)
      .innerJoin(environments, eq(environments.id, flagEnvironments.environmentId))
      .where(eq(flagEnvironments.flagId, flag.id))
      .orderBy(asc(environments.position));
    return { flag, states };
  }

  /** The rules and the default outcome now, after checking that `baseVersion` is still current. */
  private async currentTargeting(
    tx: Transaction,
    flagId: string,
    environmentId: string,
    baseVersion: number,
  ): Promise<{ rules: readonly Rule[]; defaultOutcome: Outcome }> {
    const [state] = await tx
      .select({
        version: flagEnvironments.version,
        rules: flagEnvironments.rules,
        defaultOutcome: flagEnvironments.defaultOutcome,
      })
      .from(flagEnvironments)
      .where(
        and(eq(flagEnvironments.flagId, flagId), eq(flagEnvironments.environmentId, environmentId)),
      );
    if (state === undefined) {
      throw new Error('The flag has no state in the environment');
    }
    if (state.version !== baseVersion) {
      throw new ProblemException(
        409,
        'VERSION_CONFLICT',
        `Version ${String(baseVersion)} is not the current version`,
        { currentVersion: state.version },
      );
    }
    return state;
  }

  private async change(
    projectId: string,
    key: string,
    options: { rejectArchived: boolean },
    apply: (tx: Transaction, flag: FlagRow) => Promise<void>,
  ): Promise<FlagWithStates | undefined> {
    const found = await this.revisions.transaction(async (tx) => {
      const [flag] = await tx
        .select()
        .from(flags)
        .where(and(eq(flags.projectId, projectId), eq(flags.key, key)))
        .for('update');
      if (flag === undefined) {
        return false;
      }
      if (options.rejectArchived && flag.archivedAt !== null) {
        throw new ProblemException(409, 'FLAG_ARCHIVED');
      }
      await apply(tx, flag);
      return true;
    });
    if (!found) {
      return undefined;
    }
    return this.find(projectId, key);
  }
}

// Opaque to clients (ADR 0001); unique within the environment of the flag.
function newRuleId(taken: ReadonlySet<string>): string {
  for (;;) {
    const id = `r_${randomBytes(6).toString('base64url')}`;
    if (!taken.has(id)) {
      return id;
    }
  }
}

function newSalt(): string {
  return randomBytes(16).toString('base64url');
}
