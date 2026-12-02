import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { GAMES, type Game, type RoomSummary } from '../api/rooms-api';
import { type Locale, type MessageKey, translate } from '../i18n/i18n';
import { LanguageSwitcher } from '../i18n/LanguageSwitcher';
import { RoleBadge } from '../rooms/RoleBadge';
import { GAME_LABEL_KEYS } from '../rooms/room-labels';

/** Room action started from the home screen, if any. */
export type HomeRoomAction = 'create' | 'join';

export interface HomeScreenProps {
  readonly locale: Locale;
  readonly onChangeLocale: (locale: Locale) => void;
  readonly userName: string;
  readonly isLoggingOut: boolean;
  readonly onLogout: () => Promise<void>;
  readonly rooms: readonly RoomSummary[];
  readonly isRoomsLoading: boolean;
  readonly roomsErrorKey: MessageKey | null;
  readonly onRefreshRooms: () => void;
  readonly onOpenRoom: (roomId: string) => void;
  readonly roomAction: HomeRoomAction | null;
  /** Returns a message key on failure and `null` when the room screen opened. */
  readonly onCreateRoom: (game: Game) => Promise<MessageKey | null>;
  /** Returns a message key on failure and `null` when the room screen opened. */
  readonly onJoinRoom: (inviteCode: string) => Promise<MessageKey | null>;
}

/**
 * Signed-in home screen: greeting, my rooms, room creation with a game choice, and
 * joining a room by invite code. Room state itself lives in `App`; the screen only owns
 * the form values and the error keys of its two submit actions.
 */
export function HomeScreen({
  locale,
  onChangeLocale,
  userName,
  isLoggingOut,
  onLogout,
  rooms,
  isRoomsLoading,
  roomsErrorKey,
  onRefreshRooms,
  onOpenRoom,
  roomAction,
  onCreateRoom,
  onJoinRoom,
}: HomeScreenProps) {
  const [selectedGame, setSelectedGame] = useState<Game>('blackjack');
  const [inviteCode, setInviteCode] = useState('');
  const [createErrorKey, setCreateErrorKey] = useState<MessageKey | null>(null);
  const [joinErrorKey, setJoinErrorKey] = useState<MessageKey | null>(null);

  const isBusy = roomAction !== null;
  const isCreating = roomAction === 'create';
  const isJoining = roomAction === 'join';
  const showEmptyState = !isRoomsLoading && rooms.length === 0 && roomsErrorKey === null;

  async function submitCreate(): Promise<void> {
    if (isBusy) {
      return;
    }
    setCreateErrorKey(null);
    const failureKey = await onCreateRoom(selectedGame);
    if (failureKey !== null) {
      setCreateErrorKey(failureKey);
    }
  }

  async function submitJoin(): Promise<void> {
    if (isBusy) {
      return;
    }
    const trimmedCode = inviteCode.trim();
    if (!trimmedCode) {
      setJoinErrorKey('error.inviteCodeRequired');
      return;
    }
    setJoinErrorKey(null);
    const failureKey = await onJoinRoom(trimmedCode);
    if (failureKey !== null) {
      setJoinErrorKey(failureKey);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={styles.header}>
          <Text style={styles.brand}>{translate(locale, 'app.name')}</Text>
          <LanguageSwitcher locale={locale} onChange={onChangeLocale} />
        </View>

        <Text style={styles.greeting}>
          {translate(locale, 'home.greeting', { name: userName })}
        </Text>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, styles.sectionTitleInHeader]}>
              {translate(locale, 'home.roomsTitle')}
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={isRoomsLoading}
              onPress={onRefreshRooms}
              hitSlop={8}
              style={({ pressed }) => (pressed ? styles.refreshPressed : null)}
            >
              {isRoomsLoading ? (
                <ActivityIndicator size="small" color="#2563eb" />
              ) : (
                <Text style={styles.refreshLabel}>{translate(locale, 'home.roomsRetry')}</Text>
              )}
            </Pressable>
          </View>

          {roomsErrorKey !== null ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {translate(locale, roomsErrorKey)}
            </Text>
          ) : null}

          {showEmptyState ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>{translate(locale, 'home.roomsEmpty')}</Text>
            </View>
          ) : null}

          {rooms.map((room) => (
            <Pressable
              key={room.id}
              accessibilityRole="button"
              onPress={() => onOpenRoom(room.id)}
              style={({ pressed }) => [styles.roomCard, pressed ? styles.roomCardPressed : null]}
            >
              <View style={styles.roomInfo}>
                <Text style={styles.roomGame}>{translate(locale, GAME_LABEL_KEYS[room.game])}</Text>
                <Text style={styles.roomMembers}>
                  {translate(locale, 'home.roomsMemberCount', { count: room.memberCount })}
                </Text>
              </View>
              <RoleBadge locale={locale} role={room.role} />
            </Pressable>
          ))}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{translate(locale, 'home.createTitle')}</Text>
          <Text style={styles.label}>{translate(locale, 'home.createGameLabel')}</Text>
          <View style={styles.gameRow}>
            {GAMES.map((game) => {
              const isSelected = game === selectedGame;
              return (
                <Pressable
                  key={game}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  disabled={isBusy}
                  onPress={() => setSelectedGame(game)}
                  style={[styles.gameOption, isSelected ? styles.gameOptionActive : null]}
                >
                  <Text
                    style={[
                      styles.gameOptionLabel,
                      isSelected ? styles.gameOptionLabelActive : null,
                    ]}
                  >
                    {translate(locale, GAME_LABEL_KEYS[game])}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {createErrorKey !== null ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {translate(locale, createErrorKey)}
            </Text>
          ) : null}

          <Pressable
            accessibilityRole="button"
            disabled={isBusy}
            onPress={() => {
              void submitCreate();
            }}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && !isBusy ? styles.primaryButtonPressed : null,
              isBusy ? styles.buttonDisabled : null,
            ]}
          >
            {isCreating ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryButtonLabel}>
                {translate(locale, 'home.createAction')}
              </Text>
            )}
          </Pressable>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{translate(locale, 'home.joinTitle')}</Text>
          <Text style={styles.label}>{translate(locale, 'home.joinCodeLabel')}</Text>
          <TextInput
            style={styles.input}
            value={inviteCode}
            onChangeText={(value) => {
              setInviteCode(value);
              setJoinErrorKey(null);
            }}
            placeholder={translate(locale, 'home.joinCodePlaceholder')}
            placeholderTextColor="#9a9aa2"
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!isBusy}
            maxLength={64}
            returnKeyType="done"
            onSubmitEditing={() => {
              void submitJoin();
            }}
          />

          {joinErrorKey !== null ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {translate(locale, joinErrorKey)}
            </Text>
          ) : null}

          <Pressable
            accessibilityRole="button"
            disabled={isBusy}
            onPress={() => {
              void submitJoin();
            }}
            style={({ pressed }) => [
              styles.secondaryButton,
              pressed && !isBusy ? styles.secondaryButtonPressed : null,
              isBusy ? styles.buttonDisabled : null,
            ]}
          >
            {isJoining ? (
              <ActivityIndicator color="#2563eb" />
            ) : (
              <Text style={styles.secondaryButtonLabel}>
                {translate(locale, 'home.joinAction')}
              </Text>
            )}
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={isLoggingOut}
          onPress={() => {
            void onLogout();
          }}
          style={({ pressed }) => [
            styles.logoutButton,
            pressed && !isLoggingOut ? styles.logoutButtonPressed : null,
            isLoggingOut ? styles.buttonDisabled : null,
          ]}
        >
          {isLoggingOut ? (
            <ActivityIndicator color="#b3261e" />
          ) : (
            <Text style={styles.logoutLabel}>{translate(locale, 'home.logout')}</Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 56,
    paddingBottom: 32,
    backgroundColor: '#fff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  brand: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111',
  },
  greeting: {
    fontSize: 28,
    fontWeight: '700',
    color: '#111',
    marginBottom: 24,
  },
  section: {
    marginBottom: 28,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111',
    marginBottom: 12,
  },
  sectionTitleInHeader: {
    marginBottom: 0,
  },
  refreshPressed: {
    opacity: 0.6,
  },
  refreshLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2563eb',
  },
  error: {
    marginBottom: 12,
    fontSize: 14,
    lineHeight: 20,
    color: '#b3261e',
  },
  emptyCard: {
    borderWidth: 1,
    borderColor: '#d0d0d7',
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 24,
    paddingHorizontal: 16,
    alignItems: 'center',
    backgroundColor: '#fafafa',
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#666',
    textAlign: 'center',
  },
  roomCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderWidth: 1,
    borderColor: '#e0e0e5',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    backgroundColor: '#fafafa',
    marginBottom: 8,
  },
  roomCardPressed: {
    backgroundColor: '#eef4ff',
  },
  roomInfo: {
    flex: 1,
  },
  roomGame: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111',
    marginBottom: 2,
  },
  roomMembers: {
    fontSize: 13,
    color: '#666',
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 6,
  },
  gameRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  gameOption: {
    flex: 1,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d0d0d7',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gameOptionActive: {
    borderColor: '#2563eb',
    backgroundColor: '#eef4ff',
  },
  gameOptionLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#444',
    textAlign: 'center',
  },
  gameOptionLabelActive: {
    color: '#1d4ed8',
  },
  input: {
    borderWidth: 1,
    borderColor: '#d0d0d7',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: '#111',
    backgroundColor: '#fafafa',
    marginBottom: 12,
  },
  primaryButton: {
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2563eb',
    minHeight: 50,
  },
  primaryButtonPressed: {
    backgroundColor: '#1d4ed8',
  },
  primaryButtonLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  secondaryButton: {
    paddingVertical: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
    backgroundColor: '#fff',
  },
  secondaryButtonPressed: {
    backgroundColor: '#eef4ff',
  },
  secondaryButtonLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2563eb',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  logoutButton: {
    marginTop: 4,
    paddingVertical: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#b3261e',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
    backgroundColor: '#fff',
  },
  logoutButtonPressed: {
    backgroundColor: '#fdecea',
  },
  logoutLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#b3261e',
  },
});
