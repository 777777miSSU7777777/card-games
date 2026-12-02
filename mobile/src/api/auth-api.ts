import { apiRequest } from './client';

/** Public user representation returned by the API; never contains secrets. */
export interface AuthUser {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
}

/** Authenticated session; the token is kept in memory only and never persisted. */
export interface AuthSession {
  readonly user: AuthUser;
  readonly sessionToken: string;
}

/** Response of `POST /auth/register`; the only response that carries the recovery code. */
export interface RegisterResult extends AuthSession {
  readonly recoveryCode: string;
}

/** Response of `POST /auth/login`. */
export type LoginResult = AuthSession;

/** Response of `GET /auth/me`. */
export interface MeResult {
  readonly user: AuthUser;
}

/** Creates an account by name; the returned recovery code must be shown exactly once. */
export function register(name: string): Promise<RegisterResult> {
  return apiRequest<RegisterResult>('/auth/register', { method: 'POST', body: { name } });
}

/** Exchanges a recovery code (any case, with or without dashes) for a new session. */
export function login(recoveryCode: string): Promise<LoginResult> {
  return apiRequest<LoginResult>('/auth/login', { method: 'POST', body: { recoveryCode } });
}

/** Resolves the user behind a session token. */
export function me(sessionToken: string): Promise<MeResult> {
  return apiRequest<MeResult>('/auth/me', { token: sessionToken });
}

/** Revokes the server-side session; callers still clear local state if this rejects. */
export async function logout(sessionToken: string): Promise<void> {
  await apiRequest<void>('/auth/logout', { method: 'POST', token: sessionToken });
}
