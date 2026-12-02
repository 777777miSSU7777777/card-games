import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  type AuthSession,
  login as loginRequest,
  logout as logoutRequest,
  register as registerRequest,
} from './src/api/auth-api';
import { EntryScreen } from './src/auth/EntryScreen';
import { messageKeyForError } from './src/auth/error-message';
import { HomeScreen } from './src/auth/HomeScreen';
import { RecoveryCodeScreen } from './src/auth/RecoveryCodeScreen';
import { DEFAULT_LOCALE, type Locale, type MessageKey } from './src/i18n/i18n';

type Screen =
  | { readonly kind: 'entry' }
  | { readonly kind: 'recovery'; readonly recoveryCode: string }
  | { readonly kind: 'home' };

type PendingAction = 'register' | 'login' | 'logout' | null;

/**
 * Root of the mobile app: owns the screen, the UI locale, and the session.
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

  const isEntryBusy = pendingAction === 'register' || pendingAction === 'login';
  const isLoggingOut = pendingAction === 'logout';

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
