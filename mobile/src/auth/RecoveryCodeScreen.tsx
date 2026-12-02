import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type Locale, translate } from '../i18n/i18n';

export interface RecoveryCodeScreenProps {
  readonly locale: Locale;
  readonly recoveryCode: string;
  readonly onConfirm: () => void;
}

/**
 * Shows the recovery code exactly once: it is rendered only while this screen is mounted.
 *
 * The code is displayed in a `selectable` Text because there is no clipboard dependency;
 * a long press lets the user copy it manually. Confirming replaces the screen and drops
 * the code from `App` state.
 */
export function RecoveryCodeScreen({ locale, recoveryCode, onConfirm }: RecoveryCodeScreenProps) {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.brand}>{translate(locale, 'app.name')}</Text>
      <Text style={styles.title}>{translate(locale, 'recovery.title')}</Text>
      <Text style={styles.subtitle}>{translate(locale, 'recovery.subtitle')}</Text>

      <View style={styles.codeCard}>
        <Text style={styles.codeLabel}>{translate(locale, 'recovery.codeLabel')}</Text>
        <Text selectable style={styles.code}>
          {recoveryCode}
        </Text>
      </View>

      <Text style={styles.hint}>{translate(locale, 'recovery.copyHint')}</Text>
      <Text style={styles.warning}>{translate(locale, 'recovery.warning')}</Text>

      <Pressable
        accessibilityRole="button"
        onPress={onConfirm}
        style={({ pressed }) => [
          styles.primaryButton,
          pressed ? styles.primaryButtonPressed : null,
        ]}
      >
        <Text style={styles.primaryButtonLabel}>{translate(locale, 'recovery.confirm')}</Text>
      </Pressable>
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
  brand: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111',
    marginBottom: 32,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#111',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 21,
    color: '#666',
    marginBottom: 24,
  },
  codeCard: {
    borderWidth: 1,
    borderColor: '#2563eb',
    borderRadius: 12,
    paddingVertical: 20,
    paddingHorizontal: 16,
    backgroundColor: '#eef4ff',
    marginBottom: 16,
  },
  codeLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1d4ed8',
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  code: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: 2,
    color: '#111',
  },
  hint: {
    fontSize: 13,
    lineHeight: 19,
    color: '#666',
    marginBottom: 16,
  },
  warning: {
    fontSize: 14,
    lineHeight: 20,
    color: '#b3261e',
    marginBottom: 24,
  },
  primaryButton: {
    marginTop: 'auto',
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
    textAlign: 'center',
  },
});
