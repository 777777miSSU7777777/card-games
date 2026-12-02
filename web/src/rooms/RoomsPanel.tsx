import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Paper,
  Radio,
  Stack,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { Game } from '../api/rooms-api.js';
import { translateError } from '../i18n/i18n.js';
import { useTranslation } from '../i18n/use-translation.js';
import { useAppDispatch, useAppSelector } from '../store.js';
import { gameLabelKey, isGame, ROOM_GAMES, roleLabelKey } from './room-labels.js';
import { createRoom, joinRoom, loadRooms, openRoom } from './rooms-slice.js';

const INVITE_CODE_MAX_LENGTH = 32;

/**
 * Home-screen section with the user's rooms plus the create and join forms.
 *
 * The list is loaded once per mount; returning from a room remounts this section, so it
 * always shows fresh membership and role data.
 */
export function RoomsPanel() {
  const dispatch = useAppDispatch();
  const { locale, t } = useTranslation();
  const rooms = useAppSelector((state) => state.rooms.rooms);
  const listPending = useAppSelector((state) => state.rooms.listPending);
  const listError = useAppSelector((state) => state.rooms.listError);
  const actionPending = useAppSelector((state) => state.rooms.actionPending);
  const createError = useAppSelector((state) => state.rooms.createError);
  const joinError = useAppSelector((state) => state.rooms.joinError);
  const roomError = useAppSelector((state) => state.rooms.roomError);

  const [game, setGame] = useState<Game>('blackjack');
  const [inviteCode, setInviteCode] = useState('');
  const loadStarted = useRef(false);

  useEffect(() => {
    if (loadStarted.current) {
      return;
    }

    loadStarted.current = true;
    void dispatch(loadRooms());
  }, [dispatch]);

  const isBusy = actionPending !== null;
  const trimmedCode = inviteCode.trim();

  const handleGameChange = (value: string) => {
    if (isGame(value)) {
      setGame(value);
    }
  };

  const handleCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) {
      return;
    }

    void dispatch(createRoom(game));
  };

  const handleJoin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy || trimmedCode.length === 0) {
      return;
    }

    void dispatch(joinRoom(trimmedCode));
  };

  return (
    <Stack gap="lg">
      <Stack gap="sm">
        <Title order={2}>{t('rooms.title')}</Title>

        {roomError !== null ? (
          <Alert color="red" title={t('errors.title')}>
            {translateError(locale, roomError)}
          </Alert>
        ) : null}

        {listError !== null ? (
          <Alert color="red" title={t('errors.title')}>
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{translateError(locale, listError)}</Text>
              <Button
                size="xs"
                variant="light"
                onClick={() => void dispatch(loadRooms())}
                loading={listPending}
                disabled={listPending}
              >
                {t('rooms.retry')}
              </Button>
            </Stack>
          </Alert>
        ) : null}

        {listPending ? (
          <Group gap="sm">
            <Loader size="sm" />
            <Text c="dimmed">{t('rooms.loading')}</Text>
          </Group>
        ) : null}

        {!listPending && listError === null && rooms.length === 0 ? (
          <Text c="dimmed">{t('rooms.empty')}</Text>
        ) : null}

        {rooms.map((room) => {
          const gameName = t(gameLabelKey(room.game));

          return (
            <UnstyledButton
              key={room.id}
              aria-label={t('rooms.open', { game: gameName })}
              onClick={() => void dispatch(openRoom(room.id))}
              disabled={isBusy}
            >
              <Paper withBorder radius="md" p="md">
                <Group justify="space-between" wrap="nowrap">
                  <Stack gap={2}>
                    <Text fw={500}>{gameName}</Text>
                    <Text size="sm" c="dimmed">
                      {t('rooms.memberCount', { count: room.memberCount })}
                    </Text>
                  </Stack>
                  <Badge color={room.role === 'owner' ? 'blue' : 'gray'} variant="light">
                    {t(roleLabelKey(room.role))}
                  </Badge>
                </Group>
              </Paper>
            </UnstyledButton>
          );
        })}
      </Stack>

      <Paper withBorder radius="md" p="md">
        <form onSubmit={handleCreate}>
          <Stack gap="sm">
            <Title order={3}>{t('rooms.create.title')}</Title>

            {createError !== null ? (
              <Alert color="red" title={t('errors.title')}>
                {translateError(locale, createError)}
              </Alert>
            ) : null}

            <Radio.Group
              label={t('rooms.create.gameLabel')}
              value={game}
              onChange={handleGameChange}
              disabled={isBusy}
            >
              <Group gap="md">
                {ROOM_GAMES.map((roomGame) => (
                  <Radio key={roomGame} value={roomGame} label={t(gameLabelKey(roomGame))} />
                ))}
              </Group>
            </Radio.Group>

            <Button type="submit" loading={actionPending === 'create'} disabled={isBusy} fullWidth>
              {t('rooms.create.submit')}
            </Button>
          </Stack>
        </form>
      </Paper>

      <Paper withBorder radius="md" p="md">
        <form onSubmit={handleJoin}>
          <Stack gap="sm">
            <Title order={3}>{t('rooms.join.title')}</Title>

            {joinError !== null ? (
              <Alert color="red" title={t('errors.title')}>
                {translateError(locale, joinError)}
              </Alert>
            ) : null}

            <TextInput
              label={t('rooms.join.codeLabel')}
              placeholder={t('rooms.join.codePlaceholder')}
              description={t('rooms.join.codeDescription')}
              value={inviteCode}
              onChange={(event) => setInviteCode(event.currentTarget.value)}
              maxLength={INVITE_CODE_MAX_LENGTH}
              autoComplete="off"
              spellCheck={false}
              disabled={isBusy}
            />

            <Button
              type="submit"
              loading={actionPending === 'join'}
              disabled={isBusy || trimmedCode.length === 0}
              fullWidth
            >
              {t('rooms.join.submit')}
            </Button>
          </Stack>
        </form>
      </Paper>
    </Stack>
  );
}
