import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  Paper,
  Radio,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Game } from '../api/rooms-api.js';
import { translateError } from '../i18n/i18n.js';
import { useTranslation } from '../i18n/use-translation.js';
import { useAppDispatch, useAppSelector } from '../store.js';
import { JoinIcon, PlusIcon } from '../theme/icons.js';
import { gameLabelKey, isGame, ROOM_GAMES, roleLabelKey } from './room-labels.js';
import { roomPath } from './room-paths.js';
import {
  clearCreateError,
  clearJoinError,
  createRoom,
  joinRoom,
  loadRooms,
} from './rooms-slice.js';

const INVITE_CODE_MAX_LENGTH = 32;

/**
 * Home-screen section with the user's rooms plus the create and join dialogs.
 *
 * The list is loaded once per mount; returning from a room remounts this section, so it
 * always shows fresh membership and role data. Creation and joining happen in modal
 * dialogs opened from the action row above the list.
 */
export function RoomsPanel() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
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
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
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

  const openCreate = () => {
    dispatch(clearCreateError());
    setCreateOpen(true);
  };

  const closeCreate = () => {
    if (isBusy) {
      return;
    }

    setCreateOpen(false);
    dispatch(clearCreateError());
  };

  const openJoin = () => {
    dispatch(clearJoinError());
    setJoinOpen(true);
  };

  const closeJoin = () => {
    if (isBusy) {
      return;
    }

    setJoinOpen(false);
    dispatch(clearJoinError());
  };

  const handleGameChange = (value: string) => {
    if (isGame(value)) {
      setGame(value);
    }
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) {
      return;
    }

    const result = await dispatch(createRoom(game));
    if (createRoom.fulfilled.match(result)) {
      navigate(roomPath(result.payload.id));
    }
  };

  const handleJoin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy || trimmedCode.length === 0) {
      return;
    }

    const result = await dispatch(joinRoom(trimmedCode));
    if (joinRoom.fulfilled.match(result)) {
      navigate(roomPath(result.payload.id));
    }
  };

  return (
    <Stack gap="md">
      <Group justify="space-between" align="center" wrap="wrap" gap="sm">
        <Title order={2}>{t('rooms.title')}</Title>

        <Group gap="xs" align="center">
          <Tooltip label={t('rooms.create.title')} withArrow>
            <ActionIcon
              aria-label={t('rooms.create.title')}
              size="lg"
              radius="md"
              disabled={isBusy}
              onClick={openCreate}
            >
              <PlusIcon />
            </ActionIcon>
          </Tooltip>

          <Button variant="light" leftSection={<JoinIcon />} disabled={isBusy} onClick={openJoin}>
            {t('rooms.join.open')}
          </Button>
        </Group>
      </Group>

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

      {rooms.length > 0 ? (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
          {rooms.map((room) => {
            const gameName = t(gameLabelKey(room.game));

            return (
              <UnstyledButton
                key={room.id}
                aria-label={t('rooms.open', { game: gameName })}
                onClick={() => navigate(roomPath(room.id))}
                disabled={isBusy}
                h="100%"
              >
                <Paper withBorder radius="md" p="md" h="100%">
                  <Group justify="space-between" wrap="nowrap" align="flex-start">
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
        </SimpleGrid>
      ) : null}

      <Modal
        opened={createOpen}
        onClose={closeCreate}
        title={t('rooms.create.title')}
        centered
        closeOnClickOutside={!isBusy}
        closeOnEscape={!isBusy}
        withCloseButton={!isBusy}
      >
        <form onSubmit={(event) => void handleCreate(event)}>
          <Stack gap="md">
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

            <Group justify="flex-end" gap="sm">
              <Button type="button" variant="default" onClick={closeCreate} disabled={isBusy}>
                {t('rooms.cancel')}
              </Button>
              <Button type="submit" loading={actionPending === 'create'} disabled={isBusy}>
                {t('rooms.create.submit')}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      <Modal
        opened={joinOpen}
        onClose={closeJoin}
        title={t('rooms.join.title')}
        centered
        closeOnClickOutside={!isBusy}
        closeOnEscape={!isBusy}
        withCloseButton={!isBusy}
      >
        <form onSubmit={(event) => void handleJoin(event)}>
          <Stack gap="md">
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
              data-autofocus
            />

            <Group justify="flex-end" gap="sm">
              <Button type="button" variant="default" onClick={closeJoin} disabled={isBusy}>
                {t('rooms.cancel')}
              </Button>
              <Button
                type="submit"
                loading={actionPending === 'join'}
                disabled={isBusy || trimmedCode.length === 0}
              >
                {t('rooms.join.submit')}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </Stack>
  );
}
