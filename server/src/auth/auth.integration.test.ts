import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { hash } from 'argon2';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { users, wallets } from '../infra/db/schema.js';

type InjectResponse = Awaited<ReturnType<NestFastifyApplication['inject']>>;

const ADMIN_EMAIL = 'admin@example.com';
const ADMIN_PASSWORD = 'admin-password-123';
const USER_EMAIL = 'player@example.com';
const USER_PASSWORD = 'player-password-123';
const ENV_KEYS = [
  'DATABASE_URL',
  'JWT_PRIVATE_KEY_PATH',
  'JWT_PUBLIC_KEY_PATH',
  'NODE_ENV',
  'LOG_LEVEL',
  'COOKIE_SECURE',
] as const;

let container: StartedPostgreSqlContainer;
let app: NestFastifyApplication;
let keysDir: string;
let connectionString: string;
let adminCookie = '';
let inviteCode = '';

function sessionCookie(response: InjectResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (raw === undefined) {
    throw new Error('Response has no set-cookie header');
  }
  return raw.split(';')[0] ?? '';
}

function errorCode(response: InjectResponse): string {
  return (response.json() as { code: string }).code;
}

async function inviteAs(cookie: string): Promise<string> {
  const created = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/invites',
    headers: { cookie },
    payload: { count: 1 },
  });
  expect(created.statusCode).toBe(201);
  const body = created.json() as { codes: string[] };
  const code = body.codes[0];
  if (code === undefined) {
    throw new Error('No invite code returned');
  }
  return code;
}

async function walletBalance(email: string): Promise<string | undefined> {
  const pool = new pg.Pool({ connectionString });
  try {
    const result = await pool.query<{ balance: string }>(
      `select w.balance::text as balance
         from wallets w
         join users u on u.id = w.user_id
        where u.email = $1`,
      [email],
    );
    return result.rows[0]?.balance;
  } finally {
    await pool.end();
  }
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').withDatabase('card_games').start();
  connectionString = container.getConnectionUri();

  const pool = new pg.Pool({ connectionString });
  try {
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder: 'drizzle' });
    const passwordHash = await hash(ADMIN_PASSWORD);
    const [admin] = await db
      .insert(users)
      .values({ email: ADMIN_EMAIL, nickname: 'admin', passwordHash, role: 'admin' })
      .returning({ id: users.id });
    if (admin === undefined) {
      throw new Error('Failed to seed admin');
    }
    await db.insert(wallets).values({ userId: admin.id });
  } finally {
    await pool.end();
  }

  keysDir = await mkdtemp(join(tmpdir(), 'cg-keys-'));
  const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
  const privateKeyPath = join(keysDir, 'jwt-private.pem');
  const publicKeyPath = join(keysDir, 'jwt-public.pem');
  await writeFile(privateKeyPath, await exportPKCS8(privateKey));
  await writeFile(publicKeyPath, await exportSPKI(publicKey));

  process.env.DATABASE_URL = connectionString;
  process.env.JWT_PRIVATE_KEY_PATH = privateKeyPath;
  process.env.JWT_PUBLIC_KEY_PATH = publicKeyPath;
  process.env.NODE_ENV = 'test';
  process.env.LOG_LEVEL = 'error';
  process.env.COOKIE_SECURE = 'false';

  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
}, 120_000);

afterAll(async () => {
  await app?.close();
  await container?.stop();
  if (keysDir !== undefined) {
    await rm(keysDir, { recursive: true, force: true });
  }
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
});

describe('auth flow against PostgreSQL', () => {
  it('logs an admin in and creates an invite', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    adminCookie = sessionCookie(login);
    expect(adminCookie).toMatch(/^cg_token=/);

    inviteCode = await inviteAs(adminCookie);
    expect(inviteCode).toMatch(/^[A-Za-z0-9_-]{8}$/);
  });

  it('registers a player with the invite and creates a wallet', async () => {
    const registered = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        inviteCode,
        email: '  Player@Example.COM ',
        nickname: 'player',
        password: USER_PASSWORD,
      },
    });
    expect(registered.statusCode).toBe(201);
    const profile = registered.json() as { email: string; role: string; id: string };
    expect(profile.email).toBe(USER_EMAIL);
    expect(profile.role).toBe('player');
    expect(await walletBalance(USER_EMAIL)).toBe('1000');

    const reuse = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        inviteCode,
        email: 'other@example.com',
        nickname: 'other',
        password: USER_PASSWORD,
      },
    });
    expect(reuse.statusCode).toBe(409);
    expect(errorCode(reuse)).toBe('ERR_INVITE_INVALID');

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        inviteCode: await inviteAs(adminCookie),
        email: USER_EMAIL,
        nickname: 'other',
        password: USER_PASSWORD,
      },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(errorCode(duplicate)).toBe('ERR_EMAIL_TAKEN');

    const weakPassword = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        inviteCode: await inviteAs(adminCookie),
        email: 'weak@example.com',
        nickname: 'weak',
        password: 'short',
      },
    });
    expect(weakPassword.statusCode).toBe(400);
    expect(errorCode(weakPassword)).toBe('ERR_VALIDATION');
  });

  it('logs the player in, serves /me and enforces roles', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: USER_EMAIL, password: USER_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    const playerCookie = sessionCookie(login);

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: playerCookie },
    });
    expect(me.statusCode).toBe(200);
    expect((me.json() as { email: string }).email).toBe(USER_EMAIL);

    const forbidden = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/invites',
      headers: { cookie: playerCookie },
    });
    expect(forbidden.statusCode).toBe(403);
    expect(errorCode(forbidden)).toBe('ERR_FORBIDDEN');

    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/admin/invites' });
    expect(anonymous.statusCode).toBe(401);
    expect(errorCode(anonymous)).toBe('ERR_UNAUTHORIZED');

    const wrongPassword = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: USER_EMAIL, password: 'wrong-password-1' },
    });
    expect(wrongPassword.statusCode).toBe(401);
    expect(errorCode(wrongPassword)).toBe('ERR_INVALID_CREDENTIALS');

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: playerCookie },
    });
    expect(logout.statusCode).toBe(204);

    const anonymousMe = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    expect(anonymousMe.statusCode).toBe(401);
    expect(errorCode(anonymousMe)).toBe('ERR_UNAUTHORIZED');
  });
});
