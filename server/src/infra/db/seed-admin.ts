import { existsSync } from 'node:fs';
import { argon2id, hash } from 'argon2';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import pino from 'pino';
import { z } from 'zod';
import { users, wallets } from './schema.js';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  ADMIN_EMAIL: z.string().trim().toLowerCase().pipe(z.email()),
  ADMIN_PASSWORD: z.string().min(10),
  ADMIN_NICKNAME: z.string().trim().min(3).max(32).default('admin'),
});

async function main(): Promise<void> {
  const logger = pino({ level: process.env.LOG_LEVEL ?? 'info', base: { script: 'seed-admin' } });
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    logger.fatal({ issues: parsed.error.issues }, 'Invalid environment for seed-admin');
    process.exitCode = 1;
    return;
  }

  const { DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NICKNAME } = parsed.data;
  const pool = new pg.Pool({ connectionString: DATABASE_URL });

  try {
    const db = drizzle(pool);
    const passwordHash = await hash(ADMIN_PASSWORD, { type: argon2id });

    const created = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          email: ADMIN_EMAIL,
          nickname: ADMIN_NICKNAME,
          passwordHash,
          role: 'admin',
        })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id });

      if (user === undefined) {
        return false;
      }
      await tx.insert(wallets).values({ userId: user.id });
      return true;
    });

    logger.info({ created, email: ADMIN_EMAIL }, 'seed-admin finished');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  pino({ level: 'fatal' }).fatal({ err: error }, 'seed-admin failed');
  process.exitCode = 1;
});
