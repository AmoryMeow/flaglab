import { Inject, Injectable } from '@nestjs/common';
import { apiKeyTypeSchema } from '@flaglab/contracts';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { type ApiKeyType, generateApiKey } from '#src/api-keys/api-key-secret.js';
import { DATABASE, type Database } from '#src/db/database.module.js';
import { apiKeys, environments } from '#src/db/schema/index.js';
import { ProblemException } from '#src/errors/problem.js';
import { RevisionAnnouncer } from '#src/revisions/revision-announcer.js';
import type { SdkClient } from '#src/sdk/sdk-client.js';

export type ApiKeyRow = typeof apiKeys.$inferSelect;

/** A key row with its plaintext, which exists only in the response that creates the key. */
export type CreatedApiKey = { row: ApiKeyRow; key: string };

export const API_KEY_LIMIT = 10;

@Injectable()
export class ApiKeysService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly announcer: RevisionAnnouncer,
  ) {}

  async create(
    environmentId: string,
    input: { type: ApiKeyType; name: string },
  ): Promise<CreatedApiKey> {
    return await this.db.transaction(async (tx) => {
      await tx
        .select({ id: environments.id })
        .from(environments)
        .where(eq(environments.id, environmentId))
        .for('update');

      const count = await tx.$count(
        apiKeys,
        and(eq(apiKeys.environmentId, environmentId), isNull(apiKeys.revokedAt)),
      );

      if (count >= API_KEY_LIMIT) {
        throw new ProblemException(409, 'API_KEY_LIMIT_REACHED');
      }
      const { key, hash, hint } = generateApiKey(input.type);

      const [row] = await tx
        .insert(apiKeys)
        .values({ keyHash: hash, hint, environmentId, type: input.type, name: input.name })
        .returning();

      if (row === undefined) {
        throw new Error('INSERT ... RETURNING returned no row');
      }
      return { row, key };
    });
  }

  list(environmentId: string): Promise<ApiKeyRow[]> {
    return this.db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.environmentId, environmentId))
      .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id));
  }

  async find(environmentId: string, id: string): Promise<ApiKeyRow | undefined> {
    const rows = await this.db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.environmentId, environmentId), eq(apiKeys.id, id)));
    return rows[0];
  }

  async findActiveByHash(keyHash: Buffer): Promise<SdkClient | undefined> {
    const rows = await this.db
      .select({
        keyId: apiKeys.id,
        projectId: environments.projectId,
        environmentId: apiKeys.environmentId,
        keyType: apiKeys.type,
      })
      .from(apiKeys)
      .innerJoin(environments, eq(environments.id, apiKeys.environmentId))
      .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)));
    return rows[0];
  }

  async revoke(environmentId: string, id: string): Promise<void> {
    const revoked = await this.db
      .update(apiKeys)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(apiKeys.id, id),
          eq(apiKeys.environmentId, environmentId),
          isNull(apiKeys.revokedAt),
        ),
      )
      .returning({ id: apiKeys.id });

    if (revoked.length === 0 && (await this.find(environmentId, id)) === undefined) {
      throw new ProblemException(404, 'API_KEY_NOT_FOUND');
    }
    if (revoked.length > 0) {
      this.announcer.announceRevokedKey(id);
    }
  }

  /** The keys among `ids` that are revoked or no longer exist. */
  async inactiveAmong(ids: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }
    const active = await this.db
      .select({ id: apiKeys.id })
      .from(apiKeys)
      .where(and(inArray(apiKeys.id, [...ids]), isNull(apiKeys.revokedAt)));
    const activeIds = new Set(active.map(({ id }) => id));
    return new Set(ids.filter((id) => !activeIds.has(id)));
  }

  async rotate(environmentId: string, id: string): Promise<CreatedApiKey> {
    const rotated = await this.db.transaction(async (tx) => {
      const [old] = await tx
        .update(apiKeys)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(apiKeys.id, id),
            eq(apiKeys.environmentId, environmentId),
            isNull(apiKeys.revokedAt),
          ),
        )
        .returning();

      if (old === undefined) {
        const [existing] = await tx
          .select()
          .from(apiKeys)
          .where(and(eq(apiKeys.environmentId, environmentId), eq(apiKeys.id, id)));

        throw existing === undefined
          ? new ProblemException(404, 'API_KEY_NOT_FOUND')
          : new ProblemException(409, 'API_KEY_REVOKED');
      }

      // api_keys_type_check allows only the types of apiKeyTypeSchema; a new type changes both.
      const { key, hash, hint } = generateApiKey(apiKeyTypeSchema.parse(old.type));

      const [row] = await tx
        .insert(apiKeys)
        .values({ environmentId, type: old.type, name: old.name, keyHash: hash, hint })
        .returning();
      if (row === undefined) {
        throw new Error('INSERT ... RETURNING returned no row');
      }
      return { row, key };
    });
    this.announcer.announceRevokedKey(id);
    return rotated;
  }
}
