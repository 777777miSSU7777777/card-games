import {
  Alert,
  Badge,
  Button,
  type ComboboxItem,
  Divider,
  Group,
  Loader,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { useEffect, useRef } from 'react';
import type {
  BlackjackAction,
  Card,
  ClientEvent,
  DealerPlayerView,
  DealerState,
  GameView,
  HandOutcome,
  HandSelection,
  HandState,
  Phase,
  PlayerState,
  PlayerStatus,
  Rank,
  Suit,
} from '../api/blackjack-api.js';
import type { RoomMember } from '../api/rooms-api.js';
import { type MessageKey, translateError } from '../i18n/i18n.js';
import { useTranslation } from '../i18n/use-translation.js';
import { refreshRoom } from '../rooms/rooms-slice.js';
import { useAppDispatch, useAppSelector } from '../store.js';
import {
  connectionChanged,
  errorCleared,
  errorReceived,
  gameReceived,
  resetBlackjack,
} from './blackjack-slice.js';
import { type BlackjackConnectionStatus, BlackjackSocket } from './blackjack-socket.js';

const CONNECTION_LABEL_KEYS: Record<BlackjackConnectionStatus, MessageKey> = {
  idle: 'blackjack.connection.idle',
  connecting: 'blackjack.connection.connecting',
  open: 'blackjack.connection.open',
  reconnecting: 'blackjack.connection.reconnecting',
  closed: 'blackjack.connection.closed',
};

const CONNECTION_COLORS: Record<BlackjackConnectionStatus, string> = {
  idle: 'gray',
  connecting: 'blue',
  open: 'green',
  reconnecting: 'yellow',
  closed: 'red',
};

const PHASE_LABEL_KEYS: Record<Phase, MessageKey> = {
  lobby: 'blackjack.phase.lobby',
  player_turns: 'blackjack.phase.playerTurns',
  dealer_turn: 'blackjack.phase.dealerTurn',
  settled: 'blackjack.phase.settled',
};

const PLAYER_STATUS_LABEL_KEYS: Record<PlayerStatus, MessageKey> = {
  playing: 'blackjack.status.playing',
  stood: 'blackjack.status.stood',
  bust: 'blackjack.status.bust',
  blackjack: 'blackjack.status.blackjack',
};

const PLAYER_STATUS_COLORS: Record<PlayerStatus, string> = {
  playing: 'blue',
  stood: 'gray',
  bust: 'red',
  blackjack: 'yellow',
};

const OUTCOME_LABEL_KEYS: Record<HandOutcome, MessageKey> = {
  win: 'blackjack.outcome.win',
  lose: 'blackjack.outcome.lose',
  push: 'blackjack.outcome.push',
  blackjack: 'blackjack.outcome.blackjack',
};

const OUTCOME_COLORS: Record<HandOutcome, string> = {
  win: 'green',
  lose: 'red',
  push: 'gray',
  blackjack: 'yellow',
};

const SUIT_LABEL_KEYS: Record<Suit, MessageKey> = {
  clubs: 'blackjack.suit.clubs',
  diamonds: 'blackjack.suit.diamonds',
  hearts: 'blackjack.suit.hearts',
  spades: 'blackjack.suit.spades',
};

const SUIT_SYMBOLS: Record<Suit, string> = {
  clubs: '♣',
  diamonds: '♦',
  hearts: '♥',
  spades: '♠',
};

const RED_SUITS: ReadonlySet<Suit> = new Set<Suit>(['diamonds', 'hearts']);

/** Card value used to decide whether two cards may be split (equal value, not only rank). */
function cardRankValue(rank: Rank): number {
  if (rank === 'J' || rank === 'Q' || rank === 'K') {
    return 10;
  }
  if (rank === 'A') {
    return 11;
  }
  return Number(rank);
}

/** Per-player hand limit of the current table size: table ceiling shared evenly, capped at 6. */
function maxHandsPerPlayer(rules: GameView['rules'], playerCount: number): number {
  if (playerCount <= 0) {
    return 0;
  }
  return Math.min(rules.maxHandsPerPlayer, Math.floor(rules.maxHandsPerTable / playerCount));
}

function tableHandCount(players: readonly PlayerState[]): number {
  return players.reduce((total, player) => total + player.hands.length, 0);
}

/** Split requires two cards of equal value; the first two cards are compared. */
function canSplitCards(hand: HandState): boolean {
  if (hand.cards.length !== 2) {
    return false;
  }
  const first = hand.cards[0];
  const second = hand.cards[1];
  return (
    first !== undefined &&
    second !== undefined &&
    cardRankValue(first.rank) === cardRankValue(second.rank)
  );
}

const CARD_STYLE = {
  width: 44,
  height: 62,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
} as const;

interface BlackjackTableProps {
  readonly roomId: string;
  /** Members of the room; the owner may select any of them as the dealer, even offline. */
  readonly members: readonly RoomMember[];
  /** Whether the current user owns the room and may change the dealer. */
  readonly isOwner: boolean;
}

/**
 * Blackjack table of one room.
 *
 * The component owns the room WebSocket: it connects on mount, mirrors socket events into the
 * `blackjack` slice and disconnects on unmount (leaving the room or going back). It renders the
 * authoritative `GameView` and sends player intents only; all rules stay on the server.
 */
export function BlackjackTable({ roomId, members, isOwner }: BlackjackTableProps) {
  const dispatch = useAppDispatch();
  const { locale, t } = useTranslation();
  const game = useAppSelector((state) => state.blackjack.game);
  const connection = useAppSelector((state) => state.blackjack.connection);
  const error = useAppSelector((state) => state.blackjack.error);
  const currentUser = useAppSelector((state) => state.auth.user);
  const socketRef = useRef<BlackjackSocket | null>(null);

  useEffect(() => {
    const socket = new BlackjackSocket(roomId, {
      onStatus: (status) => {
        dispatch(connectionChanged(status));
        if (status === 'open') {
          dispatch(errorCleared());
        }
      },
      onState: (state) => {
        dispatch(gameReceived(state));
        // A newly connected member makes the server broadcast a fresh state to everyone.
        // Reload the room in those phases where the dealer can be selected, so the owner's
        // dealer list picks up members who joined while this screen stayed open.
        if (state.phase === 'lobby' || state.phase === 'settled') {
          void dispatch(refreshRoom(roomId));
        }
      },
      onError: (socketError) => {
        dispatch(errorReceived(socketError));
      },
    });

    socketRef.current = socket;
    socket.connect();

    return () => {
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
      dispatch(resetBlackjack());
    };
  }, [dispatch, roomId]);

  const send = (event: ClientEvent): void => {
    dispatch(errorCleared());
    socketRef.current?.send(event);
  };

  const sendAction = (action: BlackjackAction): void => {
    send({ event: action, data: {} });
  };

  const sendDealerAction = (action: 'dealer_hit' | 'dealer_stand'): void => {
    send({ event: action, data: {} });
  };

  const phase = game?.phase ?? 'lobby';
  const connectionOpen = connection === 'open';
  const dealerPlayer = game?.dealerPlayer ?? null;
  const isDealerPlayer = dealerPlayer !== null && dealerPlayer.userId === currentUser?.id;
  const dealerIsMember =
    dealerPlayer === null || members.some((member) => member.user.id === dealerPlayer.userId);
  const betweenRounds = game !== null && (game.phase === 'lobby' || game.phase === 'settled');
  const dealerTurn = game !== null && game.phase === 'dealer_turn';
  const currentPlayer = game?.players.find((player) => player.userId === currentUser?.id) ?? null;
  const currentTurnHandIndex = game?.currentTurnHandIndex ?? null;
  const activeHand =
    currentPlayer !== null && currentTurnHandIndex !== null
      ? (currentPlayer.hands[currentTurnHandIndex] ?? null)
      : null;
  const canSelectDealer = connectionOpen && betweenRounds;
  const canStartRound =
    connectionOpen && betweenRounds && isDealerPlayer && dealerPlayer !== null && dealerIsMember;
  const currentUserReady =
    currentUser !== null && (game?.readyUserIds.includes(currentUser.id) ?? false);
  const canSetReady = connectionOpen && betweenRounds && !isDealerPlayer;
  const canSetHands = connectionOpen && betweenRounds && !isDealerPlayer;
  const handSelections = game?.handSelections ?? [];
  const isMyTurn =
    connectionOpen &&
    game !== null &&
    game.phase === 'player_turns' &&
    currentUser !== null &&
    game.currentTurnUserId === currentUser.id &&
    activeHand !== null &&
    activeHand.status === 'playing';
  const canDouble = isMyTurn && activeHand !== null && activeHand.cards.length === 2;
  const handLimit = game === null ? 0 : maxHandsPerPlayer(game.rules, game.players.length);
  const canSplit =
    isMyTurn &&
    game !== null &&
    activeHand !== null &&
    canSplitCards(activeHand) &&
    currentPlayer !== null &&
    currentPlayer.hands.length < handLimit &&
    tableHandCount(game.players) < game.rules.maxHandsPerTable;
  const isDealerDecision = connectionOpen && dealerTurn && isDealerPlayer;
  const canDealerHit = isDealerDecision && game?.dealerCanDraw === true;
  const isSpectator =
    game !== null &&
    (game.phase === 'player_turns' || game.phase === 'dealer_turn') &&
    !isDealerPlayer &&
    (currentUser === null || !game.players.some((player) => player.userId === currentUser.id));
  const currentUserSelection =
    currentUser === null
      ? null
      : (game?.handSelections.find((entry) => entry.userId === currentUser.id)?.hands ?? 1);
  const isSittingOut =
    (game?.phase === 'player_turns' || game?.phase === 'dealer_turn') &&
    !isDealerPlayer &&
    currentUserSelection === 0;
  const dealerHasCards = game !== null && (game.dealer.cards.length > 0 || game.dealer.hidden);
  // The server already excludes the current dealer from the scoreboard; filtering keeps the
  // table honest if a snapshot arrives while the dealer field and the scoreboard disagree.
  const playingScoreboard =
    game === null ? [] : game.scoreboard.filter((entry) => entry.userId !== dealerPlayer?.userId);

  const selectDealer = (userId: string | null): void => {
    if (userId === null || userId === dealerPlayer?.userId) {
      return;
    }

    send({ event: 'set_dealer', data: { userId } });
  };

  const toggleReady = (): void => {
    send({ event: 'set_ready', data: { ready: !currentUserReady } });
  };

  const setHands = (hands: number): void => {
    send({ event: 'set_hands', data: { hands } });
  };

  // Refresh right before the owner opens the list as well: a member could have joined while
  // the table was in a phase that does not broadcast a state, or before this screen loaded.
  const refreshMembers = (): void => {
    void dispatch(refreshRoom(roomId));
  };

  return (
    <Paper component="section" aria-label={t('blackjack.title')} withBorder radius="md" p="md">
      <Stack gap="lg">
        <Stack gap="xs">
          <Group justify="space-between" align="flex-start" gap="sm" wrap="wrap">
            <Title order={2}>{t('blackjack.table.title')}</Title>
            <Badge
              color={CONNECTION_COLORS[connection]}
              variant="light"
              role="status"
              aria-live="polite"
              aria-label={`${t('blackjack.connection.label')}: ${t(CONNECTION_LABEL_KEYS[connection])}`}
            >
              {t(CONNECTION_LABEL_KEYS[connection])}
            </Badge>
          </Group>

          <Group gap="xs" wrap="wrap">
            <Badge variant="light">{t(PHASE_LABEL_KEYS[phase])}</Badge>
            {game !== null && game.round > 0 ? (
              <Text size="sm" c="dimmed">
                {t('blackjack.round', { round: game.round })}
              </Text>
            ) : null}
          </Group>

          {game !== null ? (
            <>
              <Text size="sm" c="dimmed">
                {t('blackjack.rules', {
                  bet: game.rules.bet,
                  standsOn: game.rules.dealerStandsOn,
                  numerator: game.rules.blackjackPayout.numerator,
                  denominator: game.rules.blackjackPayout.denominator,
                })}
              </Text>
              <Text size="sm" c="dimmed">
                {t('blackjack.limits', {
                  players: game.rules.maxPlayers,
                  hands: game.rules.maxHandsPerTable,
                })}
                {game.players.length > 0
                  ? ` ${t('blackjack.handLimit', { limit: handLimit })}`
                  : ''}
              </Text>
            </>
          ) : null}
        </Stack>

        {error !== null ? (
          <Alert
            color="red"
            title={t('errors.title')}
            withCloseButton
            closeButtonLabel={t('blackjack.error.dismiss')}
            onClose={() => dispatch(errorCleared())}
            role="alert"
          >
            {translateError(locale, { code: error })}
          </Alert>
        ) : null}

        {game === null ? (
          <Stack align="center" gap="sm" py="md">
            {connection === 'closed' ? (
              <Text c="dimmed">{t('blackjack.unavailable')}</Text>
            ) : (
              <>
                <Loader size="sm" />
                <Text c="dimmed">{t('blackjack.waiting')}</Text>
              </>
            )}
          </Stack>
        ) : (
          <>
            <DealerSection
              dealer={game.dealer}
              hasCards={dealerHasCards}
              dealerPlayer={dealerPlayer}
              members={members}
              isOwner={isOwner}
              isCurrentUserDealer={isDealerPlayer}
              dealerIsMember={dealerIsMember}
              canSelectDealer={canSelectDealer}
              onSelectDealer={selectDealer}
              onSelectOpen={refreshMembers}
            />

            <ReadinessSection
              members={members}
              dealerUserId={dealerPlayer?.userId ?? null}
              readyUserIds={game.readyUserIds}
              handSelections={handSelections}
              currentUserId={currentUser?.id ?? null}
              canSetReady={canSetReady}
              canSetHands={canSetHands}
              currentUserReady={currentUserReady}
              maxHandsPerPlayer={game.rules.maxHandsPerPlayer}
              onToggleReady={toggleReady}
              onSetHands={setHands}
            />

            <Divider />

            <Stack component="section" aria-label={t('blackjack.players.title')} gap="sm">
              <Title order={3}>{t('blackjack.players.title')}</Title>
              {game.players.length === 0 ? (
                <Text size="sm" c="dimmed">
                  {t('blackjack.lobby.empty')}
                </Text>
              ) : (
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
                  {game.players.map((player) => (
                    <PlayerArticle
                      key={player.userId}
                      player={player}
                      isCurrentUser={player.userId === currentUser?.id}
                      activeHandIndex={
                        game.currentTurnUserId === player.userId ? game.currentTurnHandIndex : null
                      }
                    />
                  ))}
                </SimpleGrid>
              )}
            </Stack>

            {isSittingOut ? (
              <Alert color="gray">{t('blackjack.sittingOut')}</Alert>
            ) : isSpectator ? (
              <Alert color="blue">{t('blackjack.spectator')}</Alert>
            ) : null}

            <Group role="group" aria-label={t('blackjack.actions')} gap="sm" wrap="wrap">
              <Button
                onClick={() => send({ event: 'start_round', data: {} })}
                disabled={!canStartRound}
              >
                {t('blackjack.action.startRound')}
              </Button>

              {betweenRounds && !isDealerPlayer ? (
                <Text size="sm" c="dimmed" w="100%">
                  {t('blackjack.start.dealerOnly')}
                </Text>
              ) : null}

              {dealerTurn ? (
                isDealerPlayer ? (
                  <>
                    <Text size="sm" c="dimmed" w="100%">
                      {t('blackjack.dealer.soft17Hint')}
                    </Text>
                    <Button
                      variant="light"
                      onClick={() => sendDealerAction('dealer_hit')}
                      disabled={!canDealerHit}
                    >
                      {t('blackjack.action.dealerHit')}
                    </Button>
                    <Button
                      variant="light"
                      color="gray"
                      onClick={() => sendDealerAction('dealer_stand')}
                    >
                      {t('blackjack.action.dealerStand')}
                    </Button>
                  </>
                ) : (
                  <Text size="sm" c="dimmed">
                    {t('blackjack.dealer.waitingForDealer')}
                  </Text>
                )
              ) : isDealerPlayer ? null : (
                <>
                  <Button variant="light" onClick={() => sendAction('hit')} disabled={!isMyTurn}>
                    {t('blackjack.action.hit')}
                  </Button>
                  <Button
                    variant="light"
                    color="gray"
                    onClick={() => sendAction('stand')}
                    disabled={!isMyTurn}
                  >
                    {t('blackjack.action.stand')}
                  </Button>
                  <Button
                    variant="light"
                    color="yellow"
                    onClick={() => sendAction('double')}
                    disabled={!canDouble}
                  >
                    {t('blackjack.action.double')}
                  </Button>
                  <Button
                    variant="light"
                    color="grape"
                    onClick={() => sendAction('split')}
                    disabled={!canSplit}
                  >
                    {t('blackjack.action.split')}
                  </Button>
                </>
              )}
            </Group>

            <Divider />

            <Stack component="section" aria-label={t('blackjack.scoreboard.title')} gap="xs">
              <Title order={3}>{t('blackjack.scoreboard.title')}</Title>
              {playingScoreboard.length === 0 ? (
                <Text size="sm" c="dimmed">
                  {t('blackjack.scoreboard.empty')}
                </Text>
              ) : (
                <Stack gap={6}>
                  {playingScoreboard.map((entry) => (
                    <Group key={entry.userId} justify="space-between" gap="sm" wrap="wrap">
                      <Group gap="xs" wrap="wrap">
                        <Text size="sm" fw={entry.userId === currentUser?.id ? 600 : 400}>
                          {entry.name}
                        </Text>
                        {entry.userId === currentUser?.id ? (
                          <Badge size="xs" variant="outline">
                            {t('room.member.you')}
                          </Badge>
                        ) : null}
                      </Group>
                      <Text
                        size="sm"
                        fw={600}
                        c={entry.score > 0 ? 'green.7' : entry.score < 0 ? 'red.7' : undefined}
                      >
                        {formatSigned(entry.score)}
                      </Text>
                    </Group>
                  ))}
                </Stack>
              )}
            </Stack>
          </>
        )}
      </Stack>
    </Paper>
  );
}

interface ReadinessSectionProps {
  readonly members: readonly RoomMember[];
  readonly dealerUserId: string | null;
  readonly readyUserIds: readonly string[];
  readonly handSelections: readonly HandSelection[];
  readonly currentUserId: string | null;
  readonly canSetReady: boolean;
  readonly canSetHands: boolean;
  readonly currentUserReady: boolean;
  readonly maxHandsPerPlayer: number;
  readonly onToggleReady: () => void;
  readonly onSetHands: (hands: number) => void;
}

/**
 * Readiness and hand selection of the room members for the next round. Only players with at
 * least one hand block the start; zero hands mean the member sits the round out. The dealer
 * does not play and cannot choose hands.
 */
function ReadinessSection({
  members,
  dealerUserId,
  readyUserIds,
  handSelections,
  currentUserId,
  canSetReady,
  canSetHands,
  currentUserReady,
  maxHandsPerPlayer,
  onToggleReady,
  onSetHands,
}: ReadinessSectionProps) {
  const { t } = useTranslation();
  const ready = new Set(readyUserIds);
  const selections = new Map(handSelections.map((entry) => [entry.userId, entry.hands]));
  const handOptions = Array.from({ length: maxHandsPerPlayer + 1 }, (_, hands) => ({
    value: String(hands),
    label: hands === 0 ? t('blackjack.hands.skip') : String(hands),
  }));

  return (
    <Paper
      component="section"
      aria-label={t('blackjack.ready.title')}
      withBorder
      radius="md"
      p="md"
    >
      <Stack gap="sm">
        <Group justify="space-between" gap="sm" wrap="wrap">
          <Title order={3}>{t('blackjack.ready.title')}</Title>
          {canSetReady ? (
            <Button
              size="xs"
              variant={currentUserReady ? 'light' : 'filled'}
              color={currentUserReady ? 'gray' : 'green'}
              onClick={onToggleReady}
            >
              {currentUserReady ? t('blackjack.ready.unmark') : t('blackjack.ready.mark')}
            </Button>
          ) : null}
        </Group>

        <Text size="sm" c="dimmed">
          {t('blackjack.ready.hint')}
        </Text>
        <Text size="sm" c="dimmed">
          {t('blackjack.hands.hint')}
        </Text>

        <Stack gap={6}>
          {members.map((member) => {
            const isDealer = member.user.id === dealerUserId;
            const isReady = ready.has(member.user.id);
            const selectedHands = selections.get(member.user.id) ?? 1;
            const isCurrent = member.user.id === currentUserId;
            return (
              <Group key={member.user.id} justify="space-between" gap="sm" wrap="wrap">
                <Group gap="xs" wrap="wrap">
                  <Text size="sm" fw={isCurrent ? 600 : 400}>
                    {member.user.name}
                  </Text>
                  {isCurrent ? (
                    <Badge size="xs" variant="outline">
                      {t('room.member.you')}
                    </Badge>
                  ) : null}
                </Group>
                <Group gap="xs" wrap="wrap">
                  {isDealer ? null : isCurrent ? (
                    <Group gap={4} wrap="nowrap">
                      <Text size="xs" c="dimmed">
                        {t('blackjack.hands.selectLabel')}
                      </Text>
                      <Select
                        size="xs"
                        w={86}
                        data={handOptions}
                        value={String(selectedHands)}
                        onChange={(value) => {
                          if (value !== null) {
                            onSetHands(Number(value));
                          }
                        }}
                        disabled={!canSetHands}
                        allowDeselect={false}
                        aria-label={t('blackjack.hands.selectLabel')}
                      />
                    </Group>
                  ) : (
                    <Badge size="sm" variant="light" color={selectedHands === 0 ? 'gray' : 'blue'}>
                      {selectedHands === 0
                        ? t('blackjack.hands.skip')
                        : t('blackjack.hands.badge', { count: selectedHands })}
                    </Badge>
                  )}
                  <Badge
                    size="sm"
                    variant="light"
                    color={isDealer ? 'blue' : isReady ? 'green' : 'gray'}
                  >
                    {isDealer
                      ? t('blackjack.ready.dealer')
                      : isReady
                        ? t('blackjack.ready.badge.ready')
                        : t('blackjack.ready.badge.notReady')}
                  </Badge>
                </Group>
              </Group>
            );
          })}
        </Stack>
      </Stack>
    </Paper>
  );
}

interface DealerSectionProps {
  readonly dealer: DealerState;
  readonly hasCards: boolean;
  readonly dealerPlayer: DealerPlayerView | null;
  readonly members: readonly RoomMember[];
  readonly isOwner: boolean;
  readonly isCurrentUserDealer: boolean;
  readonly dealerIsMember: boolean;
  readonly canSelectDealer: boolean;
  readonly onSelectDealer: (userId: string | null) => void;
  readonly onSelectOpen: () => void;
}

function DealerSection({
  dealer,
  hasCards,
  dealerPlayer,
  members,
  isOwner,
  isCurrentUserDealer,
  dealerIsMember,
  canSelectDealer,
  onSelectDealer,
  onSelectOpen,
}: DealerSectionProps) {
  const { t } = useTranslation();
  const dealerOptions: ComboboxItem[] = members.map((member) => ({
    value: member.user.id,
    label: member.user.name,
  }));

  if (
    dealerPlayer !== null &&
    !dealerOptions.some((option) => option.value === dealerPlayer.userId)
  ) {
    // The selected dealer may have left the room: keep the name visible, but it cannot be reselected.
    dealerOptions.unshift({ value: dealerPlayer.userId, label: dealerPlayer.name, disabled: true });
  }

  return (
    <Paper
      component="section"
      aria-label={t('blackjack.dealer.title')}
      withBorder
      radius="md"
      p="md"
    >
      <Stack gap="sm">
        <Group justify="space-between" gap="sm" wrap="wrap">
          <Title order={3}>{t('blackjack.dealer.title')}</Title>
          {hasCards ? (
            <Text size="sm" c="dimmed">
              {dealer.hidden
                ? t('blackjack.dealer.visibleTotal', { total: dealer.total })
                : t('blackjack.total', { total: dealer.total })}
            </Text>
          ) : null}
        </Group>

        {isOwner ? (
          <Select
            label={t('blackjack.dealer.selectLabel')}
            placeholder={t('blackjack.dealer.notSelected')}
            data={dealerOptions}
            value={dealerPlayer?.userId ?? null}
            onChange={onSelectDealer}
            onDropdownOpen={onSelectOpen}
            disabled={!canSelectDealer}
            allowDeselect={false}
            maw={320}
          />
        ) : (
          <Text
            size="sm"
            fw={dealerPlayer === null ? undefined : 600}
            c={dealerPlayer === null ? 'dimmed' : undefined}
          >
            {dealerPlayer === null ? t('blackjack.dealer.notSelected') : dealerPlayer.name}
          </Text>
        )}

        {dealerPlayer !== null ? (
          <Group gap="sm" wrap="wrap">
            <Text
              size="sm"
              fw={600}
              c={dealerPlayer.score > 0 ? 'green.7' : dealerPlayer.score < 0 ? 'red.7' : undefined}
            >
              {t('blackjack.dealer.bank', { bank: formatSigned(dealerPlayer.score) })}
            </Text>
            {isCurrentUserDealer ? (
              <Badge color="blue" variant="light">
                {t('blackjack.dealer.currentUser')}
              </Badge>
            ) : null}
          </Group>
        ) : isOwner ? (
          <Text size="sm" c="dimmed">
            {t('blackjack.dealer.hint')}
          </Text>
        ) : null}

        {dealerPlayer !== null && !dealerIsMember ? (
          <Text size="sm" c="red.7">
            {isOwner ? t('blackjack.dealer.missingOwnerHint') : t('blackjack.dealer.missing')}
          </Text>
        ) : null}

        {hasCards ? (
          <CardRow
            cards={dealer.cards}
            hidden={dealer.hidden}
            label={t('blackjack.cards.dealer')}
          />
        ) : (
          <Text size="sm" c="dimmed">
            {t('blackjack.dealer.empty')}
          </Text>
        )}
      </Stack>
    </Paper>
  );
}

interface PlayerArticleProps {
  readonly player: PlayerState;
  readonly isCurrentUser: boolean;
  /** Index of the hand that is acting now, or `null` when it is not this player's turn. */
  readonly activeHandIndex: number | null;
}

function PlayerArticle({ player, isCurrentUser, activeHandIndex }: PlayerArticleProps) {
  const { t } = useTranslation();
  const hasMultipleHands = player.hands.length > 1;

  return (
    <Paper
      component="article"
      aria-label={player.name}
      withBorder
      radius="md"
      p="sm"
      style={activeHandIndex !== null ? { borderColor: 'var(--mantine-color-blue-6)' } : undefined}
    >
      <Stack gap="xs">
        <Group justify="space-between" align="flex-start" gap="xs" wrap="wrap">
          <Group gap="xs" wrap="wrap">
            <Text fw={600}>{player.name}</Text>
            {isCurrentUser ? (
              <Badge size="xs" variant="outline">
                {t('room.member.you')}
              </Badge>
            ) : null}
          </Group>
          <Group gap="xs" wrap="wrap">
            {activeHandIndex !== null ? (
              <Badge color="blue" size="sm">
                {t('blackjack.turn')}
              </Badge>
            ) : null}
            {hasMultipleHands ? (
              <Badge size="sm" variant="light">
                {t('blackjack.hands.count', {
                  count: player.hands.length,
                })}
              </Badge>
            ) : null}
          </Group>
        </Group>

        <Stack gap="xs">
          {player.hands.map((hand, handIndex) => (
            <HandArticle
              key={hand.cards.map((card) => `${card.suit}-${card.rank}`).join('-')}
              hand={hand}
              playerName={player.name}
              handIndex={handIndex}
              handCount={player.hands.length}
              isActive={activeHandIndex === handIndex}
            />
          ))}
        </Stack>
      </Stack>
    </Paper>
  );
}

interface HandArticleProps {
  readonly hand: HandState;
  readonly playerName: string;
  readonly handIndex: number;
  readonly handCount: number;
  readonly isActive: boolean;
}

function HandArticle({ hand, playerName, handIndex, handCount, isActive }: HandArticleProps) {
  const { t } = useTranslation();
  const cardsLabel =
    handCount > 1
      ? t('blackjack.cards.playerHand', { name: playerName, index: handIndex + 1 })
      : t('blackjack.cards.player', { name: playerName });

  return (
    <Paper
      withBorder
      radius="sm"
      p="xs"
      style={isActive ? { borderColor: 'var(--mantine-color-blue-6)' } : undefined}
    >
      <Stack gap="xs">
        <Group justify="space-between" gap="xs" wrap="wrap">
          <Group gap="xs" wrap="wrap">
            {handCount > 1 ? (
              <Text size="xs" c="dimmed" fw={600}>
                {t('blackjack.hand.label', { index: handIndex + 1, total: handCount })}
              </Text>
            ) : null}
            {isActive ? (
              <Badge color="blue" size="xs">
                {t('blackjack.turn')}
              </Badge>
            ) : null}
          </Group>
          <Badge color={PLAYER_STATUS_COLORS[hand.status]} size="sm" variant="light">
            {t(PLAYER_STATUS_LABEL_KEYS[hand.status])}
          </Badge>
        </Group>

        <CardRow cards={hand.cards} label={cardsLabel} />

        <Group gap="lg" wrap="wrap">
          <Text size="sm">{t('blackjack.total', { total: hand.total })}</Text>
          <Text size="sm">{t('blackjack.bet', { bet: hand.bet })}</Text>
        </Group>

        {hand.outcome !== null ? (
          <Group gap="sm" wrap="wrap">
            <Badge color={OUTCOME_COLORS[hand.outcome]} size="sm">
              {t(OUTCOME_LABEL_KEYS[hand.outcome])}
            </Badge>
            <Text
              size="sm"
              fw={600}
              c={hand.net > 0 ? 'green.7' : hand.net < 0 ? 'red.7' : 'dimmed'}
            >
              {t('blackjack.roundScore', { net: formatSigned(hand.net) })}
            </Text>
          </Group>
        ) : null}
      </Stack>
    </Paper>
  );
}

interface CardRowProps {
  readonly cards: readonly Card[];
  readonly label: string;
  readonly hidden?: boolean;
}

function CardRow({ cards, label, hidden = false }: CardRowProps) {
  const { t } = useTranslation();

  return (
    <Group gap={4} wrap="wrap" role="group" aria-label={label}>
      {cards.map((card) => (
        <PlayingCard
          key={`${card.suit}-${card.rank}`}
          card={card}
          label={t('blackjack.card.aria', {
            rank: card.rank,
            suit: t(SUIT_LABEL_KEYS[card.suit]),
          })}
        />
      ))}
      {hidden ? <FaceDownCard label={t('blackjack.card.back')} /> : null}
    </Group>
  );
}

interface PlayingCardProps {
  readonly card: Card;
  readonly label: string;
}

function PlayingCard({ card, label }: PlayingCardProps) {
  return (
    <Paper withBorder radius="sm" p={4} role="img" aria-label={label} style={CARD_STYLE}>
      <Text
        size="md"
        fw={700}
        lh={1}
        c={RED_SUITS.has(card.suit) ? 'red.7' : undefined}
        aria-hidden
      >
        {card.rank}
        {SUIT_SYMBOLS[card.suit]}
      </Text>
    </Paper>
  );
}

interface FaceDownCardProps {
  readonly label: string;
}

function FaceDownCard({ label }: FaceDownCardProps) {
  return (
    <Paper
      withBorder
      radius="sm"
      p={4}
      role="img"
      aria-label={label}
      style={CARD_STYLE}
      bg="var(--mantine-color-default-hover)"
    >
      <Text size="lg" fw={700} c="dimmed" aria-hidden>
        ?
      </Text>
    </Paper>
  );
}

function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}
