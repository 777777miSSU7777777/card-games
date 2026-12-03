import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Room, RoomMember } from '../api/rooms-api';
import { type Locale, type MessageKey, translate } from '../i18n/i18n';
import { PresenceDot } from './PresenceDot';
import { RoleBadge } from './RoleBadge';
import { GAME_LABEL_KEYS } from './room-labels';

/** Owner/invited action currently running, if any. */
export type RoomPendingAction =
  | { readonly kind: 'leave' }
  | { readonly kind: 'delete' }
  | { readonly kind: 'kick'; readonly userId: string };

export interface RoomScreenProps {
  readonly locale: Locale;
  readonly room: Room;
  readonly pendingAction: RoomPendingAction | null;
  /** Users with an open room socket; meaningful only while `presenceKnown` is true. */
  readonly onlineUserIds: readonly string[];
  /** True only while the room channel is authenticated; otherwise no status is guessed. */
  readonly presenceKnown: boolean;
  /** Localized realtime channel error, e.g. an expired session. */
  readonly channelErrorKey: MessageKey | null;
  readonly onBack: () => void;
  /** Opens the blackjack table; rendered only for blackjack rooms. */
  readonly onOpenTable: () => void;
  /** Returns a message key on failure and `null` when the app left the room. */
  readonly onLeave: () => Promise<MessageKey | null>;
  /** Returns a message key on failure and `null` when the app left the room. */
  readonly onDelete: () => Promise<MessageKey | null>;
  /** Returns a message key on failure and `null` when the room was reloaded. */
  readonly onKick: (userId: string) => Promise<MessageKey | null>;
}

/**
 * Room screen: game, role, owner-only invite code, members with their roles and presence.
 *
 * The member list is owned by `App` and replaced by the room channel's `members` frames;
 * this screen only renders it. Presence dots appear only when the channel is authenticated,
 * so an unknown presence never turns into a false "offline" label.
 *
 * Destructive actions are confirmed with the built-in `Alert.alert` because the app has
 * no confirmation or clipboard dependency; the invite code is `selectable` and copied by
 * the user manually, the same way as the account recovery code.
 */
export function RoomScreen({
  locale,
  room,
  pendingAction,
  onlineUserIds,
  presenceKnown,
  channelErrorKey,
  onBack,
  onOpenTable,
  onLeave,
  onDelete,
  onKick,
}: RoomScreenProps) {
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const isOwner = room.role === 'owner';
  const isBusy = pendingAction !== null;
  const onlineUsers = new Set(onlineUserIds);
  const visibleErrorKey = errorKey ?? channelErrorKey;

  async function runAction(action: () => Promise<MessageKey | null>): Promise<void> {
    if (isBusy) {
      return;
    }
    setErrorKey(null);
    const failureKey = await action();
    if (failureKey !== null) {
      setErrorKey(failureKey);
    }
  }

  function confirmLeave(): void {
    Alert.alert(
      translate(locale, 'room.leaveConfirmTitle'),
      translate(locale, 'room.leaveConfirmMessage'),
      [
        { text: translate(locale, 'common.cancel'), style: 'cancel' },
        {
          text: translate(locale, 'room.leave'),
          style: 'destructive',
          onPress: () => {
            void runAction(onLeave);
          },
        },
      ],
    );
  }

  function confirmDelete(): void {
    Alert.alert(
      translate(locale, 'room.deleteConfirmTitle'),
      translate(locale, 'room.deleteConfirmMessage'),
      [
        { text: translate(locale, 'common.cancel'), style: 'cancel' },
        {
          text: translate(locale, 'room.delete'),
          style: 'destructive',
          onPress: () => {
            void runAction(onDelete);
          },
        },
      ],
    );
  }

  function confirmKick(member: RoomMember): void {
    Alert.alert(
      translate(locale, 'room.kickConfirmTitle'),
      translate(locale, 'room.kickConfirmMessage', { name: member.user.name }),
      [
        { text: translate(locale, 'common.cancel'), style: 'cancel' },
        {
          text: translate(locale, 'room.kick'),
          style: 'destructive',
          onPress: () => {
            void runAction(() => onKick(member.user.id));
          },
        },
      ],
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          hitSlop={8}
          style={({ pressed }) => (pressed ? styles.backPressed : null)}
        >
          <Text style={styles.backLabel}>{translate(locale, 'room.back')}</Text>
        </Pressable>
        <RoleBadge locale={locale} role={room.role} />
      </View>

      <Text style={styles.title}>{translate(locale, GAME_LABEL_KEYS[room.game])}</Text>

      {room.game === 'blackjack' ? (
        <Pressable
          accessibilityRole="button"
          disabled={isBusy}
          onPress={onOpenTable}
          style={({ pressed }) => [
            styles.openTableButton,
            pressed && !isBusy ? styles.openTableButtonPressed : null,
            isBusy ? styles.buttonDisabled : null,
          ]}
        >
          <Text style={styles.openTableLabel}>{translate(locale, 'room.openTable')}</Text>
        </Pressable>
      ) : null}

      {isOwner && room.inviteCode !== null ? (
        <View style={styles.codeCard}>
          <Text style={styles.codeLabel}>{translate(locale, 'room.inviteCodeLabel')}</Text>
          <Text selectable style={styles.code}>
            {room.inviteCode}
          </Text>
          <Text style={styles.codeHint}>{translate(locale, 'room.inviteCodeHint')}</Text>
        </View>
      ) : null}

      <Text style={styles.sectionTitle}>{translate(locale, 'room.membersTitle')}</Text>
      <View style={styles.membersCard}>
        {room.members.map((member, index) => {
          const canKick = isOwner && member.role === 'invited';
          const isKickPending =
            pendingAction?.kind === 'kick' && pendingAction.userId === member.user.id;
          const isOnline = onlineUsers.has(member.user.id);

          return (
            <View
              key={member.user.id}
              style={[styles.memberRow, index > 0 ? styles.memberRowDivider : null]}
            >
              <View style={styles.memberInfo}>
                {presenceKnown ? (
                  <PresenceDot
                    online={isOnline}
                    label={translate(
                      locale,
                      isOnline ? 'room.members.online' : 'room.members.offline',
                    )}
                  />
                ) : null}
                <Text style={styles.memberName} numberOfLines={1}>
                  {member.user.name}
                </Text>
                <RoleBadge locale={locale} role={member.role} />
              </View>
              {canKick ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={isBusy}
                  onPress={() => confirmKick(member)}
                  style={({ pressed }) => [
                    styles.kickButton,
                    pressed && !isBusy ? styles.kickButtonPressed : null,
                    isBusy ? styles.buttonDisabled : null,
                  ]}
                >
                  {isKickPending ? (
                    <ActivityIndicator size="small" color="#b3261e" />
                  ) : (
                    <Text style={styles.kickLabel}>{translate(locale, 'room.kick')}</Text>
                  )}
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </View>

      {visibleErrorKey !== null ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {translate(locale, visibleErrorKey)}
        </Text>
      ) : null}

      {isOwner ? (
        <Pressable
          accessibilityRole="button"
          disabled={isBusy}
          onPress={confirmDelete}
          style={({ pressed }) => [
            styles.dangerButton,
            pressed && !isBusy ? styles.dangerButtonPressed : null,
            isBusy ? styles.buttonDisabled : null,
          ]}
        >
          {pendingAction?.kind === 'delete' ? (
            <ActivityIndicator color="#b3261e" />
          ) : (
            <Text style={styles.dangerLabel}>{translate(locale, 'room.delete')}</Text>
          )}
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          disabled={isBusy}
          onPress={confirmLeave}
          style={({ pressed }) => [
            styles.dangerButton,
            pressed && !isBusy ? styles.dangerButtonPressed : null,
            isBusy ? styles.buttonDisabled : null,
          ]}
        >
          {pendingAction?.kind === 'leave' ? (
            <ActivityIndicator color="#b3261e" />
          ) : (
            <Text style={styles.dangerLabel}>{translate(locale, 'room.leave')}</Text>
          )}
        </Pressable>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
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
    marginBottom: 16,
  },
  backPressed: {
    opacity: 0.6,
  },
  backLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#2563eb',
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#111',
    marginBottom: 24,
  },
  openTableButton: {
    minHeight: 48,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  openTableButtonPressed: {
    backgroundColor: '#1d4ed8',
  },
  openTableLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  codeCard: {
    borderWidth: 1,
    borderColor: '#2563eb',
    borderRadius: 12,
    paddingVertical: 16,
    paddingHorizontal: 16,
    backgroundColor: '#eef4ff',
    marginBottom: 24,
  },
  codeLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1d4ed8',
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  code: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: 2,
    color: '#111',
  },
  codeHint: {
    marginTop: 8,
    fontSize: 13,
    lineHeight: 19,
    color: '#555',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111',
    marginBottom: 12,
  },
  membersCard: {
    borderWidth: 1,
    borderColor: '#e0e0e5',
    borderRadius: 12,
    backgroundColor: '#fafafa',
    marginBottom: 24,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  memberRowDivider: {
    borderTopWidth: 1,
    borderTopColor: '#e0e0e5',
  },
  memberInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  memberName: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '600',
    color: '#111',
  },
  kickButton: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#b3261e',
    minWidth: 96,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  kickButtonPressed: {
    backgroundColor: '#fdecea',
  },
  kickLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#b3261e',
  },
  error: {
    marginBottom: 16,
    fontSize: 14,
    lineHeight: 20,
    color: '#b3261e',
  },
  dangerButton: {
    marginTop: 'auto',
    paddingVertical: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#b3261e',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
    backgroundColor: '#fff',
  },
  dangerButtonPressed: {
    backgroundColor: '#fdecea',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  dangerLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#b3261e',
  },
});
