import { StyleSheet, Text, View } from 'react-native';
import type { RoomRole } from '../api/rooms-api';
import { type Locale, translate } from '../i18n/i18n';
import { ROLE_LABEL_KEYS } from './room-labels';

export interface RoleBadgeProps {
  readonly locale: Locale;
  readonly role: RoomRole;
}

/** Compact owner/invited label shared by the home list and the room screen. */
export function RoleBadge({ locale, role }: RoleBadgeProps) {
  const isOwner = role === 'owner';
  return (
    <View style={[styles.badge, isOwner ? styles.ownerBadge : styles.invitedBadge]}>
      <Text style={[styles.label, isOwner ? styles.ownerLabel : styles.invitedLabel]}>
        {translate(locale, ROLE_LABEL_KEYS[role])}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  ownerBadge: {
    backgroundColor: '#eef4ff',
  },
  invitedBadge: {
    backgroundColor: '#f1f1f4',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
  ownerLabel: {
    color: '#1d4ed8',
  },
  invitedLabel: {
    color: '#555',
  },
});
