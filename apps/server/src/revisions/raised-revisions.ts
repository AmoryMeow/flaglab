import type { Transaction } from '#src/db/database.module.js';

// The revisions an open transaction has raised, by environment ID, announced once it commits.
const raised = new WeakMap<Transaction, Map<string, number>>();

export function trackRaisedRevisions(tx: Transaction): Map<string, number> {
  const revisions = new Map<string, number>();
  raised.set(tx, revisions);
  return revisions;
}

export function recordRaisedRevisions(
  tx: Transaction,
  rows: readonly { id: string; revision: number }[],
): void {
  const revisions = raised.get(tx);
  // A revision raised outside RevisionAnnouncer.transaction would never reach connected SDKs.
  if (revisions === undefined) {
    throw new Error('A revision was raised outside RevisionAnnouncer.transaction');
  }
  for (const { id, revision } of rows) {
    revisions.set(id, revision);
  }
}
