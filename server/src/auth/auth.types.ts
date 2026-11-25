export type UserRole = 'player' | 'admin';

export interface UserProfile {
  readonly id: string;
  readonly email: string;
  readonly nickname: string;
  readonly role: UserRole;
  readonly locale: string;
  readonly isBlocked: boolean;
  readonly createdAt: Date;
}

export interface AuthUser {
  readonly id: string;
  readonly role: UserRole;
}

export type TokenPayload = AuthUser;

export function roleOf(value: string): UserRole {
  return value === 'admin' ? 'admin' : 'player';
}
