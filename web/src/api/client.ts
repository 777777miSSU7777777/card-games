const DEFAULT_API_BASE_URL = '/api/v1';
const NETWORK_ERROR_MESSAGE = 'Network request failed';

/** Error raised for every non-2xx response and for transport failures. */
export class ApiError extends Error {
  /** HTTP status, or 0 when the request never reached the server. */
  readonly status: number;

  /** Stable machine-readable code from the API body (`ERR_*`), when present. */
  readonly code: string | null;

  constructor(status: number, code: string | null, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

interface RequestOptions {
  readonly method?: 'GET' | 'POST' | 'DELETE';
  readonly body?: unknown;
  readonly token?: string;
}

interface ErrorPayload {
  readonly code: string | null;
  readonly message: string | null;
}

const configuredBaseUrl = import.meta.env.VITE_API_URL;
const apiBaseUrl =
  typeof configuredBaseUrl === 'string' && configuredBaseUrl.length > 0
    ? configuredBaseUrl.replace(/\/+$/, '')
    : DEFAULT_API_BASE_URL;

/**
 * Performs a JSON request against the API and returns the parsed response body.
 *
 * Non-2xx responses become `ApiError` with the server's `{code, message}` body (Nest keeps
 * framework details out of that contract); transport failures use status 0. Nothing is
 * logged, so tokens and recovery codes never reach the console.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token !== undefined && options.token.length > 0) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, null, NETWORK_ERROR_MESSAGE);
  }

  if (!response.ok) {
    const payload = await readErrorPayload(response);
    throw new ApiError(
      response.status,
      payload.code,
      payload.message ?? `Request failed with status ${response.status}`,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (text.length === 0) {
    return undefined as T;
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(response.status, null, 'Invalid JSON response');
  }
}

async function readErrorPayload(response: Response): Promise<ErrorPayload> {
  try {
    const text = await response.text();
    if (text.length === 0) {
      return { code: null, message: null };
    }

    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null) {
      return { code: null, message: null };
    }

    const body = parsed as Record<string, unknown>;
    const code = typeof body.code === 'string' ? body.code : null;
    const message = normalizeMessage(body.message);
    return { code, message };
  } catch {
    return { code: null, message: null };
  }
}

function normalizeMessage(value: unknown): string | null {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    const parts = value.filter((part): part is string => typeof part === 'string');
    return parts.length > 0 ? parts.join('; ') : null;
  }

  return null;
}
