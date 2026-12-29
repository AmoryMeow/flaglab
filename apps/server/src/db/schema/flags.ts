import type { flagConfigSchema, outcomeSchema } from '@flaglab/contracts';
import type { Rule } from '@flaglab/rules';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { z } from 'zod';
import { environments, projects } from './projects.js';

export type FlagVariant = { key: string; value: string | boolean };
export type Outcome = z.output<typeof outcomeSchema>;
export type FlagSnapshot = z.output<typeof flagConfigSchema>;
export type VersionChange =
  | 'create'
  | 'enable'
  | 'disable'
  | 'kill'
  | 'variants'
  | 'unarchive'
  | 'targeting'
  | 'rollback'
  | 'salt';

export const flags = pgTable(
  'flags',
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid('project_id').notNull(),
    key: text().notNull(),
    name: text().notNull(),
    description: text(),
    owner: text(),
    type: text().notNull(),
    source: text().notNull(),
    // Read and written with the flag as a whole, and copied whole into published versions.
    variants: jsonb().notNull().$type<FlagVariant[]>(),
    offVariant: text('off_variant').notNull(),
    salt: text().notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'flags_project_id_fkey',
      columns: [table.projectId],
      foreignColumns: [projects.id],
    }),
    // Archived flags keep their key, so a key is never given to a second flag.
    unique('flags_project_id_key_unique').on(table.projectId, table.key),
    check('flags_type_check', sql`${table.type} IN ('boolean', 'string')`),
    check('flags_source_check', sql`${table.source} IN ('code', 'admin')`),
  ],
);

// The current state of a flag in each environment. Its published versions are in flag_versions, and
// the latest one always matches this row.
export const flagEnvironments = pgTable(
  'flag_environments',
  {
    flagId: uuid('flag_id').notNull(),
    environmentId: uuid('environment_id').notNull(),
    enabled: boolean().notNull().default(false),
    // For the admin only: in the SDK configuration a killed flag is just disabled.
    killedAt: timestamp('killed_at', { withTimezone: true }),
    defaultOutcome: jsonb('default_outcome').notNull().$type<Outcome>(),
    rules: jsonb().notNull().default([]).$type<readonly Rule[]>(),
    // The number of the latest published version; 0 only inside the transaction that creates the flag.
    version: integer().notNull().default(0),
  },
  (table) => [
    primaryKey({ name: 'flag_environments_pkey', columns: [table.flagId, table.environmentId] }),
    foreignKey({
      name: 'flag_environments_flag_id_fkey',
      columns: [table.flagId],
      foreignColumns: [flags.id],
    }),
    foreignKey({
      name: 'flag_environments_environment_id_fkey',
      columns: [table.environmentId],
      foreignColumns: [environments.id],
    }),
    // The configuration of one environment is built from all of its flags (#16).
    index('flag_environments_environment_id_idx').on(table.environmentId),
  ],
);

// Append-only: nothing updates or deletes a published version.
export const flagVersions = pgTable(
  'flag_versions',
  {
    flagId: uuid('flag_id').notNull(),
    environmentId: uuid('environment_id').notNull(),
    version: integer().notNull(),
    change: text().notNull().$type<VersionChange>(),
    snapshot: jsonb().notNull().$type<FlagSnapshot>(),
    // The version a rollback restored the rules and the default outcome of.
    restoredVersion: integer('restored_version'),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'flag_versions_pkey',
      columns: [table.flagId, table.environmentId, table.version],
    }),
    foreignKey({
      name: 'flag_versions_flag_environment_fkey',
      columns: [table.flagId, table.environmentId],
      foreignColumns: [flagEnvironments.flagId, flagEnvironments.environmentId],
    }),
    check(
      'flag_versions_restored_version_check',
      sql`(${table.change} = 'rollback') = (${table.restoredVersion} IS NOT NULL)`,
    ),
  ],
);
