import { StyleSheet, View } from 'react-native';

export interface PresenceDotProps {
  readonly online: boolean;
  /** Localized "online"/"offline" label used as the accessible name. */
  readonly label: string;
}

/**
 * Small online/offline dot shown only while the room channel is authenticated.
 *
 * The dot is the only visual signal, so the localized label is exposed to screen readers
 * instead of adding a second text column to every member row.
 */
export function PresenceDot({ online, label }: PresenceDotProps) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[styles.dot, online ? styles.online : styles.offline]}
    />
  );
}

const styles = StyleSheet.create({
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  online: {
    backgroundColor: '#16a34a',
  },
  offline: {
    backgroundColor: '#9ca3af',
  },
});
