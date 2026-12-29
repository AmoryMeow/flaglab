import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';
import { DATABASE, type Database, type Transaction } from '#src/db/database.module.js';
import { REDIS } from '#src/redis/redis.module.js';
import { trackRaisedRevisions } from '#src/revisions/raised-revisions.js';
import { REVOKED_KEYS_CHANNEL, revisionChannel } from '#src/revisions/revision-channel.js';

@Injectable()
export class RevisionAnnouncer {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly logger: PinoLogger,
  ) {
    logger.setContext(RevisionAnnouncer.name);
  }

  /**
   * Runs `work` in a transaction and, once it commits, announces the environment revisions it
   * raised. Other instances read the configuration when they hear it, so an earlier announcement
   * would make them read the old one.
   */
  async transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
    let revisions = new Map<string, number>();
    const result = await this.db.transaction(async (tx) => {
      revisions = trackRaisedRevisions(tx);
      return work(tx);
    });
    for (const [environmentId, revision] of revisions) {
      this.announce(environmentId, revision);
    }
    return result;
  }

  /**
   * Announces a key revoked by a committed change, so every instance closes the key's streams.
   * Not awaited, like a revision; instances recheck the keys of their streams.
   */
  announceRevokedKey(keyId: string): void {
    this.redis.publish(REVOKED_KEYS_CHANNEL, keyId).catch((error: unknown) => {
      this.logger.warn({ err: error, keyId }, 'Announcing a revoked key failed');
    });
  }

  // Not awaited: ioredis holds commands while Redis is down, and a publish, the kill switch
  // included, must not wait for it. Instances recheck revisions, so a lost announcement only delays.
  private announce(environmentId: string, revision: number): void {
    this.redis.publish(revisionChannel(environmentId), String(revision)).catch((error: unknown) => {
      this.logger.warn({ err: error, environmentId, revision }, 'Announcing a revision failed');
    });
  }
}
