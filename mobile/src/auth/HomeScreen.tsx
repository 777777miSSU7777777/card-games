import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { type Locale, translate } from '../i18n/i18n';
import { LanguageSwitcher } from '../i18n/LanguageSwitcher';

export interface HomeScreenProps {
  readonly locale: Locale;
  readonly onChangeLocale: (locale: Locale) => void;
  readonly userName: string;
  readonly isLoggingOut: boolean;
  readonly onLogout: () => Promise<void>;
}

/** Signed-in home screen: greeting, RU/EN switch, games placeholder, and sign-out. */
export function HomeScreen({
  locale,
  onChangeLocale,
  userName,
  isLoggingOut,
  onLogout,
}: HomeScreenProps) {
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.brand}>{translate(locale, 'app.name')}</Text>
        <LanguageSwitcher locale={locale} onChange={onChangeLocale} />
      </View>

      <View style={styles.body}>
        <Text style={styles.greeting}>
          {translate(locale, 'home.greeting', { name: userName })}
        </Text>
        <View style={styles.placeholderCard}>
          <Text style={styles.placeholder}>{translate(locale, 'home.placeholder')}</Text>
        </View>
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 56,
    paddingBottom: 32,
    backgroundColor: '#fff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 32,
  },
  brand: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111',
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    gap: 16,
  },
  greeting: {
    fontSize: 28,
    fontWeight: '700',
    color: '#111',
  },
  placeholderCard: {
    borderWidth: 1,
    borderColor: '#d0d0d7',
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 32,
    paddingHorizontal: 16,
    alignItems: 'center',
    backgroundColor: '#fafafa',
  },
  placeholder: {
    fontSize: 15,
    color: '#666',
    textAlign: 'center',
  },
  logoutButton: {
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
  buttonDisabled: {
    opacity: 0.6,
  },
  logoutLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#b3261e',
  },
});
