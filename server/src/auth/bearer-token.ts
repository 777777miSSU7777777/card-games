/**
 * Extracts the token from `Authorization: Bearer <token>`.
 *
 * Returns `undefined` for any malformed header so callers answer with the single
 * `ERR_UNAUTHORIZED` contract instead of leaking format details.
 */
export function extractBearerToken(authorization: string | undefined): string | undefined {
  if (!authorization) {
    return undefined;
  }

  const [scheme, token, ...rest] = authorization.trim().split(/\s+/);
  if (rest.length > 0 || !token || scheme?.toLowerCase() !== 'bearer') {
    return undefined;
  }

  return token;
}
