/** Origin used when `EXPO_PUBLIC_API_URL` is not set. */
const DEFAULT_API_ORIGIN = 'http://localhost:8080';

/** Path prefix of the versioned API. */
const API_PATH_PREFIX = '/api/v1';

/** Client-side code used when the request never reached the server. */
export const ERR_NETWORK = 'ERR_NETWORK';

/** Client-side code used when the server answered with a body that is not valid JSON. */
export const ERR_INVALID_RESPONSE = 'ERR_INVALID_RESPONSE';

/**
 * Resolves the absolute API base URL from `EXPO_PUBLIC_API_URL`.
 *
 * The variable holds the server origin only; `/api/v1` is appended here so a missing or
 * trailing slash in `.env` cannot produce a doubled separator.
 */
function resolveApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  const origin = configured ? configured.replace(/\/+$/, '') : DEFAULT_API_ORIGIN;
  return `${origin}${API_PATH_PREFIX}`;
}

/** Absolute `/api/v1` base URL used by every request in the app. */
export const API_BASE_URL = resolveApiBaseUrl();

/**
 * A failed HTTP request with the machine-readable code from the API error contract.
 *
 * The server `message` is technical English and must not be shown to users; UI code maps
 * `code`/`status` to a localized message instead.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(status: number, code: string | null, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    // Keeps `instanceof ApiError` working if the class is transpiled to older targets.
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

export interface ApiRequestOptions {
  readonly method?: 'GET' | 'POST' | 'DELETE';
  readonly body?: unknown;
  readonly token?: string;
}

/**
 * Performs a JSON request against the API and returns the parsed body.
 *
 * Transport failures and malformed responses are normalized to `ApiError` too, so callers
 * only have to handle one error type and never log raw payloads or headers.
 */
export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { method = 'GET', body, token } = options;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token !== undefined) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, ERR_NETWORK, 'Network request failed');
  }

  if (!response.ok) {
    const failure = await readFailure(response);
    throw new ApiError(response.status, failure.code, failure.message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(response.status, ERR_INVALID_RESPONSE, 'Invalid JSON response');
  }
}

interface FailurePayload {
  readonly code: string | null;
  readonly message: string;
}

/** Extracts `{ code, message }` from an error response, falling back to the HTTP status. */
async function readFailure(response: Response): Promise<FailurePayload> {
  const fallback: FailurePayload = { code: null, message: `HTTP ${response.status}` };

  try {
    const text = await response.text();
    if (!text) {
      return fallback;
    }

    const payload: unknown = JSON.parse(text);
    if (typeof payload !== 'object' || payload === null) {
      return fallback;
    }

    const record = payload as Record<string, unknown>;
    return {
      code: typeof record.code === 'string' ? record.code : null,
      message: typeof record.message === 'string' ? record.message : fallback.message,
    };
  } catch {
    return fallback;
  }
}
