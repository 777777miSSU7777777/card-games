import { Container, Loader, Stack, Text } from '@mantine/core';
import { type ReactNode, useEffect, useRef } from 'react';
import { Navigate, Route, Routes, useMatch } from 'react-router-dom';
import { bootstrap } from './auth/auth-slice.js';
import { EntryScreen } from './auth/EntryScreen.js';
import { HomeScreen } from './auth/HomeScreen.js';
import { RecoveryCodePanel } from './auth/RecoveryCodePanel.js';
import { useTranslation } from './i18n/use-translation.js';
import { JoinRoute } from './rooms/JoinRoute.js';
import { RoomRoute } from './rooms/RoomRoute.js';
import { HOME_ROUTE_PATH, JOIN_ROUTE_PATH, ROOM_ROUTE_PATH } from './rooms/room-paths.js';
import { useAppDispatch, useAppSelector } from './store.js';

/**
 * Root screen switcher: restores the session once on mount, then renders the loader, the
 * one-time recovery code, the auth screens, or the routes for the home and room screens.
 *
 * The URL is the source of truth for the room screen: direct links keep working after the
 * session is restored or created, and the browser back/forward buttons switch rooms.
 */
export function App() {
  const dispatch = useAppDispatch();
  const status = useAppSelector((state) => state.auth.status);
  const recoveryCode = useAppSelector((state) => state.auth.recoveryCode);
  const roomMatch = useMatch(ROOM_ROUTE_PATH);
  const homeMatch = useMatch(HOME_ROUTE_PATH);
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

  const isAuthenticated = status === 'authenticated' && recoveryCode === null;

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
  } else if (isAuthenticated) {
    content = (
      <Routes>
        <Route path={HOME_ROUTE_PATH} element={<HomeScreen />} />
        <Route path={ROOM_ROUTE_PATH} element={<RoomRoute />} />
        <Route path={JOIN_ROUTE_PATH} element={<JoinRoute />} />
        <Route path="*" element={<Navigate to={HOME_ROUTE_PATH} replace />} />
      </Routes>
    );
  } else {
    content = <EntryScreen />;
  }

  // The room and home screens use the available width; the auth screens stay narrow.
  const containerSize = isAuthenticated ? (roomMatch ? 'xl' : homeMatch ? 'lg' : 'sm') : 'sm';

  return (
    <Container size={containerSize} py="xl">
      {content}
    </Container>
  );
}
