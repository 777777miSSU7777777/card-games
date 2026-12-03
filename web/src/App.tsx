import { Container, Loader, Stack, Text } from '@mantine/core';
import { type ReactNode, useEffect, useRef } from 'react';
import { bootstrap } from './auth/auth-slice.js';
import { EntryScreen } from './auth/EntryScreen.js';
import { HomeScreen } from './auth/HomeScreen.js';
import { RecoveryCodePanel } from './auth/RecoveryCodePanel.js';
import { useTranslation } from './i18n/use-translation.js';
import { RoomScreen } from './rooms/RoomScreen.js';
import { useAppDispatch, useAppSelector } from './store.js';

/**
 * Root screen switcher: restores the session once on mount, then renders the loader, the
 * one-time recovery code, the selected room, the home screen, or the entry screen.
 */
export function App() {
  const dispatch = useAppDispatch();
  const status = useAppSelector((state) => state.auth.status);
  const recoveryCode = useAppSelector((state) => state.auth.recoveryCode);
  const selectedRoom = useAppSelector((state) => state.rooms.selectedRoom);
  const { locale, t } = useTranslation();
  const bootstrapStarted = useRef(false);

  useEffect(() => {
    if (bootstrapStarted.current) {
      return;
    }

    bootstrapStarted.current = true;
    void dispatch(bootstrap());
  }, [dispatch]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const isHomeScreen = status === 'authenticated' && recoveryCode === null && selectedRoom === null;

  let content: ReactNode;
  if (status === 'bootstrapping') {
    content = (
      <Stack align="center" gap="sm" py="xl">
        <Loader />
        <Text c="dimmed">{t('app.loading')}</Text>
      </Stack>
    );
  } else if (status === 'authenticated' && recoveryCode !== null) {
    content = <RecoveryCodePanel recoveryCode={recoveryCode} />;
  } else if (status === 'authenticated' && selectedRoom !== null) {
    content = <RoomScreen />;
  } else if (status === 'authenticated') {
    content = <HomeScreen />;
  } else {
    content = <EntryScreen />;
  }

  // The room and home screens use the available width; the auth screens stay narrow.
  const containerSize = selectedRoom !== null ? 'xl' : isHomeScreen ? 'lg' : 'sm';

  return (
    <Container size={containerSize} py="xl">
      {content}
    </Container>
  );
}
