import { InvalidConfigError, parseMigrationEnv } from '#src/config/env.js';
import { runMigrations } from '#src/db/migrations.js';

// Node reports a failed connection to every address of a host, such as localhost, as an
// AggregateError with an empty message.
function reasonText(error: unknown): string {
  if (error instanceof AggregateError && error.message === '') {
    return error.errors.map(reasonText).join('; ');
  }
  return error instanceof Error ? error.message : String(error);
}

try {
  const { DATABASE_URL } = parseMigrationEnv(process.env);
  await runMigrations(DATABASE_URL);
  process.stdout.write('Migrations applied\n');
} catch (error) {
  // Drizzle wraps the driver's error, which says why the query failed, in its own "Failed query".
  const reason = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  const message =
    reason instanceof InvalidConfigError
      ? reason.message
      : `Migration failed: ${reasonText(reason)}`;
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}
