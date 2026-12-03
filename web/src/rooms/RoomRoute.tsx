import { Alert, Button, Group, Loader, Paper, Stack, Text } from '@mantine/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { translateError } from '../i18n/i18n.js';
import { useTranslation } from '../i18n/use-translation.js';
import { useAppDispatch, useAppSelector } from '../store.js';
import { RoomScreen } from './RoomScreen.js';
import { HOME_ROUTE_PATH } from './room-paths.js';
import { closeRoom, openRoom, type RoomError } from './rooms-slice.js';

/**
 * Route element for `/rooms/:roomId`: loads the room named by the URL and shows the room
 * screen once it matches, so a reload or a direct link always restores the same room.
 */
export function RoomRoute() {
  const { roomId } = useParams<{ roomId: string }>();
  const dispatch = useAppDispatch();
  const { locale, t } = useTranslation();
  const navigate = useNavigate();
  const room = useAppSelector((state) => state.rooms.selectedRoom);
  const [loadError, setLoadError] = useState<RoomError | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const requestId = useRef(0);

  const load = useCallback(
    async (id: string) => {
      const request = requestId.current + 1;
      requestId.current = request;
      setIsLoading(true);
      setLoadError(null);
      try {
        await dispatch(openRoom(id)).unwrap();
      } catch (error) {
        if (requestId.current === request) {
          setLoadError(error as RoomError);
        }
      } finally {
        if (requestId.current === request) {
          setIsLoading(false);
        }
      }
    },
    [dispatch],
  );

  useEffect(() => {
    if (roomId === undefined) {
      return;
    }

    void load(roomId);
  }, [roomId, load]);

  // A late response for another room may replace the selection; reload the URL's room.
  useEffect(() => {
    if (!isLoading && loadError === null && roomId !== undefined && room?.id !== roomId) {
      void load(roomId);
    }
  }, [isLoading, loadError, room?.id, roomId, load]);

  if (roomId === undefined) {
    return null;
  }

  if (loadError !== null) {
    return (
      <Paper
        component="section"
        aria-label={t('room.loadError.title')}
        withBorder
        radius="lg"
        p="xl"
      >
        <Stack gap="lg">
          <Alert color="red" title={t('room.loadError.title')}>
            {translateError(locale, loadError)}
          </Alert>
          <Group justify="flex-end">
            <Button
              variant="default"
              onClick={() => {
                dispatch(closeRoom());
                navigate(HOME_ROUTE_PATH, { replace: true });
              }}
            >
              {t('routes.backHome')}
            </Button>
            <Button
              onClick={() => {
                void load(roomId);
              }}
            >
              {t('rooms.retry')}
            </Button>
          </Group>
        </Stack>
      </Paper>
    );
  }

  if (isLoading && room?.id !== roomId) {
    return (
      <Stack align="center" gap="sm" py="xl">
        <Loader />
        <Text c="dimmed">{t('room.loading')}</Text>
      </Stack>
    );
  }

  if (room?.id !== roomId) {
    return null;
  }

  return <RoomScreen />;
}
