import {
  createAsyncThunk,
  createSlice,
  type PayloadAction,
  type WritableDraft,
} from '@reduxjs/toolkit';
import { ApiError } from '../api/client.js';
import {
  createRoom as createRoomRequest,
  deleteRoom as deleteRoomRequest,
  type Game,
  getRoom as getRoomRequest,
  joinRoom as joinRoomRequest,
  leaveRoom as leaveRoomRequest,
  listRooms as listRoomsRequest,
  type Room,
  type RoomMember,
  type RoomSummary,
  removeRoomMember as removeRoomMemberRequest,
} from '../api/rooms-api.js';
import type { RoomSocketErrorCode } from '../api/rooms-socket-api.js';
import { logout } from '../auth/auth-slice.js';
import { getSessionToken } from '../auth/session-storage.js';
import type { RoomsConnectionStatus, RoomsSocketError } from './rooms-socket.js';

/** Serializable room error; the message is localized at render time by code/status. */
export interface RoomError {
  readonly status: number | null;
  readonly code: string | null;
}

/** Mutating room action currently in flight; used to disable controls and show spinners. */
export type RoomAction = 'open' | 'create' | 'join' | 'leave' | 'delete' | 'kick';

export interface RoomsState {
  readonly rooms: RoomSummary[];
  readonly listPending: boolean;
  readonly listError: RoomError | null;
  readonly selectedRoom: Room | null;
  readonly actionPending: RoomAction | null;
  readonly createError: RoomError | null;
  readonly joinError: RoomError | null;
  readonly roomError: RoomError | null;
  readonly realtimeStatus: RoomsConnectionStatus;
  /** Users with an open room socket; meaningful only when `realtimeStatus` is `open`. */
  readonly onlineUserIds: string[];
  readonly realtimeError: RoomSocketErrorCode | null;
}

interface KickMemberInput {
  readonly roomId: string;
  readonly userId: string;
}

const UNKNOWN_ROOM_ERROR: RoomError = { status: null, code: null };

function createInitialState(): RoomsState {
  return {
    rooms: [],
    listPending: false,
    listError: null,
    selectedRoom: null,
    actionPending: null,
    createError: null,
    joinError: null,
    roomError: null,
    realtimeStatus: 'idle',
    onlineUserIds: [],
    realtimeError: null,
  };
}

/**
 * Returns the session token or fails as unauthorized.
 *
 * Every rooms request is authenticated; the check keeps a missing token from turning into a
 * confusing 401 from the server and maps it to the same localized session-expired error.
 */
function requireToken(): string {
  const token = getSessionToken();
  if (token === null) {
    throw new ApiError(401, 'ERR_UNAUTHORIZED', 'No session token available');
  }

  return token;
}

/** Loads the rooms of the current user; called whenever the home screen is entered. */
export const loadRooms = createAsyncThunk<RoomSummary[], void, { rejectValue: RoomError }>(
  'rooms/load',
  async (_arg, { rejectWithValue }) => {
    try {
      return await listRoomsRequest(requireToken());
    } catch (error) {
      return rejectWithValue(toRoomError(error));
    }
  },
);

/** Loads one room and selects it, which switches the app to the room screen. */
export const openRoom = createAsyncThunk<Room, string, { rejectValue: RoomError }>(
  'rooms/open',
  async (roomId, { rejectWithValue }) => {
    try {
      return await getRoomRequest(requireToken(), roomId);
    } catch (error) {
      return rejectWithValue(toRoomError(error));
    }
  },
);

/**
 * Creates a room and opens it.
 */
export const createRoom = createAsyncThunk<Room, Game, { rejectValue: RoomError }>(
  'rooms/create',
  async (game, { rejectWithValue }) => {
    try {
      return await createRoomRequest(requireToken(), game);
    } catch (error) {
      return rejectWithValue(toRoomError(error));
    }
  },
);

/** Joins a room by invite code and opens it. */
export const joinRoom = createAsyncThunk<Room, string, { rejectValue: RoomError }>(
  'rooms/join',
  async (inviteCode, { rejectWithValue }) => {
    try {
      return await joinRoomRequest(requireToken(), inviteCode);
    } catch (error) {
      return rejectWithValue(toRoomError(error));
    }
  },
);

/** Leaves a room and returns its id so the list entry can be removed. */
export const leaveRoom = createAsyncThunk<string, string, { rejectValue: RoomError }>(
  'rooms/leave',
  async (roomId, { rejectWithValue }) => {
    try {
      await leaveRoomRequest(requireToken(), roomId);
      return roomId;
    } catch (error) {
      return rejectWithValue(toRoomError(error));
    }
  },
);

/** Deletes a room as its owner and returns its id so the list entry can be removed. */
export const deleteRoom = createAsyncThunk<string, string, { rejectValue: RoomError }>(
  'rooms/delete',
  async (roomId, { rejectWithValue }) => {
    try {
      await deleteRoomRequest(requireToken(), roomId);
      return roomId;
    } catch (error) {
      return rejectWithValue(toRoomError(error));
    }
  },
);

/** Removes an invited member and reloads the room so the member list is authoritative. */
export const removeRoomMember = createAsyncThunk<Room, KickMemberInput, { rejectValue: RoomError }>(
  'rooms/removeMember',
  async (input, { rejectWithValue }) => {
    try {
      const token = requireToken();
      await removeRoomMemberRequest(token, input.roomId, input.userId);
      return await getRoomRequest(token, input.roomId);
    } catch (error) {
      return rejectWithValue(toRoomError(error));
    }
  },
);

export const roomsSlice = createSlice({
  name: 'rooms',
  initialState: createInitialState(),
  reducers: {
    /** Deselects the room, returning the app to the home screen. */
    closeRoom(state) {
      state.selectedRoom = null;
      state.actionPending = null;
      state.roomError = null;
      resetRealtime(state);
    },
    /** Mirrors the room socket lifecycle; opening the channel also dismisses an old error. */
    realtimeStatusChanged(state, action: PayloadAction<RoomsConnectionStatus>) {
      state.realtimeStatus = action.payload;
      if (action.payload === 'open') {
        state.realtimeError = null;
      }
    },
    /** Replaces the member list with the authoritative snapshot broadcast by the server. */
    roomMembersReceived(
      state,
      action: PayloadAction<{ readonly roomId: string; readonly members: RoomMember[] }>,
    ) {
      if (state.selectedRoom?.id !== action.payload.roomId) {
        return;
      }

      state.selectedRoom = { ...state.selectedRoom, members: action.payload.members };
      const summary = state.rooms.find((item) => item.id === action.payload.roomId);
      if (summary !== undefined) {
        summary.memberCount = action.payload.members.length;
      }
      const memberIds = new Set(action.payload.members.map((member) => member.user.id));
      state.onlineUserIds = state.onlineUserIds.filter((userId) => memberIds.has(userId));
    },
    /** Stores the server's current presence snapshot for the selected room. */
    roomPresenceReceived(
      state,
      action: PayloadAction<{ readonly roomId: string; readonly onlineUserIds: string[] }>,
    ) {
      if (state.selectedRoom?.id !== action.payload.roomId) {
        return;
      }
      state.onlineUserIds = action.payload.onlineUserIds;
    },
    /** Stores the last realtime error code; the UI localizes it and keeps the message out. */
    realtimeErrorReceived(state, action: PayloadAction<RoomsSocketError>) {
      state.realtimeError = action.payload.code;
    },
    /** Drops the selected room after the server revoked access or deleted the room. */
    roomAccessRevoked(state, action: PayloadAction<string>) {
      if (state.selectedRoom?.id === action.payload) {
        state.selectedRoom = null;
      }
      removeRoomSummary(state.rooms, action.payload);
      state.roomError = null;
      resetRealtime(state);
    },
    /** Clears the realtime snapshot when the room screen unmounts. */
    resetRoomRealtime(state) {
      resetRealtime(state);
    },
    /** Clears a previous room action error, e.g. when opening a confirmation dialog. */
    clearRoomError(state) {
      state.roomError = null;
    },
    /** Clears the create-room error when the create dialog opens or closes. */
    clearCreateError(state) {
      state.createError = null;
    },
    /** Clears the join-room error when the join dialog opens or closes. */
    clearJoinError(state) {
      state.joinError = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loadRooms.pending, (state) => {
        state.listPending = true;
        state.listError = null;
      })
      .addCase(loadRooms.fulfilled, (state, action) => {
        state.rooms = action.payload;
        state.listPending = false;
        state.listError = null;
      })
      .addCase(loadRooms.rejected, (state, action) => {
        state.listPending = false;
        state.listError = action.payload ?? UNKNOWN_ROOM_ERROR;
      })
      .addCase(openRoom.pending, (state) => {
        state.actionPending = 'open';
        state.roomError = null;
      })
      .addCase(openRoom.fulfilled, (state, action) => {
        state.actionPending = null;
        state.selectedRoom = action.payload;
        resetRealtime(state);
      })
      .addCase(openRoom.rejected, (state, action) => {
        state.actionPending = null;
        state.roomError = action.payload ?? UNKNOWN_ROOM_ERROR;
        if (isRoomNotFound(action.payload)) {
          removeRoomSummary(state.rooms, action.meta.arg);
        }
      })
      .addCase(createRoom.pending, (state) => {
        state.actionPending = 'create';
        state.createError = null;
      })
      .addCase(createRoom.fulfilled, (state, action) => {
        state.actionPending = null;
        state.selectedRoom = action.payload;
        upsertRoomSummary(state.rooms, action.payload);
        resetRealtime(state);
      })
      .addCase(createRoom.rejected, (state, action) => {
        state.actionPending = null;
        state.createError = action.payload ?? UNKNOWN_ROOM_ERROR;
      })
      .addCase(joinRoom.pending, (state) => {
        state.actionPending = 'join';
        state.joinError = null;
      })
      .addCase(joinRoom.fulfilled, (state, action) => {
        state.actionPending = null;
        state.selectedRoom = action.payload;
        upsertRoomSummary(state.rooms, action.payload);
        resetRealtime(state);
      })
      .addCase(joinRoom.rejected, (state, action) => {
        state.actionPending = null;
        state.joinError = action.payload ?? UNKNOWN_ROOM_ERROR;
      })
      .addCase(leaveRoom.pending, (state) => {
        state.actionPending = 'leave';
        state.roomError = null;
      })
      .addCase(leaveRoom.fulfilled, (state, action) => {
        state.actionPending = null;
        state.selectedRoom = null;
        state.roomError = null;
        removeRoomSummary(state.rooms, action.payload);
        resetRealtime(state);
      })
      .addCase(leaveRoom.rejected, (state, action) => {
        state.actionPending = null;
        state.roomError = action.payload ?? UNKNOWN_ROOM_ERROR;
        if (isRoomNotFound(action.payload)) {
          state.selectedRoom = null;
          removeRoomSummary(state.rooms, action.meta.arg);
        }
      })
      .addCase(deleteRoom.pending, (state) => {
        state.actionPending = 'delete';
        state.roomError = null;
      })
      .addCase(deleteRoom.fulfilled, (state, action) => {
        state.actionPending = null;
        state.selectedRoom = null;
        state.roomError = null;
        removeRoomSummary(state.rooms, action.payload);
        resetRealtime(state);
      })
      .addCase(deleteRoom.rejected, (state, action) => {
        state.actionPending = null;
        state.roomError = action.payload ?? UNKNOWN_ROOM_ERROR;
        if (isRoomNotFound(action.payload)) {
          state.selectedRoom = null;
          removeRoomSummary(state.rooms, action.meta.arg);
        }
      })
      .addCase(removeRoomMember.pending, (state) => {
        state.actionPending = 'kick';
        state.roomError = null;
      })
      .addCase(removeRoomMember.fulfilled, (state, action) => {
        state.actionPending = null;
        state.selectedRoom = action.payload;
        upsertRoomSummary(state.rooms, action.payload);
      })
      .addCase(removeRoomMember.rejected, (state, action) => {
        state.actionPending = null;
        state.roomError = action.payload ?? UNKNOWN_ROOM_ERROR;
        if (isRoomNotFound(action.payload)) {
          state.selectedRoom = null;
          removeRoomSummary(state.rooms, action.meta.arg.roomId);
        }
      })
      .addCase(logout.fulfilled, () => createInitialState())
      .addCase(logout.rejected, () => createInitialState());
  },
});

export const {
  clearCreateError,
  clearJoinError,
  clearRoomError,
  closeRoom,
  realtimeErrorReceived,
  realtimeStatusChanged,
  resetRoomRealtime,
  roomAccessRevoked,
  roomMembersReceived,
  roomPresenceReceived,
} = roomsSlice.actions;
export const roomsReducer = roomsSlice.reducer;

function resetRealtime(state: WritableDraft<RoomsState>): void {
  state.realtimeStatus = 'idle';
  state.onlineUserIds = [];
  state.realtimeError = null;
}

function upsertRoomSummary(rooms: RoomSummary[], room: Room): void {
  const summary: RoomSummary = {
    id: room.id,
    game: room.game,
    role: room.role,
    memberCount: room.members.length,
    createdAt: room.createdAt,
  };
  const index = rooms.findIndex((item) => item.id === room.id);
  if (index === -1) {
    rooms.unshift(summary);
    return;
  }

  rooms[index] = summary;
}

function removeRoomSummary(rooms: RoomSummary[], roomId: string): void {
  const index = rooms.findIndex((item) => item.id === roomId);
  if (index !== -1) {
    rooms.splice(index, 1);
  }
}

function isRoomNotFound(error: RoomError | undefined): boolean {
  return error?.code === 'ERR_ROOM_NOT_FOUND';
}

function toRoomError(error: unknown): RoomError {
  if (error instanceof ApiError) {
    return { status: error.status, code: error.code };
  }

  return UNKNOWN_ROOM_ERROR;
}
