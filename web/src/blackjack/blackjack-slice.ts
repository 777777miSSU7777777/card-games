import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { ErrorCode, GameView } from '../api/blackjack-api.js';
import { logout } from '../auth/auth-slice.js';
import type { BlackjackConnectionStatus, BlackjackSocketError } from './blackjack-socket.js';

/** Redux state of the realtime blackjack connection and the last public snapshot. */
export interface BlackjackState {
  readonly connection: BlackjackConnectionStatus;
  readonly game: GameView | null;
  /** Last error code reported by the socket; the UI localizes it and keeps the raw message out. */
  readonly error: ErrorCode | null;
}

/** Fresh blackjack state, also used when the room screen is left or the user signs out. */
export function createInitialBlackjackState(): BlackjackState {
  return {
    connection: 'idle',
    game: null,
    error: null,
  };
}

export const blackjackSlice = createSlice({
  name: 'blackjack',
  initialState: createInitialBlackjackState(),
  reducers: {
    /** Mirrors the socket lifecycle reported by `BlackjackSocket`. */
    connectionChanged(state, action: PayloadAction<BlackjackConnectionStatus>) {
      state.connection = action.payload;
    },
    /** Stores the latest authoritative `GameView` broadcast by the server. */
    gameReceived(state, action: PayloadAction<GameView>) {
      state.game = action.payload;
    },
    /** Stores the last error code; the UI shows a localized message for it. */
    errorReceived(state, action: PayloadAction<BlackjackSocketError>) {
      state.error = action.payload.code;
    },
    /** Dismisses the visible error, e.g. after the player acknowledges it. */
    errorCleared(state) {
      state.error = null;
    },
    /** Clears the connection snapshot when the table unmounts. */
    resetBlackjack() {
      return createInitialBlackjackState();
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(logout.fulfilled, () => createInitialBlackjackState())
      .addCase(logout.rejected, () => createInitialBlackjackState());
  },
});

export const { connectionChanged, errorCleared, errorReceived, gameReceived, resetBlackjack } =
  blackjackSlice.actions;

export const blackjackReducer = blackjackSlice.reducer;

export type { BlackjackConnectionStatus, BlackjackSocketError } from './blackjack-socket.js';
