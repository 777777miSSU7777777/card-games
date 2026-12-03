import { Alert, Button, Group, Loader, Paper, Stack, Text } from '@mantine/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { translateError } from '../i18n/i18n.js';
import { useTranslation } from '../i18n/use-translation.js';
import { useAppDispatch } from '../store.js';
import { HOME_ROUTE_PATH, roomPath } from './room-paths.js';
import { joinRoom, type RoomError } from './rooms-slice.js';

/**
 * Route element for `/join/:inviteCode`: joins the room named by the invite link and
 * replaces the URL with the room address, so the join is not repeated by a reload.
 */
export function JoinRoute() {
  const { inviteCode } = useParams<{ inviteCode: string }>();
  const dispatch = useAppDispatch();
  const { locale, t } = useTranslation();
  const navigate = useNavigate();
  const [joinError, setJoinError] = useState<RoomError | null>(null);
  const [isJoining, setIsJoining] = useState(true);
  const started = useRef<string | null>(null);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const join = useCallback(
    async (code: string) => {
      setIsJoining(true);
      setJoinError(null);
      try {
        const room = await dispatch(joinRoom(code)).unwrap();
        if (isMounted.current) {
          navigate(roomPath(room.id), { replace: true });
        }
      } catch (error) {
        if (isMounted.current) {
          setJoinError(error as RoomError);
          setIsJoining(false);
        }
      }
    },
    [dispatch, navigate],
  );

  useEffect(() => {
    if (inviteCode === undefined) {
      return;
    }

    // StrictMode runs effects twice in development; joining twice would answer 409.
    if (started.current === inviteCode) {
      return;
    }
    started.current = inviteCode;
    void join(inviteCode);
  }, [inviteCode, join]);

  if (inviteCode === undefined) {
    return null;
  }

  if (isJoining) {
    return (
      <Stack align="center" gap="sm" py="xl">
        <Loader />
        <Text c="dimmed">{t('join.loading')}</Text>
      </Stack>
    );
  }

  return (
    <Paper component="section" aria-label={t('join.error.title')} withBorder radius="lg" p="xl">
      <Stack gap="lg">
        <Alert color="red" title={t('join.error.title')}>
          {joinError === null ? t('errors.unknown') : translateError(locale, joinError)}
        </Alert>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => navigate(HOME_ROUTE_PATH, { replace: true })}>
            {t('routes.backHome')}
          </Button>
          <Button
            onClick={() => {
              void join(inviteCode);
            }}
          >
            {t('rooms.retry')}
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}
