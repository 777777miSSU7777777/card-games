import { existsSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import pino from 'pino';
import { z } from 'zod';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
});

async function main(): Promise<void> {
  const logger = pino({ level: process.env.LOG_LEVEL ?? 'info', base: { script: 'migrate' } });
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    logger.fatal({ issues: parsed.error.issues }, 'Invalid environment for migrate');
    process.exitCode = 1;
    return;
  }

  const pool = new pg.Pool({ connectionString: parsed.data.DATABASE_URL });
  try {
    await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
    logger.info('migrations applied');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  pino({ level: 'fatal' }).fatal({ err: error }, 'migrate failed');
  process.exitCode = 1;
});
