import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { environments } from './projects.js';

// Drizzle has no bytea column type; pg reads and writes bytea as a Buffer.
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid().primaryKey().defaultRandom(),
    environmentId: uuid('environment_id').notNull(),
    type: text().notNull(),
    name: text().notNull(),
    // SHA-256 of the whole key: the plaintext is never stored (ADR 0006).
    keyHash: bytea('key_hash').notNull(),
    hint: text().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'api_keys_environment_id_fkey',
      columns: [table.environmentId],
      foreignColumns: [environments.id],
    }),
    unique('api_keys_key_hash_unique').on(table.keyHash),
    check('api_keys_type_check', sql`${table.type} IN ('client', 'server')`),
    index('api_keys_environment_id_idx').on(table.environmentId),
  ],
);
