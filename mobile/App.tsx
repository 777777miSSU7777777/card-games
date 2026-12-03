import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import type { RoomSocketErrorCode } from './src/api/rooms-socket-api';
import { EntryScreen } from './src/auth/EntryScreen';
import { messageKeyForError } from './src/auth/error-message';
import { type HomeRoomAction, HomeScreen } from './src/auth/HomeScreen';
import { RecoveryCodeScreen } from './src/auth/RecoveryCodeScreen';
import { BlackjackScreen } from './src/blackjack/BlackjackScreen';
import { DEFAULT_LOCALE, type Locale, type MessageKey } from './src/i18n/i18n';
import { type RoomPendingAction, RoomScreen } from './src/rooms/RoomScreen';
import { RoomsSocket } from './src/rooms/rooms-socket';

type Screen =
  | { readonly kind: 'entry' }
  | { readonly kind: 'recovery'; readonly recoveryCode: string }
  | { readonly kind: 'home' }
  | { readonly kind: 'room' }
  | { readonly kind: 'blackjack' };

type PendingAction = 'register' | 'login' | 'logout' | null;

/** Maps a realtime channel code to a localized message without exposing the server text. */
function messageKeyForRoomSocketError(code: RoomSocketErrorCode): MessageKey {
  switch (code) {
    case 'ERR_ROOM_NOT_FOUND':
      return 'error.roomNotFound';
    case 'ERR_UNAUTHORIZED':
      return 'error.unauthorized';
    case 'ERR_ROOM_INVALID_ACTION':
      return 'error.realtime';
  }
}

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

  /** Live membership and presence of the open room, shared with the blackjack table. */
  const [onlineUserIds, setOnlineUserIds] = useState<readonly string[]>([]);
  const [presenceKnown, setPresenceKnown] = useState(false);
  const [roomChannelErrorKey, setRoomChannelErrorKey] = useState<MessageKey | null>(null);

  const exitIntentRef = useRef(false);
  const revokedRoomRef = useRef<string | null>(null);
  const homeNoticeRef = useRef<MessageKey | null>(null);

  const isEntryBusy = pendingAction === 'register' || pendingAction === 'login';
  const isLoggingOut = pendingAction === 'logout';
  const activeRoomId =
    screen.kind === 'room' || screen.kind === 'blackjack' ? (room?.id ?? null) : null;
  const sessionToken = session?.sessionToken ?? null;

  const resetRoomChannel = useCallback((): void => {
    setOnlineUserIds([]);
    setPresenceKnown(false);
    setRoomChannelErrorKey(null);
  }, []);

  const handleRoomAccessRevoked = useCallback(
    (roomId: string, showError: boolean, noticeKey: MessageKey = 'error.roomNotFound'): void => {
      if (revokedRoomRef.current === roomId) {
        return;
      }
      revokedRoomRef.current = roomId;
      setRooms((current) => current.filter((item) => item.id !== roomId));
      setRoom((current) => (current !== null && current.id === roomId ? null : current));
      setRoomPending(null);
      setScreen({ kind: 'home' });
      resetRoomChannel();
      if (showError) {
        homeNoticeRef.current = noticeKey;
      }
    },
    [resetRoomChannel],
  );

  /** A terminal blackjack socket failure closes the table, the room and refreshes the list. */
  const handleBlackjackAccessRevoked = useCallback(
    (messageKey: MessageKey): void => {
      if (activeRoomId === null) {
        if (session === null) {
          setScreen({ kind: 'entry' });
        } else {
          homeNoticeRef.current = messageKey;
          setScreen({ kind: 'home' });
        }
        return;
      }
      handleRoomAccessRevoked(activeRoomId, true, messageKey);
    },
    [activeRoomId, session, handleRoomAccessRevoked],
  );

  /** Reloads the "my rooms" list; also used when the home screen becomes visible again. */
  const loadRooms = useCallback(
    async (noticeKey: MessageKey | null = null): Promise<void> => {
      if (session === null) {
        return;
      }
      setIsRoomsLoading(true);
      setRoomsErrorKey(null);
      try {
        const result = await listRoomsRequest(session.sessionToken);
        setRooms(result.rooms);
        setRoomsErrorKey(noticeKey);
      } catch (error) {
        setRoomsErrorKey(noticeKey ?? messageKeyForError(error));
      } finally {
        setIsRoomsLoading(false);
      }
    },
    [session],
  );

  /**
   * Keeps one room channel alive while the room screen is open. The token is passed to the
   * socket only for its `auth` frame; it never enters navigation state or the URL.
   */
  useEffect(() => {
    if (activeRoomId === null || sessionToken === null) {
      return;
    }

    const roomId = activeRoomId;
    let cancelled = false;
    revokedRoomRef.current = null;
    exitIntentRef.current = false;
    resetRoomChannel();

    const socket = new RoomsSocket(roomId, sessionToken, {
      onStatus: (status) => {
        if (cancelled) {
          return;
        }
        setPresenceKnown(status === 'open');
        if (status === 'open') {
          setRoomChannelErrorKey(null);
        }
      },
      onMembers: (eventRoomId, members) => {
        if (cancelled || eventRoomId !== roomId) {
          return;
        }
        setRoom((current) =>
          current !== null && current.id === roomId
            ? { ...current, members: [...members] }
            : current,
        );
        setRooms((current) =>
          current.map((item) =>
            item.id === roomId ? { ...item, memberCount: members.length } : item,
          ),
        );
      },
      onPresence: (eventRoomId, ids) => {
        if (cancelled || eventRoomId !== roomId) {
          return;
        }
        setOnlineUserIds([...ids]);
      },
      onError: (socketError) => {
        if (cancelled) {
          return;
        }
        if (socketError.code === 'ERR_ROOM_NOT_FOUND') {
          handleRoomAccessRevoked(roomId, !exitIntentRef.current);
          return;
        }
        setRoomChannelErrorKey(messageKeyForRoomSocketError(socketError.code));
      },
    });

    socket.connect();

    return () => {
      cancelled = true;
      socket.disconnect();
    };
  }, [activeRoomId, sessionToken, resetRoomChannel, handleRoomAccessRevoked]);

  useEffect(() => {
    if (screen.kind === 'home') {
      const noticeKey = homeNoticeRef.current;
      homeNoticeRef.current = null;
      void loadRooms(noticeKey);
    }
  }, [screen.kind, loadRooms]);

  useEffect(() => {
    if (screen.kind === 'blackjack' && activeRoomId === null) {
      setScreen(session === null ? { kind: 'entry' } : { kind: 'home' });
    }
  }, [screen.kind, activeRoomId, session]);

  function resetRoomState(): void {
    exitIntentRef.current = false;
    revokedRoomRef.current = null;
    homeNoticeRef.current = null;
    resetRoomChannel();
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
    resetRoomChannel();
    setRoom(null);
    setScreen({ kind: 'home' });
  }

  /** Opens the blackjack table of the current room; the room channel stays alive. */
  function handleOpenBlackjack(): void {
    if (room !== null && room.game === 'blackjack') {
      setScreen({ kind: 'blackjack' });
    }
  }

  function handleBackToRoom(): void {
    setScreen({ kind: 'room' });
  }

  async function handleLeaveRoom(): Promise<MessageKey | null> {
    if (session === null || room === null) {
      return 'error.unexpected';
    }
    const roomId = room.id;
    exitIntentRef.current = true;
    setRoomPending({ kind: 'leave' });
    try {
      await leaveRoomRequest(session.sessionToken, roomId);
      setRooms((current) => current.filter((item) => item.id !== roomId));
      setRoom(null);
      setScreen({ kind: 'home' });
      resetRoomChannel();
      return null;
    } catch (error) {
      exitIntentRef.current = false;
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
    exitIntentRef.current = true;
    setRoomPending({ kind: 'delete' });
    try {
      await deleteRoomRequest(session.sessionToken, roomId);
      setRooms((current) => current.filter((item) => item.id !== roomId));
      setRoom(null);
      setScreen({ kind: 'home' });
      resetRoomChannel();
      return null;
    } catch (error) {
      exitIntentRef.current = false;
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
          onlineUserIds={onlineUserIds}
          presenceKnown={presenceKnown}
          channelErrorKey={roomChannelErrorKey}
          onBack={handleBackHome}
          onOpenTable={handleOpenBlackjack}
          onLeave={handleLeaveRoom}
          onDelete={handleDeleteRoom}
          onKick={handleKickMember}
        />
      ) : null}

      {screen.kind === 'blackjack' && session && room ? (
        <BlackjackScreen
          locale={locale}
          room={room}
          sessionToken={session.sessionToken}
          currentUserId={session.user.id}
          onlineUserIds={onlineUserIds}
          presenceKnown={presenceKnown}
          onBack={handleBackToRoom}
          onAccessRevoked={handleBlackjackAccessRevoked}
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
