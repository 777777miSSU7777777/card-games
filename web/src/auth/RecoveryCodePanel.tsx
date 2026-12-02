import { Alert, Button, Code, CopyButton, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { LanguageSwitcher } from '../i18n/language-switcher.js';
import { useTranslation } from '../i18n/use-translation.js';
import { useAppDispatch } from '../store.js';
import { dismissRecoveryCode } from './auth-slice.js';

interface RecoveryCodePanelProps {
  /** Raw recovery code held in Redux memory; never persisted or put into the URL. */
  readonly recoveryCode: string;
}

/**
 * One-time recovery code screen shown right after registration.
 *
 * The code is displayed once and becomes unavailable after "Continue"; it is deliberately
 * not stored in localStorage, so a reload cannot reveal it again.
 */
export function RecoveryCodePanel({ recoveryCode }: RecoveryCodePanelProps) {
  const dispatch = useAppDispatch();
  const { t } = useTranslation();

  return (
    <Paper
      component="section"
      aria-label={t('recovery.title')}
      withBorder
      radius="lg"
      shadow="sm"
      p="xl"
    >
      <Stack gap="lg">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Title order={1}>{t('recovery.title')}</Title>
          <LanguageSwitcher />
        </Group>

        <Alert color="yellow" variant="light" title={t('recovery.warning.title')}>
          {t('recovery.warning')}
        </Alert>

        <Stack gap="xs">
          <Text fw={500} size="sm">
            {t('recovery.code.label')}
          </Text>
          <Code block>{recoveryCode}</Code>
        </Stack>

        <CopyButton value={recoveryCode} timeout={2000}>
          {({ copied, copy }) => (
            <Button
              variant={copied ? 'light' : 'filled'}
              color={copied ? 'teal' : 'blue'}
              onClick={copy}
            >
              {copied ? t('recovery.copied') : t('recovery.copy')}
            </Button>
          )}
        </CopyButton>

        <Button fullWidth onClick={() => dispatch(dismissRecoveryCode())}>
          {t('recovery.continue')}
        </Button>
      </Stack>
    </Paper>
  );
}
