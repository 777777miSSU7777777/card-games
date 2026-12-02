import { Button, Divider, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { LanguageSwitcher } from '../i18n/language-switcher.js';
import { useTranslation } from '../i18n/use-translation.js';
import { RoomsPanel } from '../rooms/RoomsPanel.js';
import { useAppDispatch, useAppSelector } from '../store.js';
import { logout } from './auth-slice.js';

/** Authenticated screen: greets the user, shows their rooms, and signs out locally. */
export function HomeScreen() {
  const dispatch = useAppDispatch();
  const { t } = useTranslation();
  const user = useAppSelector((state) => state.auth.user);
  const pending = useAppSelector((state) => state.auth.pending);

  if (user === null) {
    return null;
  }

  return (
    <Paper
      component="section"
      aria-label={t('home.title')}
      withBorder
      radius="lg"
      shadow="sm"
      p="xl"
    >
      <Stack gap="lg">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Title order={1}>{t('home.title')}</Title>
          <LanguageSwitcher />
        </Group>

        <Text size="lg">{t('home.greeting', { name: user.name })}</Text>
        <Text c="dimmed">{t('home.description')}</Text>

        <Divider />

        <RoomsPanel />

        <Divider />

        <Group>
          <Button
            variant="light"
            color="red"
            loading={pending}
            disabled={pending}
            onClick={() => void dispatch(logout())}
          >
            {t('home.logout')}
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}
