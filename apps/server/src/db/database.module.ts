import { Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { PinoLogger } from 'nestjs-pino';
import { Pool } from 'pg';
import { CONFIG, ConfigModule } from '#src/config/config.module.js';
import type { Env } from '#src/config/env.js';
import { CLIENT_CLOSE_MS, waitAtMost } from '#src/lifecycle/wait-at-most.js';

export const PG_POOL = Symbol('PG_POOL');
export const DATABASE = Symbol('DATABASE');

export type Database = NodePgDatabase;
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: PG_POOL,
      inject: [CONFIG],
      useFactory: (config: Env) =>
        new Pool({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 5000 }),
    },
    {
      provide: DATABASE,
      inject: [PG_POOL],
      useFactory: (pool: Pool) => drizzle(pool),
    },
  ],
  exports: [PG_POOL, DATABASE],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly logger: PinoLogger,
  ) {
    logger.setContext(DatabaseModule.name);
    pool.on('error', (error) => logger.warn({ err: error }, 'Lost an idle PostgreSQL connection'));
  }

  async onApplicationShutdown(): Promise<void> {
    // end() also waits for connections still being opened, up to connectionTimeoutMillis when the
    // host drops packets.
    await waitAtMost(this.pool.end(), CLIENT_CLOSE_MS);
  }
}
