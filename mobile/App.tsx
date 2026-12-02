import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  type AuthSession,
  login as loginRequest,
  logout as logoutRequest,
  register as registerRequest,
} from './src/api/auth-api';
import { ApiError } from './src/api/client';
import {
  createRoom as createRoomRequest,
  deleteRoom as deleteRoomRequest,
  type Game,
  getRoom as getRoomRequest,
  joinRoom as joinRoomRequest,
  kickMember as kickMemberRequest,
  leaveRoom as leaveRoomRequest,
  listRooms as listRoomsRequest,
  type Room,
  type RoomSummary,
} from './src/api/rooms-api';
import { EntryScreen } from './src/auth/EntryScreen';
import { messageKeyForError } from './src/auth/error-message';
import { type HomeRoomAction, HomeScreen } from './src/auth/HomeScreen';
import { RecoveryCodeScreen } from './src/auth/RecoveryCodeScreen';
import { DEFAULT_LOCALE, type Locale, type MessageKey } from './src/i18n/i18n';
import { type RoomPendingAction, RoomScreen } from './src/rooms/RoomScreen';

type Screen =
  | { readonly kind: 'entry' }
  | { readonly kind: 'recovery'; readonly recoveryCode: string }
  | { readonly kind: 'home' }
  | { readonly kind: 'room' };

type PendingAction = 'register' | 'login' | 'logout' | null;

/**
 * Root of the mobile app: owns the screen, the UI locale, the session, and the room state.
 *
 * The session (user + token) is deliberately kept in React state only and never written to
 * storage: adding AsyncStorage/SecureStore is out of scope, so an app restart returns to the
 * entry screen and requires the recovery code again. The same applies to the RU/EN choice,
 * which resets to `DEFAULT_LOCALE` on every launch.
 */
export default function App() {
  const [locale, setLocale] = useState<Locale>(DEFAULT_LOCALE);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [screen, setScreen] = useState<Screen>({ kind: 'entry' });
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);

  const [rooms, setRooms] = useState<readonly RoomSummary[]>([]);
  const [isRoomsLoading, setIsRoomsLoading] = useState(false);
  const [roomsErrorKey, setRoomsErrorKey] = useState<MessageKey | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [roomPending, setRoomPending] = useState<RoomPendingAction | null>(null);
  const [homeAction, setHomeAction] = useState<HomeRoomAction | null>(null);

  const isEntryBusy = pendingAction === 'register' || pendingAction === 'login';
  const isLoggingOut = pendingAction === 'logout';

  /** Reloads the "my rooms" list; also used when the home screen becomes visible again. */
  const loadRooms = useCallback(async (): Promise<void> => {
    if (session === null) {
      return;
    }
    setIsRoomsLoading(true);
    setRoomsErrorKey(null);
    try {
      const result = await listRoomsRequest(session.sessionToken);
      setRooms(result.rooms);
    } catch (error) {
      setRoomsErrorKey(messageKeyForError(error));
    } finally {
      setIsRoomsLoading(false);
    }
  }, [session]);

  useEffect(() => {
    if (screen.kind === 'home') {
      void loadRooms();
    }
  }, [screen.kind, loadRooms]);

  function resetRoomState(): void {
    setRooms([]);
    setIsRoomsLoading(false);
    setRoomsErrorKey(null);
    setRoom(null);
    setRoomPending(null);
    setHomeAction(null);
  }

  async function handleRegister(name: string): Promise<MessageKey | null> {
    setPendingAction('register');
    try {
      const result = await registerRequest(name);
      setSession({ user: result.user, sessionToken: result.sessionToken });
      setScreen({ kind: 'recovery', recoveryCode: result.recoveryCode });
      return null;
    } catch (error) {
      return messageKeyForError(error);
    } finally {
      setPendingAction(null);
    }
  }

  async function handleLogin(recoveryCode: string): Promise<MessageKey | null> {
    setPendingAction('login');
    try {
      const result = await loginRequest(recoveryCode);
      setSession({ user: result.user, sessionToken: result.sessionToken });
      setScreen({ kind: 'home' });
      return null;
    } catch (error) {
      return messageKeyForError(error);
    } finally {
      setPendingAction(null);
    }
  }

  /** Replaces the recovery screen, dropping the only in-memory reference to the code. */
  function handleConfirmRecovery(): void {
    setScreen({ kind: 'home' });
  }

  async function handleLogout(): Promise<void> {
    const token = session?.sessionToken;
    if (token) {
      setPendingAction('logout');
      try {
        await logoutRequest(token);
      } catch {
        // Best-effort server logout: local sign-out must not depend on the network.
      }
    }

    setSession(null);
    setScreen({ kind: 'entry' });
    setPendingAction(null);
    resetRoomState();
  }

  /** Loads a room from the list; a 404 drops the stale entry and shows a localized error. */
  async function handleOpenRoom(roomId: string): Promise<void> {
    if (session === null) {
      return;
    }
    setIsRoomsLoading(true);
    setRoomsErrorKey(null);
    try {
      const result = await getRoomRequest(session.sessionToken, roomId);
      setRoom(result.room);
      setScreen({ kind: 'room' });
    } catch (error) {
      setRoomsErrorKey(messageKeyForError(error));
      if (error instanceof ApiError && error.status === 404) {
        setRooms((current) => current.filter((item) => item.id !== roomId));
      }
    } finally {
      setIsRoomsLoading(false);
    }
  }

  async function handleCreateRoom(game: Game): Promise<MessageKey | null> {
    if (session === null) {
      return 'error.unexpected';
    }
    setHomeAction('create');
    try {
      const result = await createRoomRequest(session.sessionToken, game);
      setRoom(result.room);
      setScreen({ kind: 'room' });
      return null;
    } catch (error) {
      return messageKeyForError(error);
    } finally {
      setHomeAction(null);
    }
  }

  async function handleJoinRoom(inviteCode: string): Promise<MessageKey | null> {
    if (session === null) {
      return 'error.unexpected';
    }
    setHomeAction('join');
    try {
      const result = await joinRoomRequest(session.sessionToken, inviteCode);
      setRoom(result.room);
      setScreen({ kind: 'room' });
      return null;
    } catch (error) {
      return messageKeyForError(error);
    } finally {
      setHomeAction(null);
    }
  }

  function handleBackHome(): void {
    setRoom(null);
    setScreen({ kind: 'home' });
  }

  async function handleLeaveRoom(): Promise<MessageKey | null> {
    if (session === null || room === null) {
      return 'error.unexpected';
    }
    const roomId = room.id;
    setRoomPending({ kind: 'leave' });
    try {
      await leaveRoomRequest(session.sessionToken, roomId);
      setRooms((current) => current.filter((item) => item.id !== roomId));
      setRoom(null);
      setScreen({ kind: 'home' });
      return null;
    } catch (error) {
      return messageKeyForError(error);
    } finally {
      setRoomPending(null);
    }
  }

  async function handleDeleteRoom(): Promise<MessageKey | null> {
    if (session === null || room === null) {
      return 'error.unexpected';
    }
    const roomId = room.id;
    setRoomPending({ kind: 'delete' });
    try {
      await deleteRoomRequest(session.sessionToken, roomId);
      setRooms((current) => current.filter((item) => item.id !== roomId));
      setRoom(null);
      setScreen({ kind: 'home' });
      return null;
    } catch (error) {
      return messageKeyForError(error);
    } finally {
      setRoomPending(null);
    }
  }

  async function handleKickMember(userId: string): Promise<MessageKey | null> {
    if (session === null || room === null) {
      return 'error.unexpected';
    }
    const roomId = room.id;
    setRoomPending({ kind: 'kick', userId });
    try {
      await kickMemberRequest(session.sessionToken, roomId, userId);
      const result = await getRoomRequest(session.sessionToken, roomId);
      setRoom(result.room);
      return null;
    } catch (error) {
      return messageKeyForError(error);
    } finally {
      setRoomPending(null);
    }
  }

  return (
    <View style={styles.root}>
      {screen.kind === 'entry' ? (
        <EntryScreen
          locale={locale}
          onChangeLocale={setLocale}
          isBusy={isEntryBusy}
          onRegister={handleRegister}
          onLogin={handleLogin}
        />
      ) : null}

      {screen.kind === 'recovery' ? (
        <RecoveryCodeScreen
          locale={locale}
          recoveryCode={screen.recoveryCode}
          onConfirm={handleConfirmRecovery}
        />
      ) : null}

      {screen.kind === 'home' && session ? (
        <HomeScreen
          locale={locale}
          onChangeLocale={setLocale}
          userName={session.user.name}
          isLoggingOut={isLoggingOut}
          onLogout={handleLogout}
          rooms={rooms}
          isRoomsLoading={isRoomsLoading}
          roomsErrorKey={roomsErrorKey}
          onRefreshRooms={() => {
            void loadRooms();
          }}
          onOpenRoom={handleOpenRoom}
          roomAction={homeAction}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
        />
      ) : null}

      {screen.kind === 'room' && session && room ? (
        <RoomScreen
          locale={locale}
          room={room}
          pendingAction={roomPending}
          onBack={handleBackHome}
          onLeave={handleLeaveRoom}
          onDelete={handleDeleteRoom}
          onKick={handleKickMember}
        />
      ) : null}

      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#fff',
  },
});
