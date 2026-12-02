import {
  Alert,
  Button,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { type FormEvent, useState } from 'react';
import { translateError } from '../i18n/i18n.js';
import { LanguageSwitcher } from '../i18n/language-switcher.js';
import { useTranslation } from '../i18n/use-translation.js';
import { useAppDispatch, useAppSelector } from '../store.js';
import { bootstrap, clearError, login, register } from './auth-slice.js';
import { getSessionToken } from './session-storage.js';

const NAME_MAX_LENGTH = 32;
const RECOVERY_CODE_MAX_LENGTH = 64;

type AuthMode = 'register' | 'login';

interface AuthModeOption {
  readonly value: AuthMode;
  readonly label: string;
}

/**
 * Anonymous screen: create an account by name or sign in with a recovery code.
 *
 * All copy comes from the typed i18n resources; server errors are mapped by code/status.
 */
export function EntryScreen() {
  const dispatch = useAppDispatch();
  const { locale, t } = useTranslation();
  const pending = useAppSelector((state) => state.auth.pending);
  const error = useAppSelector((state) => state.auth.error);

  const [mode, setMode] = useState<AuthMode>('register');
  const [name, setName] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');

  const isRegisterMode = mode === 'register';
  const canSubmit = isRegisterMode ? name.trim().length > 0 : recoveryCode.trim().length > 0;
  const hasStoredSession = getSessionToken() !== null;

  const modeOptions: AuthModeOption[] = [
    { value: 'register', label: t('auth.mode.register') },
    { value: 'login', label: t('auth.mode.login') },
  ];

  const handleModeChange = (value: string) => {
    if (value !== 'register' && value !== 'login') {
      return;
    }

    setMode(value);
    dispatch(clearError());
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || !canSubmit) {
      return;
    }

    if (isRegisterMode) {
      void dispatch(register({ name: name.trim() }));
      return;
    }

    void dispatch(login({ recoveryCode: recoveryCode.trim() }));
  };

  return (
    <Paper
      component="section"
      aria-label={t('auth.title')}
      withBorder
      radius="lg"
      shadow="sm"
      p="xl"
    >
      <Stack gap="lg">
        <Stack gap={4}>
          <Title order={1}>{t('app.name')}</Title>
          <Text c="dimmed" size="sm">
            {t('auth.subtitle')}
          </Text>
        </Stack>

        <LanguageSwitcher />

        <SegmentedControl
          aria-label={t('auth.mode.label')}
          data={modeOptions}
          value={mode}
          onChange={handleModeChange}
          disabled={pending}
          fullWidth
        />

        {error !== null ? (
          <Alert color="red" title={t('errors.title')}>
            {translateError(locale, error)}
          </Alert>
        ) : null}

        <form onSubmit={handleSubmit}>
          <Stack gap="md">
            {isRegisterMode ? (
              <TextInput
                label={t('auth.name.label')}
                placeholder={t('auth.name.placeholder')}
                description={t('auth.name.description')}
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
                maxLength={NAME_MAX_LENGTH}
                autoComplete="nickname"
                autoFocus
                disabled={pending}
              />
            ) : (
              <TextInput
                label={t('auth.code.label')}
                placeholder={t('auth.code.placeholder')}
                description={t('auth.code.description')}
                value={recoveryCode}
                onChange={(event) => setRecoveryCode(event.currentTarget.value)}
                maxLength={RECOVERY_CODE_MAX_LENGTH}
                autoComplete="one-time-code"
                autoFocus
                spellCheck={false}
                disabled={pending}
              />
            )}

            <Button type="submit" fullWidth loading={pending} disabled={pending || !canSubmit}>
              {pending
                ? t('auth.pending')
                : isRegisterMode
                  ? t('auth.name.submit')
                  : t('auth.code.submit')}
            </Button>

            {hasStoredSession ? (
              <Button
                type="button"
                variant="light"
                fullWidth
                onClick={() => void dispatch(bootstrap())}
                disabled={pending}
              >
                {t('auth.retry')}
              </Button>
            ) : null}
          </Stack>
        </form>
      </Stack>
    </Paper>
  );
}
