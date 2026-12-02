import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import {
  type AuthResponse,
  login as loginRequest,
  logout as logoutRequest,
  me as meRequest,
  type RegisterResponse,
  register as registerRequest,
  type User,
} from '../api/auth-api.js';
import { ApiError } from '../api/client.js';
import { clearSessionToken, getSessionToken, setSessionToken } from './session-storage.js';

/** High-level auth state used by `App` to choose the current screen. */
export type AuthStatus = 'bootstrapping' | 'anonymous' | 'authenticated';

/** Serializable error shape; the message itself is localized at render time by code/status. */
export interface AuthError {
  readonly status: number | null;
  readonly code: string | null;
}

export interface AuthState {
  readonly status: AuthStatus;
  readonly user: User | null;
  /** One-time recovery code; lives in memory only and is never persisted. */
  readonly recoveryCode: string | null;
  readonly error: AuthError | null;
  readonly pending: boolean;
}

const UNKNOWN_ERROR: AuthError = { status: null, code: null };

const initialState: AuthState = {
  status: 'bootstrapping',
  user: null,
  recoveryCode: null,
  error: null,
  pending: false,
};

interface RegisterInput {
  readonly name: string;
}

interface LoginInput {
  readonly recoveryCode: string;
}

/**
 * Restores the session from localStorage on startup.
 *
 * A 401 means the session is gone, so the token is cleared; a transport failure preserves
 * the token and surfaces a localized error instead of signing the user out silently.
 */
export const bootstrap = createAsyncThunk<User | null, void, { rejectValue: AuthError }>(
  'auth/bootstrap',
  async (_arg, { rejectWithValue }) => {
    const token = getSessionToken();
    if (token === null) {
      return null;
    }

    try {
      return await meRequest(token);
    } catch (error) {
      const authError = toAuthError(error);
      if (authError.status === 401) {
        clearSessionToken();
      }
      return rejectWithValue(authError);
    }
  },
);

/** Creates an account, stores its session token, and keeps the recovery code in memory. */
export const register = createAsyncThunk<
  RegisterResponse,
  RegisterInput,
  { rejectValue: AuthError }
>('auth/register', async (input, { rejectWithValue }) => {
  try {
    const response = await registerRequest(input.name);
    setSessionToken(response.sessionToken);
    return response;
  } catch (error) {
    return rejectWithValue(toAuthError(error));
  }
});

/** Signs in with a recovery code and stores the new session token. */
export const login = createAsyncThunk<AuthResponse, LoginInput, { rejectValue: AuthError }>(
  'auth/login',
  async (input, { rejectWithValue }) => {
    try {
      const response = await loginRequest(input.recoveryCode);
      setSessionToken(response.sessionToken);
      return response;
    } catch (error) {
      return rejectWithValue(toAuthError(error));
    }
  },
);

/**
 * Revokes the remote session and always signs out locally.
 *
 * The token is deleted even when the request fails, so a network or server error can never
 * leave the user stuck in a signed-in state.
 */
export const logout = createAsyncThunk<void, void, { rejectValue: AuthError }>(
  'auth/logout',
  async (_arg, { rejectWithValue }) => {
    const token = getSessionToken();
    try {
      if (token !== null) {
        await logoutRequest(token);
      }
    } catch (error) {
      clearSessionToken();
      return rejectWithValue(toAuthError(error));
    }

    clearSessionToken();
  },
);

export const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    /** Hides the one-time recovery code after the user confirms it was saved. */
    dismissRecoveryCode(state) {
      state.recoveryCode = null;
    },
    /** Clears a previous request error, e.g. when switching between auth modes. */
    clearError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(bootstrap.pending, (state) => {
        state.pending = true;
        state.error = null;
      })
      .addCase(bootstrap.fulfilled, (state, action) => {
        state.status = action.payload === null ? 'anonymous' : 'authenticated';
        state.user = action.payload;
        state.recoveryCode = null;
        state.error = null;
        state.pending = false;
      })
      .addCase(bootstrap.rejected, (state, action) => {
        state.status = 'anonymous';
        state.user = null;
        state.recoveryCode = null;
        state.error = action.payload ?? UNKNOWN_ERROR;
        state.pending = false;
      })
      .addCase(register.pending, (state) => {
        state.pending = true;
        state.error = null;
      })
      .addCase(register.fulfilled, (state, action) => {
        state.status = 'authenticated';
        state.user = action.payload.user;
        state.recoveryCode = action.payload.recoveryCode;
        state.error = null;
        state.pending = false;
      })
      .addCase(register.rejected, (state, action) => {
        state.status = 'anonymous';
        state.user = null;
        state.recoveryCode = null;
        state.error = action.payload ?? UNKNOWN_ERROR;
        state.pending = false;
      })
      .addCase(login.pending, (state) => {
        state.pending = true;
        state.error = null;
      })
      .addCase(login.fulfilled, (state, action) => {
        state.status = 'authenticated';
        state.user = action.payload.user;
        state.recoveryCode = null;
        state.error = null;
        state.pending = false;
      })
      .addCase(login.rejected, (state, action) => {
        state.status = 'anonymous';
        state.user = null;
        state.recoveryCode = null;
        state.error = action.payload ?? UNKNOWN_ERROR;
        state.pending = false;
      })
      .addCase(logout.pending, (state) => {
        state.pending = true;
        state.error = null;
      })
      .addCase(logout.fulfilled, (state) => {
        state.status = 'anonymous';
        state.user = null;
        state.recoveryCode = null;
        state.error = null;
        state.pending = false;
      })
      .addCase(logout.rejected, (state, action) => {
        state.status = 'anonymous';
        state.user = null;
        state.recoveryCode = null;
        state.error = action.payload ?? UNKNOWN_ERROR;
        state.pending = false;
      });
  },
});

export const { clearError, dismissRecoveryCode } = authSlice.actions;
export const authReducer = authSlice.reducer;

function toAuthError(error: unknown): AuthError {
  if (error instanceof ApiError) {
    return { status: error.status, code: error.code };
  }

  return UNKNOWN_ERROR;
}
