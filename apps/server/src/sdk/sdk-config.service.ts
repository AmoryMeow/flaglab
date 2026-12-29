import { Inject, Injectable } from '@nestjs/common';
import { FORMAT_VERSION, type sdkConfigSchema } from '@flaglab/contracts';
import { and, eq, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { DATABASE, type Database } from '#src/db/database.module.js';
import {
  environments,
  flagEnvironments,
  flags,
  type FlagSnapshot,
  flagVersions,
} from '#src/db/schema/index.js';

export type SdkConfig = z.output<typeof sdkConfigSchema>;

@Injectable()
export class SdkConfigService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async revision(environmentId: string): Promise<number> {
    const [row] = await this.db
      .select({ revision: environments.revision })
      .from(environments)
      .where(eq(environments.id, environmentId));
    if (row === undefined) {
      throw new Error('The environment of an active API key was not found');
    }
    return row.revision;
  }

  // One statement sees one snapshot of the database, so the revision always names these flags.
  async config(environmentId: string): Promise<SdkConfig> {
    const rows = await this.db
      .select({
        revision: environments.revision,
        key: flags.key,
        snapshot: flagVersions.snapshot,
      })
      .from(environments)
      .leftJoin(flagEnvironments, eq(flagEnvironments.environmentId, environments.id))
      .leftJoin(flags, and(eq(flags.id, flagEnvironments.flagId), isNull(flags.archivedAt)))
      .leftJoin(
        flagVersions,
        and(
          eq(flagVersions.flagId, flags.id),
          eq(flagVersions.environmentId, environments.id),
          eq(flagVersions.version, flagEnvironments.version),
        ),
      )
      .where(eq(environments.id, environmentId));

    const [first] = rows;
    if (first === undefined) {
      throw new Error('The environment of an active API key was not found');
    }
    const published: Record<string, FlagSnapshot> = {};
    for (const { key, snapshot } of rows) {
      if (key !== null && snapshot !== null) {
        published[key] = snapshot;
      }
    }
    return { formatVersion: FORMAT_VERSION, revision: first.revision, flags: published };
  }
}
