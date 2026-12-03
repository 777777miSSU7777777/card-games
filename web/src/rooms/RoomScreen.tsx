import { Alert, Badge, Button, Code, Group, Modal, Paper, Stack, Text, Title } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import type { RoomMember } from '../api/rooms-api.js';
import { BlackjackTable } from '../blackjack/BlackjackTable.js';
import { translateError } from '../i18n/i18n.js';
import { useTranslation } from '../i18n/use-translation.js';
import { useAppDispatch, useAppSelector } from '../store.js';
import { UiControls } from '../theme/ui-controls.js';
import { formatInviteCode } from './invite-code.js';
import { gameLabelKey, roleLabelKey } from './room-labels.js';
import {
  clearRoomError,
  closeRoom,
  deleteRoom,
  leaveRoom,
  removeRoomMember,
} from './rooms-slice.js';

const COPY_FEEDBACK_MS = 2000;

type ConfirmAction =
  | { readonly type: 'leave' }
  | { readonly type: 'delete' }
  | { readonly type: 'kick'; readonly member: RoomMember };

interface ConfirmCopy {
  readonly title: string;
  readonly description: string;
  readonly submit: string;
  readonly color: string;
}

/**
 * Room screen: game, current role, members, invite code for the owner and role-dependent
 * actions. The room is selected by the rooms slice, so no router is involved.
 */
export function RoomScreen() {
  const dispatch = useAppDispatch();
  const { locale, t } = useTranslation();
  const room = useAppSelector((state) => state.rooms.selectedRoom);
  const currentUser = useAppSelector((state) => state.auth.user);
  const actionPending = useAppSelector((state) => state.rooms.actionPending);
  const roomError = useAppSelector((state) => state.rooms.roomError);
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimeout = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeout.current !== null) {
        window.clearTimeout(copyTimeout.current);
      }
    };
  }, []);

  if (room === null || currentUser === null) {
    return null;
  }

  const isOwner = room.role === 'owner';
  const pending = actionPending !== null;
  const gameName = t(gameLabelKey(room.game));
  const inviteCode = room.inviteCode === null ? null : formatInviteCode(room.inviteCode);

  let confirmCopy: ConfirmCopy | null = null;
  if (confirm?.type === 'leave') {
    confirmCopy = {
      title: t('room.confirm.title.leave'),
      description: t('room.confirm.description.leave'),
      submit: t('room.confirm.submit.leave'),
      color: 'red',
    };
  } else if (confirm?.type === 'delete') {
    confirmCopy = {
      title: t('room.confirm.title.delete'),
      description: t('room.confirm.description.delete'),
      submit: t('room.confirm.submit.delete'),
      color: 'red',
    };
  } else if (confirm?.type === 'kick') {
    confirmCopy = {
      title: t('room.confirm.title.kick'),
      description: t('room.confirm.description.kick', { name: confirm.member.user.name }),
      submit: t('room.confirm.submit.kick'),
      color: 'red',
    };
  }

  const handleCopy = async () => {
    if (inviteCode === null) {
      return;
    }

    try {
      await navigator.clipboard.writeText(inviteCode);
    } catch {
      // Clipboard access can be denied by the browser; there is nothing to show in that case.
      return;
    }

    setCopied(true);
    if (copyTimeout.current !== null) {
      window.clearTimeout(copyTimeout.current);
    }
    copyTimeout.current = window.setTimeout(() => {
      setCopied(false);
      copyTimeout.current = null;
    }, COPY_FEEDBACK_MS);
  };

  const openConfirm = (action: ConfirmAction) => {
    dispatch(clearRoomError());
    setConfirm(action);
  };

  const closeConfirm = () => {
    if (pending) {
      return;
    }

    setConfirm(null);
    dispatch(clearRoomError());
  };

  const handleConfirm = async () => {
    if (confirm === null) {
      return;
    }

    if (confirm.type === 'leave') {
      void dispatch(leaveRoom(room.id));
      return;
    }

    if (confirm.type === 'delete') {
      void dispatch(deleteRoom(room.id));
      return;
    }

    const result = await dispatch(
      removeRoomMember({ roomId: room.id, userId: confirm.member.user.id }),
    );
    if (removeRoomMember.fulfilled.match(result)) {
      setConfirm(null);
    }
  };

  return (
    <Paper component="section" aria-label={gameName} withBorder radius="lg" shadow="sm" p="xl">
      <Stack gap="lg">
        <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
          <Button variant="subtle" onClick={() => dispatch(closeRoom())} disabled={pending}>
            {t('room.back')}
          </Button>
          <UiControls />
        </Group>

        <Group justify="space-between" align="center" wrap="nowrap">
          <Title order={1}>{gameName}</Title>
          <Badge color={isOwner ? 'blue' : 'gray'} size="lg">
            {t(roleLabelKey(room.role))}
          </Badge>
        </Group>

        {room.game === 'blackjack' ? (
          <BlackjackTable roomId={room.id} members={room.members} isOwner={isOwner} />
        ) : null}

        {isOwner && inviteCode !== null ? (
          <Stack gap="xs">
            <Text fw={500} size="sm">
              {t('room.inviteCode.label')}
            </Text>
            <Group gap="sm">
              <Code>{inviteCode}</Code>
              <Button
                variant={copied ? 'light' : 'filled'}
                color={copied ? 'teal' : 'blue'}
                onClick={() => void handleCopy()}
              >
                {copied ? t('room.inviteCode.copied') : t('room.inviteCode.copy')}
              </Button>
            </Group>
          </Stack>
        ) : null}

        <Stack gap="sm">
          <Title order={2}>{t('room.members.title')}</Title>

          {room.members.map((member) => (
            <Paper key={member.user.id} withBorder radius="md" p="sm">
              <Group justify="space-between" align="center" wrap="nowrap">
                <Group gap="sm">
                  <Text fw={500}>{member.user.name}</Text>
                  <Badge color={member.role === 'owner' ? 'blue' : 'gray'} variant="light">
                    {t(roleLabelKey(member.role))}
                  </Badge>
                  {member.user.id === currentUser.id ? (
                    <Badge variant="outline">{t('room.member.you')}</Badge>
                  ) : null}
                </Group>

                {isOwner && member.role === 'invited' ? (
                  <Button
                    size="xs"
                    variant="light"
                    color="red"
                    disabled={pending}
                    onClick={() => openConfirm({ type: 'kick', member })}
                  >
                    {t('room.kick')}
                  </Button>
                ) : null}
              </Group>
            </Paper>
          ))}
        </Stack>

        <Group>
          {isOwner ? (
            <Button
              color="red"
              variant="light"
              disabled={pending}
              onClick={() => openConfirm({ type: 'delete' })}
            >
              {t('room.delete')}
            </Button>
          ) : (
            <Button
              color="red"
              variant="light"
              disabled={pending}
              onClick={() => openConfirm({ type: 'leave' })}
            >
              {t('room.leave')}
            </Button>
          )}
        </Group>
      </Stack>

      <Modal
        opened={confirm !== null}
        onClose={closeConfirm}
        title={confirmCopy?.title}
        centered
        closeOnClickOutside={false}
        closeOnEscape={!pending}
        withCloseButton={!pending}
      >
        <Stack gap="md">
          {roomError !== null ? (
            <Alert color="red" title={t('errors.title')}>
              {translateError(locale, roomError)}
            </Alert>
          ) : null}

          {confirmCopy !== null ? <Text>{confirmCopy.description}</Text> : null}

          <Group justify="flex-end">
            <Button variant="default" onClick={closeConfirm} disabled={pending}>
              {t('room.confirm.cancel')}
            </Button>
            <Button
              color={confirmCopy?.color}
              loading={pending}
              disabled={pending}
              onClick={() => void handleConfirm()}
            >
              {confirmCopy?.submit}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Paper>
  );
}
