import { apiRequest } from './client.js';

/** Public user representation returned by the auth API. */
export interface User {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
}

/** Response of `POST /auth/login`. */
export interface AuthResponse {
  readonly user: User;
  readonly sessionToken: string;
}

/** Response of `POST /auth/register`; the only response that carries the recovery code. */
export interface RegisterResponse extends AuthResponse {
  readonly recoveryCode: string;
}

interface MeResponse {
  readonly user: User;
}

/** Creates an account and returns its one-time recovery code plus a session token. */
export function register(name: string): Promise<RegisterResponse> {
  return apiRequest<RegisterResponse>('/auth/register', {
    method: 'POST',
    body: { name },
  });
}

/** Exchanges a recovery code for a new session. */
export function login(recoveryCode: string): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/auth/login', {
    method: 'POST',
    body: { recoveryCode },
  });
}

/** Resolves the user behind the session token. */
export async function me(token: string): Promise<User> {
  const response = await apiRequest<MeResponse>('/auth/me', { token });
  return response.user;
}

/** Revokes the session behind the token. */
export function logout(token: string): Promise<void> {
  return apiRequest<void>('/auth/logout', { method: 'POST', token });
}
