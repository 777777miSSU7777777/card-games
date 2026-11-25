import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { type Database, DB } from '../infra/db/db.module.js';
import { invites, users, wallets } from '../infra/db/schema.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';
import { roleOf, type UserProfile } from './auth.types.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';

type UserRow = typeof users.$inferSelect;

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
  ) {}

  async register(input: RegisterInput): Promise<UserProfile> {
    const passwordHash = await this.passwords.hash(input.password);

    try {
      return await this.db.transaction(async (tx) => {
        const [invite] = await tx
          .select()
          .from(invites)
          .where(eq(invites.code, input.inviteCode))
          .for('update');
        if (invite === undefined || invite.usedBy !== null) {
          throw new ConflictException({ code: 'ERR_INVITE_INVALID' });
        }

        const [created] = await tx
          .insert(users)
          .values({ email: input.email, nickname: input.nickname, passwordHash })
          .returning();
        if (created === undefined) {
          throw new Error('User insert returned no row');
        }

        await tx.insert(wallets).values({ userId: created.id });
        await tx
          .update(invites)
          .set({ usedBy: created.id, usedAt: new Date() })
          .where(eq(invites.code, invite.code));

        return toProfile(created);
      });
    } catch (error) {
      if (error instanceof ConflictException) {
        throw error;
      }
      const constraint = uniqueViolationConstraint(error);
      if (constraint === 'users_email_unique') {
        throw new ConflictException({ code: 'ERR_EMAIL_TAKEN' });
      }
      if (constraint === 'users_nickname_unique') {
        throw new ConflictException({ code: 'ERR_NICKNAME_TAKEN' });
      }
      throw error;
    }
  }

  async login(input: LoginInput): Promise<{ user: UserProfile; token: string }> {
    const [user] = await this.db.select().from(users).where(eq(users.email, input.email));
    if (user === undefined) {
      throw new UnauthorizedException({ code: 'ERR_INVALID_CREDENTIALS' });
    }

    const passwordMatches = await this.passwords.verify(user.passwordHash, input.password);
    if (!passwordMatches) {
      throw new UnauthorizedException({ code: 'ERR_INVALID_CREDENTIALS' });
    }
    if (user.isBlocked) {
      throw new ForbiddenException({ code: 'ERR_ACCOUNT_BLOCKED' });
    }

    const token = await this.tokens.sign({ id: user.id, role: roleOf(user.role) });
    return { user: toProfile(user), token };
  }

  async me(userId: string): Promise<UserProfile> {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (user === undefined) {
      throw new UnauthorizedException({ code: 'ERR_UNAUTHORIZED' });
    }
    return toProfile(user);
  }
}

function toProfile(user: UserRow): UserProfile {
  return {
    id: user.id,
    email: user.email,
    nickname: user.nickname,
    role: roleOf(user.role),
    locale: user.locale,
    isBlocked: user.isBlocked,
    createdAt: user.createdAt,
  };
}

/**
 * Drizzle wraps driver errors, so the Postgres error code and constraint name
 * may live on `cause` rather than on the thrown error itself.
 */
function uniqueViolationConstraint(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current !== 'object' || current === null) {
      return undefined;
    }
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };
    if (code === '23505' && typeof constraint === 'string') {
      return constraint;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}
