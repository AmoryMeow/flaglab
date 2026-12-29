import { environmentStateSchema, flagConfigSchema, flagDefinitionSchema } from '@flaglab/contracts';
import { minFormatVersion } from '@flaglab/rules';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Transaction } from '#src/db/database.module.js';
import {
  environments,
  flagEnvironments,
  flags,
  type FlagSnapshot,
  flagVersions,
  type VersionChange,
} from '#src/db/schema/index.js';
import { recordRaisedRevisions } from '#src/revisions/raised-revisions.js';

type FlagRow = typeof flags.$inferSelect;
type StateRow = typeof flagEnvironments.$inferSelect;

export function buildSnapshot(flag: FlagRow, state: StateRow): FlagSnapshot {
  const definition = flagDefinitionSchema.parse(flag);
  const environment = environmentStateSchema.parse(state);
  return flagConfigSchema.parse({
    ...definition,
    ...environment,
    minFormatVersion: minFormatVersion(definition, environment),
  });
}

/** The ids of the environments a flag has a state in. */
export async function flagEnvironmentIds(tx: Transaction, flagId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: flagEnvironments.environmentId })
    .from(flagEnvironments)
    .where(eq(flagEnvironments.flagId, flagId));
  return rows.map(({ id }) => id);
}

/** Adds 1 to the revision of each environment; they are announced once the transaction commits. */
export async function raiseRevisions(tx: Transaction, environmentIds: string[]): Promise<void> {
  // Two transactions that lock the same environments in a different order would deadlock.
  await tx
    .select({ id: environments.id })
    .from(environments)
    .where(inArray(environments.id, environmentIds))
    .orderBy(environments.id)
    .for('no key update');

  const raised = await tx
    .update(environments)
    .set({ revision: sql`${environments.revision} + 1` })
    .where(inArray(environments.id, environmentIds))
    .returning({ id: environments.id, revision: environments.revision });
  recordRaisedRevisions(tx, raised);
}

/**
 * Publishes the current state of a flag as a new version in each of the environments. The caller
 * holds the lock on the flag row.
 */
export async function publish(
  tx: Transaction,
  flagId: string,
  environmentIds: string[],
  change: VersionChange,
  restoredVersion: number | null = null,
): Promise<void> {
  if (environmentIds.length === 0) {
    return;
  }
  const [flag] = await tx.select().from(flags).where(eq(flags.id, flagId));
  if (flag === undefined) {
    throw new Error('The flag to publish was not found');
  }

  const states: StateRow[] = await tx
    .update(flagEnvironments)
    .set({ version: sql`${flagEnvironments.version} + 1` })
    .where(
      and(
        eq(flagEnvironments.flagId, flagId),
        inArray(flagEnvironments.environmentId, environmentIds),
      ),
    )
    .returning();

  await tx.insert(flagVersions).values(
    states.map((state) => ({
      flagId: state.flagId,
      environmentId: state.environmentId,
      version: state.version,
      change,
      restoredVersion,
      snapshot: buildSnapshot(flag, state),
    })),
  );

  await raiseRevisions(tx, environmentIds);
}
