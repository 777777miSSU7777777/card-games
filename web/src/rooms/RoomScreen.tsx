import { Alert, Badge, Button, Code, Group, Modal, Paper, Stack, Text, Title } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { RoomMember } from '../api/rooms-api.js';
import { BlackjackTable } from '../blackjack/BlackjackTable.js';
import { translateError } from '../i18n/i18n.js';
import { useTranslation } from '../i18n/use-translation.js';
import { useAppDispatch, useAppSelector } from '../store.js';
import { UiControls } from '../theme/ui-controls.js';
import { formatInviteCode } from './invite-code.js';
import { RoomMembers } from './RoomMembers.js';
import { gameLabelKey, roleLabelKey } from './room-labels.js';
import { HOME_ROUTE_PATH, joinPath } from './room-paths.js';
import {
  clearRoomError,
  closeRoom,
  deleteRoom,
  leaveRoom,
  realtimeErrorReceived,
  realtimeStatusChanged,
  removeRoomMember,
  resetRoomRealtime,
  roomAccessRevoked,
  roomMembersReceived,
  roomPresenceReceived,
} from './rooms-slice.js';
import { RoomsSocket } from './rooms-socket.js';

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
 * actions. The open room is selected by the URL (`/rooms/:id`); actions that end membership
 * navigate back to the home route.
 */
export function RoomScreen() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { locale, t } = useTranslation();
  const room = useAppSelector((state) => state.rooms.selectedRoom);
  const currentUser = useAppSelector((state) => state.auth.user);
  const actionPending = useAppSelector((state) => state.rooms.actionPending);
  const roomError = useAppSelector((state) => state.rooms.roomError);
  const realtimeStatus = useAppSelector((state) => state.rooms.realtimeStatus);
  const onlineUserIds = useAppSelector((state) => state.rooms.onlineUserIds);
  const realtimeError = useAppSelector((state) => state.rooms.realtimeError);
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const copyTimeout = useRef<number | null>(null);
  const roomId = room?.id ?? null;

  useEffect(() => {
    return () => {
      if (copyTimeout.current !== null) {
        window.clearTimeout(copyTimeout.current);
      }
    };
  }, []);

  useEffect(() => {
    if (roomId === null) {
      return;
    }

    const socket = new RoomsSocket(roomId, {
      onStatus: (status) => {
        dispatch(realtimeStatusChanged(status));
      },
      onMembers: (eventRoomId, members) => {
        dispatch(roomMembersReceived({ roomId: eventRoomId, members: [...members] }));
      },
      onPresence: (eventRoomId, ids) => {
        dispatch(roomPresenceReceived({ roomId: eventRoomId, onlineUserIds: [...ids] }));
      },
      onError: (error) => {
        dispatch(realtimeErrorReceived(error));
      },
    });

    socket.connect();

    return () => {
      socket.disconnect();
      dispatch(resetRoomRealtime());
    };
  }, [dispatch, roomId]);

  // A kick or room delete closes the socket with 4401 after an error frame. Leave the stale
  // room screen instead of showing a room the user no longer has access to.
  useEffect(() => {
    if (roomId === null || realtimeError !== 'ERR_ROOM_NOT_FOUND') {
      return;
    }

    dispatch(roomAccessRevoked(roomId));
    navigate(HOME_ROUTE_PATH, { replace: true });
  }, [dispatch, navigate, realtimeError, roomId]);

  if (room === null || currentUser === null) {
    return null;
  }

  const isOwner = room.role === 'owner';
  const pending = actionPending !== null;
  const presenceKnown = realtimeStatus === 'open';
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

  const handleCopy = async (target: 'code' | 'link') => {
    if (inviteCode === null || room.inviteCode === null) {
      return;
    }

    const value =
      target === 'code'
        ? inviteCode
        : new URL(joinPath(room.inviteCode), window.location.origin).toString();

    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Clipboard access can be denied by the browser; there is nothing to show in that case.
      return;
    }

    setCopied(target);
    if (copyTimeout.current !== null) {
      window.clearTimeout(copyTimeout.current);
    }
    copyTimeout.current = window.setTimeout(() => {
      setCopied(null);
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
      const result = await dispatch(leaveRoom(room.id));
      if (leaveRoom.fulfilled.match(result)) {
        navigate(HOME_ROUTE_PATH, { replace: true });
      }
      return;
    }

    if (confirm.type === 'delete') {
      const result = await dispatch(deleteRoom(room.id));
      if (deleteRoom.fulfilled.match(result)) {
        navigate(HOME_ROUTE_PATH, { replace: true });
      }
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
          <Button
            variant="subtle"
            onClick={() => {
              dispatch(closeRoom());
              navigate(HOME_ROUTE_PATH);
            }}
            disabled={pending}
          >
            {t('room.back')}
          </Button>
          <UiControls />
        </Group>

        <Group justify="space-between" align="center" wrap="nowrap" gap="sm">
          <Group gap="sm" align="center" wrap="nowrap">
            <Title order={1}>{gameName}</Title>
            <Badge color={isOwner ? 'blue' : 'gray'} size="lg">
              {t(roleLabelKey(room.role))}
            </Badge>
          </Group>

          <Group gap="xs" align="center" wrap="nowrap">
            {isOwner && inviteCode !== null ? (
              <>
                <Text fw={500} size="sm">
                  {t('room.inviteCode.label')}
                </Text>
                <Code>{inviteCode}</Code>
                <Button
                  size="xs"
                  variant={copied === 'code' ? 'light' : 'filled'}
                  color={copied === 'code' ? 'teal' : 'blue'}
                  onClick={() => void handleCopy('code')}
                >
                  {copied === 'code' ? t('room.inviteCode.copied') : t('room.inviteCode.copy')}
                </Button>
                <Button
                  size="xs"
                  variant="light"
                  color={copied === 'link' ? 'teal' : 'blue'}
                  onClick={() => void handleCopy('link')}
                >
                  {copied === 'link' ? t('room.inviteLink.copied') : t('room.inviteLink.copy')}
                </Button>
              </>
            ) : null}

            {isOwner ? (
              <Button
                size="sm"
                color="red"
                variant="light"
                disabled={pending}
                onClick={() => openConfirm({ type: 'delete' })}
              >
                {t('room.delete')}
              </Button>
            ) : (
              <Button
                size="sm"
                color="red"
                variant="light"
                disabled={pending}
                onClick={() => openConfirm({ type: 'leave' })}
              >
                {t('room.leave')}
              </Button>
            )}
          </Group>
        </Group>

        {room.game === 'blackjack' ? (
          <BlackjackTable
            roomId={room.id}
            members={room.members}
            onlineUserIds={onlineUserIds}
            presenceKnown={presenceKnown}
            isOwner={isOwner}
            onKickMember={(member) => openConfirm({ type: 'kick', member })}
          />
        ) : (
          <RoomMembers
            members={room.members}
            onlineUserIds={onlineUserIds}
            presenceKnown={presenceKnown}
            currentUserId={currentUser.id}
            isOwner={isOwner}
            actionsDisabled={pending}
            onKickMember={(member) => openConfirm({ type: 'kick', member })}
          />
        )}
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
