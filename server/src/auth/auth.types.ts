/** Public representation of a user; never contains the recovery code or its hash. */
export interface AuthUser {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
}

/** Response of `POST /api/v1/auth/register`; the only place the raw recovery code appears. */
export interface RegisterResult {
  readonly user: AuthUser;
  readonly recoveryCode: string;
  readonly sessionToken: string;
}

/** Response of `POST /api/v1/auth/login`. */
export interface LoginResult {
  readonly user: AuthUser;
  readonly sessionToken: string;
}

/** Response of `GET /api/v1/auth/me`. */
export interface MeResult {
  readonly user: AuthUser;
}
