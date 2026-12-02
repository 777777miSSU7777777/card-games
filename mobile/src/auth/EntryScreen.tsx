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
import { type Locale, type MessageKey, translate } from '../i18n/i18n';
import { LanguageSwitcher } from '../i18n/LanguageSwitcher';

type EntryMode = 'register' | 'login';

export interface EntryScreenProps {
  readonly locale: Locale;
  readonly onChangeLocale: (locale: Locale) => void;
  readonly isBusy: boolean;
  /** Returns a message key on failure and `null` when the app moved on to the next screen. */
  readonly onRegister: (name: string) => Promise<MessageKey | null>;
  /** Returns a message key on failure and `null` when the app moved on to the next screen. */
  readonly onLogin: (recoveryCode: string) => Promise<MessageKey | null>;
}

/** Entry screen: create an account by name or sign in with a recovery code. */
export function EntryScreen({
  locale,
  onChangeLocale,
  isBusy,
  onRegister,
  onLogin,
}: EntryScreenProps) {
  const [mode, setMode] = useState<EntryMode>('register');
  const [name, setName] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);

  function selectMode(nextMode: EntryMode): void {
    setMode(nextMode);
    setErrorKey(null);
  }

  async function submit(): Promise<void> {
    if (isBusy) {
      return;
    }

    if (mode === 'register') {
      const trimmedName = name.trim();
      if (!trimmedName) {
        setErrorKey('error.nameRequired');
        return;
      }
      setErrorKey(null);
      const failureKey = await onRegister(trimmedName);
      if (failureKey) {
        setErrorKey(failureKey);
      }
      return;
    }

    const trimmedCode = recoveryCode.trim();
    if (!trimmedCode) {
      setErrorKey('error.codeRequired');
      return;
    }
    setErrorKey(null);
    const failureKey = await onLogin(trimmedCode);
    if (failureKey) {
      setErrorKey(failureKey);
    }
  }

  const errorMessage = errorKey ? translate(locale, errorKey) : null;
  const submitLabel = mode === 'register' ? 'entry.registerAction' : 'entry.loginAction';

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

        <Text style={styles.title}>{translate(locale, 'entry.title')}</Text>
        <Text style={styles.subtitle}>{translate(locale, 'entry.subtitle')}</Text>

        <View style={styles.modeRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: mode === 'register' }}
            disabled={isBusy}
            onPress={() => selectMode('register')}
            style={[styles.modeButton, mode === 'register' && styles.modeButtonActive]}
          >
            <Text style={[styles.modeLabel, mode === 'register' && styles.modeLabelActive]}>
              {translate(locale, 'entry.modeRegister')}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: mode === 'login' }}
            disabled={isBusy}
            onPress={() => selectMode('login')}
            style={[styles.modeButton, mode === 'login' && styles.modeButtonActive]}
          >
            <Text style={[styles.modeLabel, mode === 'login' && styles.modeLabelActive]}>
              {translate(locale, 'entry.modeLogin')}
            </Text>
          </Pressable>
        </View>

        {mode === 'register' ? (
          <View style={styles.field}>
            <Text style={styles.label}>{translate(locale, 'entry.nameLabel')}</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={(value) => {
                setName(value);
                setErrorKey(null);
              }}
              placeholder={translate(locale, 'entry.namePlaceholder')}
              placeholderTextColor="#9a9aa2"
              autoCapitalize="words"
              autoCorrect={false}
              editable={!isBusy}
              maxLength={32}
              returnKeyType="done"
              onSubmitEditing={() => {
                void submit();
              }}
            />
            <Text style={styles.hint}>{translate(locale, 'entry.nameHint')}</Text>
          </View>
        ) : (
          <View style={styles.field}>
            <Text style={styles.label}>{translate(locale, 'entry.codeLabel')}</Text>
            <TextInput
              style={[styles.input, styles.codeInput]}
              value={recoveryCode}
              onChangeText={(value) => {
                setRecoveryCode(value);
                setErrorKey(null);
              }}
              placeholder={translate(locale, 'entry.codePlaceholder')}
              placeholderTextColor="#9a9aa2"
              autoCapitalize="characters"
              autoCorrect={false}
              editable={!isBusy}
              maxLength={64}
              returnKeyType="done"
              onSubmitEditing={() => {
                void submit();
              }}
            />
            <Text style={styles.hint}>{translate(locale, 'entry.codeHint')}</Text>
          </View>
        )}

        {errorMessage ? (
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {errorMessage}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          disabled={isBusy}
          onPress={() => {
            void submit();
          }}
          style={({ pressed }) => [
            styles.primaryButton,
            pressed && !isBusy ? styles.primaryButtonPressed : null,
            isBusy ? styles.buttonDisabled : null,
          ]}
        >
          {isBusy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.primaryButtonLabel}>{translate(locale, submitLabel)}</Text>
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
    marginBottom: 32,
  },
  brand: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111',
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
  modeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 24,
  },
  modeButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d0d0d7',
    backgroundColor: '#fff',
    alignItems: 'center',
  },
  modeButtonActive: {
    borderColor: '#2563eb',
    backgroundColor: '#eef4ff',
  },
  modeLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#444',
    textAlign: 'center',
  },
  modeLabelActive: {
    color: '#1d4ed8',
  },
  field: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 6,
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
  },
  codeInput: {
    fontSize: 18,
    letterSpacing: 2,
  },
  hint: {
    marginTop: 6,
    fontSize: 13,
    color: '#777',
  },
  error: {
    marginBottom: 16,
    fontSize: 14,
    lineHeight: 20,
    color: '#b3261e',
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
  buttonDisabled: {
    opacity: 0.6,
  },
  primaryButtonLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
});
