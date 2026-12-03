import { Badge, Button, Group, Paper, Stack, Text, Title } from '@mantine/core';
import type { RoomMember } from '../api/rooms-api.js';
import { useTranslation } from '../i18n/use-translation.js';
import { PresenceDot } from './presence-dot.js';
import { roleLabelKey } from './room-labels.js';

interface RoomMembersProps {
  readonly members: readonly RoomMember[];
  readonly onlineUserIds: readonly string[];
  /** Presence is authoritative only while the room socket is open. */
  readonly presenceKnown: boolean;
  readonly currentUserId: string | null;
  readonly isOwner: boolean;
  readonly actionsDisabled: boolean;
  readonly onKickMember: (member: RoomMember) => void;
}

/**
 * Member list of rooms without a game table. The online dot appears only when the room socket
 * has delivered a presence snapshot; otherwise the list is shown without a guessed status.
 */
export function RoomMembers({
  members,
  onlineUserIds,
  presenceKnown,
  currentUserId,
  isOwner,
  actionsDisabled,
  onKickMember,
}: RoomMembersProps) {
  const { t } = useTranslation();
  const online = new Set(onlineUserIds);

  return (
    <Paper component="section" aria-label={t('room.members.title')} withBorder radius="md" p="md">
      <Stack gap="sm">
        <Title order={3} size="h4">
          {t('room.members.title')}
        </Title>

        <Stack gap="xs">
          {members.map((member) => {
            const isOnline = online.has(member.user.id);
            const canKick = isOwner && member.role === 'invited';

            return (
              <Group key={member.user.id} justify="space-between" wrap="nowrap" gap="sm">
                <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
                  {presenceKnown ? (
                    <PresenceDot
                      online={isOnline}
                      label={t(isOnline ? 'room.members.online' : 'room.members.offline')}
                    />
                  ) : null}
                  <Text size="sm" fw={600} truncate>
                    {member.user.name}
                  </Text>
                  {member.user.id === currentUserId ? (
                    <Badge size="xs" variant="light">
                      {t('room.member.you')}
                    </Badge>
                  ) : null}
                  <Badge
                    size="xs"
                    variant="light"
                    color={member.role === 'owner' ? 'blue' : 'gray'}
                  >
                    {t(roleLabelKey(member.role))}
                  </Badge>
                </Group>

                {canKick ? (
                  <Button
                    size="compact-xs"
                    variant="light"
                    color="red"
                    disabled={actionsDisabled}
                    onClick={() => onKickMember(member)}
                  >
                    {t('room.kick')}
                  </Button>
                ) : null}
              </Group>
            );
          })}
        </Stack>
      </Stack>
    </Paper>
  );
}
