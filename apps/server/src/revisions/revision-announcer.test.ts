import { drizzle } from 'drizzle-orm/node-postgres';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';
import { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { recordRaisedRevisions } from '#src/revisions/raised-revisions.js';
import { RevisionAnnouncer } from '#src/revisions/revision-announcer.js';

const E1 = '00000000-0000-4000-8000-00000000000a';
const E2 = '00000000-0000-4000-8000-00000000000b';

// A pool whose transactions record their statements; `commit` fails when asked to.
function announcerWith(options: { commitFails?: boolean; publish?: () => Promise<number> } = {}) {
  const events: string[] = [];
  const query = (config: { text: string } | string) => {
    const text = typeof config === 'string' ? config : config.text;
    events.push(text);
    if (text === 'commit' && options.commitFails === true) {
      return Promise.reject(new Error('could not serialize access'));
    }
    return Promise.resolve({ rows: [], fields: [] });
  };
  const client = { query, release: () => undefined };
  const pool = Object.assign(new Pool(), { query, connect: () => Promise.resolve(client) });
  const publish = vi.fn<(channel: string, message: string) => Promise<number>>(
    (channel, message) => {
      events.push(`publish ${channel} ${message}`);
      return options.publish?.() ?? Promise.resolve(1);
    },
  );
  const redis = Object.assign(new Redis({ lazyConnect: true }), { publish });
  const logger = new PinoLogger({});
  const db = drizzle(pool);
  return { announcer: new RevisionAnnouncer(db, redis, logger), db, events, publish, logger };
}

describe('RevisionAnnouncer', () => {
  it('announces the last revision of each environment once the transaction commits', async () => {
    const { announcer, events } = announcerWith();
    await expect(
      announcer.transaction(async (tx) => {
        recordRaisedRevisions(tx, [
          { id: E1, revision: 3 },
          { id: E2, revision: 7 },
        ]);
        recordRaisedRevisions(tx, [{ id: E1, revision: 4 }]);
        return Promise.resolve('done');
      }),
    ).resolves.toBe('done');
    expect(events).toEqual([
      'begin',
      'commit',
      `publish revisions:${E1} 4`,
      `publish revisions:${E2} 7`,
    ]);
  });

  it('announces nothing when the transaction rolls back after raising a revision', async () => {
    const { announcer, publish } = announcerWith({ commitFails: true });
    await expect(
      announcer.transaction(async (tx) => {
        recordRaisedRevisions(tx, [{ id: E1, revision: 3 }]);
        return Promise.resolve();
      }),
    ).rejects.toThrow('Failed query: commit');
    expect(publish).not.toHaveBeenCalled();
  });

  it('announces nothing when the work fails', async () => {
    const { announcer, publish, events } = announcerWith();
    await expect(
      announcer.transaction(async (tx) => {
        recordRaisedRevisions(tx, [{ id: E1, revision: 3 }]);
        return Promise.reject(new Error('conflict'));
      }),
    ).rejects.toThrow('conflict');
    expect(events).toEqual(['begin', 'rollback']);
    expect(publish).not.toHaveBeenCalled();
  });

  it('neither waits for an announcement nor fails because of it, and logs the failure', async () => {
    const { announcer, logger } = announcerWith({
      publish: () => new Promise((_resolve, reject) => setTimeout(reject, 50, new Error('down'))),
    });
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    await expect(
      announcer.transaction(async (tx) => {
        recordRaisedRevisions(tx, [{ id: E1, revision: 3 }]);
        return Promise.resolve('done');
      }),
    ).resolves.toBe('done');
    expect(warn).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ environmentId: E1, revision: 3 }),
        'Announcing a revision failed',
      );
    });
  });

  it('logs a revoked key it could not announce', async () => {
    const { announcer, logger } = announcerWith({
      publish: () => Promise.reject(new Error('down')),
    });
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    announcer.announceRevokedKey('k1');
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ keyId: 'k1' }),
        'Announcing a revoked key failed',
      );
    });
  });

  it('refuses a revision raised outside a tracked transaction', async () => {
    const { db } = announcerWith();
    await expect(
      db.transaction(async (tx) => {
        recordRaisedRevisions(tx, [{ id: E1, revision: 1 }]);
        return Promise.resolve();
      }),
    ).rejects.toThrow('A revision was raised outside RevisionAnnouncer.transaction');
  });
});
