import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { and, eq, gt } from 'drizzle-orm';
import { type Database, DB } from '../infra/db/db.module.js';
import { sessions, users } from '../infra/db/schema.js';
import type { LoginBody, RegisterBody } from './auth.schemas.js';
import type { AuthUser, LoginResult, RegisterResult } from './auth.types.js';
import {
  formatRecoveryCode,
  generateRecoveryCode,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from './recovery-code.js';
import {
  computeSessionExpiresAt,
  generateSessionToken,
  hashSessionToken,
} from './session-token.js';

const ERR_INVALID_RECOVERY_CODE = 'ERR_INVALID_RECOVERY_CODE';
const ERR_UNAUTHORIZED = 'ERR_UNAUTHORIZED';

/**
 * Owns the auth flows. Only sha256 digests of the recovery code and session token are ever
 * persisted; raw values leave the service only in the response of the call that issued them.
 */
@Injectable()
export class AuthService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Creates a user plus its first session and returns the one-time recovery code. */
  async register(input: RegisterBody): Promise<RegisterResult> {
    const recoveryCode = generateRecoveryCode();
    const recoveryCodeHash = hashRecoveryCode(recoveryCode);
    const sessionToken = generateSessionToken();
    const tokenHash = hashSessionToken(sessionToken);
    const expiresAt = computeSessionExpiresAt(new Date());

    const user = await this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(users)
        .values({ name: input.name, recoveryCodeHash })
        .returning();
      const created = inserted[0];
      if (!created) {
        throw new Error('User insert returned no row');
      }

      await tx.insert(sessions).values({ userId: created.id, tokenHash, expiresAt });
      return created;
    });

    return {
      user: toAuthUser(user),
      recoveryCode: formatRecoveryCode(recoveryCode),
      sessionToken,
    };
  }

  /** Exchanges a recovery code (any case, with or without dashes) for a new session. */
  async login(input: LoginBody): Promise<LoginResult> {
    const canonicalCode = normalizeRecoveryCode(input.recoveryCode);
    if (!canonicalCode) {
      throw invalidRecoveryCode();
    }

    const found = await this.db
      .select()
      .from(users)
      .where(eq(users.recoveryCodeHash, hashRecoveryCode(canonicalCode)))
      .limit(1);
    const user = found[0];
    if (!user) {
      throw invalidRecoveryCode();
    }

    const sessionToken = generateSessionToken();
    const expiresAt = computeSessionExpiresAt(new Date());
    await this.db
      .insert(sessions)
      .values({ userId: user.id, tokenHash: hashSessionToken(sessionToken), expiresAt });

    return { user: toAuthUser(user), sessionToken };
  }

  /**
   * Resolves the user behind a raw session token, rejecting absent, unknown, and expired
   * sessions with the same 401 payload.
   */
  async authenticate(sessionToken: string | undefined): Promise<AuthUser> {
    if (!sessionToken) {
      throw unauthorized();
    }

    const found = await this.db
      .select({ user: users })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(
        and(
          eq(sessions.tokenHash, hashSessionToken(sessionToken)),
          gt(sessions.expiresAt, new Date()),
        ),
      )
      .limit(1);
    const row = found[0];
    if (!row) {
      throw unauthorized();
    }

    return toAuthUser(row.user);
  }

  /** Deletes the session behind a valid token; invalid sessions are rejected first. */
  async logout(sessionToken: string | undefined): Promise<void> {
    if (!sessionToken) {
      throw unauthorized();
    }

    await this.authenticate(sessionToken);
    await this.db.delete(sessions).where(eq(sessions.tokenHash, hashSessionToken(sessionToken)));
  }
}

function toAuthUser(user: { id: string; name: string; createdAt: Date }): AuthUser {
  return { id: user.id, name: user.name, createdAt: user.createdAt.toISOString() };
}

function invalidRecoveryCode(): UnauthorizedException {
  return new UnauthorizedException({
    code: ERR_INVALID_RECOVERY_CODE,
    message: 'Invalid recovery code',
  });
}

function unauthorized(): UnauthorizedException {
  return new UnauthorizedException({ code: ERR_UNAUTHORIZED, message: 'Unauthorized' });
}
