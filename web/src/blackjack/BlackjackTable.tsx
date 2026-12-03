import {
  Alert,
  Badge,
  Button,
  type ComboboxItem,
  Group,
  Loader,
  Paper,
  Select,
  Stack,
  Text,
  Title,
  Tooltip,
} from '@mantine/core';
import { type ReactNode, useEffect, useRef } from 'react';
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
  ScoreboardEntry,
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
import './blackjack-table.css';

const CONNECTION_LABEL_KEYS: Record<BlackjackConnectionStatus, MessageKey> = {
  idle: 'blackjack.connection.idle',
  connecting: 'blackjack.connection.connecting',
  open: 'blackjack.connection.open',
  reconnecting: 'blackjack.connection.reconnecting',
  closed: 'blackjack.connection.closed',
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
  const myActiveHandIndex =
    game !== null && currentUser !== null && game.currentTurnUserId === currentUser.id
      ? game.currentTurnHandIndex
      : null;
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

  const actionBar = (
    <div className="blackjack-table__actionbar">
      <div className="blackjack-table__action-head">
        <span className="blackjack-table__action-label">{t('blackjack.actions')}</span>
        <HelpButton
          ariaLabel={t('blackjack.actions.help')}
          label={t('blackjack.start.dealerOnly')}
        />
      </div>
      <Group role="group" aria-label={t('blackjack.actions')} gap="sm" wrap="wrap" justify="center">
        {isDealerPlayer ? (
          <Button
            onClick={() => send({ event: 'start_round', data: {} })}
            disabled={!canStartRound}
          >
            {t('blackjack.action.startRound')}
          </Button>
        ) : null}

        {dealerTurn ? (
          isDealerPlayer ? (
            <>
              <Text size="sm" className="bj-muted" w="100%">
                {t('blackjack.dealer.soft17Hint')}
              </Text>
              <Button
                variant="light"
                onClick={() => sendDealerAction('dealer_hit')}
                disabled={!canDealerHit}
              >
                {t('blackjack.action.dealerHit')}
              </Button>
              <Button variant="light" color="gray" onClick={() => sendDealerAction('dealer_stand')}>
                {t('blackjack.action.dealerStand')}
              </Button>
            </>
          ) : (
            <Text size="sm" className="bj-muted">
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
    </div>
  );

  return (
    <Paper
      component="section"
      aria-label={t('blackjack.title')}
      withBorder
      radius="lg"
      p="md"
      className="blackjack-table"
    >
      <Stack gap="lg">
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

        <div className="blackjack-table__felt">
          <div className="blackjack-table__felt-top">
            {game !== null ? (
              <DealerInfo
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
            ) : null}

            <TableHeader
              connection={connection}
              phase={phase}
              round={game?.round ?? 0}
              rules={game?.rules ?? null}
            />
          </div>

          {game === null ? (
            <Stack align="center" gap="sm" py="xl">
              {connection === 'closed' ? (
                <Text className="bj-muted">{t('blackjack.unavailable')}</Text>
              ) : (
                <>
                  <Loader size="sm" />
                  <Text className="bj-muted">{t('blackjack.waiting')}</Text>
                </>
              )}
            </Stack>
          ) : (
            <>
              <DealerCards dealer={game.dealer} hasCards={dealerHasCards} />

              <div className="blackjack-table__divider" aria-hidden="true">
                <span className="blackjack-table__divider-mark">{t('blackjack.title')}</span>
              </div>

              <section
                className="blackjack-table__players"
                aria-label={t('blackjack.players.title')}
              >
                <div className="blackjack-table__players-head">
                  <span className="bj-eyebrow">{t('blackjack.players.title')}</span>
                  {game.players.length > 0 ? (
                    <Text size="sm" className="bj-muted">
                      {t('blackjack.handLimit', { limit: handLimit })}
                    </Text>
                  ) : null}
                </div>

                {game.players.length === 0 ? (
                  <Text size="sm" className="bj-muted">
                    {t('blackjack.lobby.empty')}
                  </Text>
                ) : (
                  <div className="blackjack-table__seats">
                    {game.players.map((player) => (
                      <PlayerArticle
                        key={player.userId}
                        player={player}
                        isCurrentUser={player.userId === currentUser?.id}
                        activeHandIndex={
                          game.currentTurnUserId === player.userId
                            ? game.currentTurnHandIndex
                            : null
                        }
                      />
                    ))}
                  </div>
                )}
              </section>

              <MyHandPeek player={currentPlayer} activeHandIndex={myActiveHandIndex} />
              {actionBar}
            </>
          )}
        </div>

        {game !== null ? (
          <>
            {isSittingOut ? (
              <Alert color="gray">{t('blackjack.sittingOut')}</Alert>
            ) : isSpectator ? (
              <Alert color="blue">{t('blackjack.spectator')}</Alert>
            ) : null}

            <div className="blackjack-table__panels">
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

              <ScoreboardSection
                scoreboard={playingScoreboard}
                currentUserId={currentUser?.id ?? null}
              />
            </div>
          </>
        ) : null}
      </Stack>
    </Paper>
  );
}

interface TableHeaderProps {
  readonly connection: BlackjackConnectionStatus;
  readonly phase: Phase;
  readonly round: number;
  readonly rules: GameView['rules'] | null;
}

/** Title, live status and rules help shown on the felt above the dealer. */
function TableHeader({ connection, phase, round, rules }: TableHeaderProps) {
  const { t } = useTranslation();

  return (
    <header className="blackjack-table__felt-head">
      <span className="bj-eyebrow">{t('blackjack.title')}</span>

      <div className="blackjack-table__status">
        <span
          className="blackjack-table__connection"
          data-status={connection}
          role="status"
          aria-live="polite"
          aria-label={`${t('blackjack.connection.label')}: ${t(CONNECTION_LABEL_KEYS[connection])}`}
        >
          <span className="blackjack-table__connection-dot" aria-hidden="true" />
          {t(CONNECTION_LABEL_KEYS[connection])}
        </span>
        <span className="blackjack-table__status-sep" aria-hidden="true">
          ·
        </span>
        <span>{t(PHASE_LABEL_KEYS[phase])}</span>
        {round > 0 ? (
          <>
            <span className="blackjack-table__status-sep" aria-hidden="true">
              ·
            </span>
            <span>{t('blackjack.round', { round })}</span>
          </>
        ) : null}

        {rules !== null ? (
          <HelpButton
            ariaLabel={t('blackjack.rules.help')}
            label={
              <Stack gap={6} w={280}>
                <Text size="sm">
                  {t('blackjack.rules', {
                    bet: rules.bet,
                    standsOn: rules.dealerStandsOn,
                    numerator: rules.blackjackPayout.numerator,
                    denominator: rules.blackjackPayout.denominator,
                  })}
                </Text>
                <Text size="sm">
                  {t('blackjack.limits', {
                    players: rules.maxPlayers,
                    hands: rules.maxHandsPerTable,
                  })}
                </Text>
              </Stack>
            }
          />
        ) : null}
      </div>
    </header>
  );
}

interface HelpButtonProps {
  readonly label: ReactNode;
  readonly ariaLabel: string;
}

/** Question-mark button with a hover/focus tooltip, shared by the status and action areas. */
function HelpButton({ label, ariaLabel }: HelpButtonProps) {
  return (
    <Tooltip
      label={label}
      multiline
      withArrow
      position="bottom"
      openDelay={80}
      events={{ hover: true, focus: true, touch: true }}
    >
      <button type="button" className="blackjack-table__help" aria-label={ariaLabel}>
        ?
      </button>
    </Tooltip>
  );
}

interface ScoreboardSectionProps {
  readonly scoreboard: readonly ScoreboardEntry[];
  readonly currentUserId: string | null;
}

/** Cumulative score panel shown next to readiness below the table. */
function ScoreboardSection({ scoreboard, currentUserId }: ScoreboardSectionProps) {
  const { t } = useTranslation();

  return (
    <Paper
      component="section"
      aria-label={t('blackjack.scoreboard.title')}
      withBorder
      radius="md"
      p="md"
    >
      <Stack gap="xs">
        <Title order={3}>{t('blackjack.scoreboard.title')}</Title>
        {scoreboard.length === 0 ? (
          <Text size="sm" c="dimmed">
            {t('blackjack.scoreboard.empty')}
          </Text>
        ) : (
          <Stack gap={6}>
            {scoreboard.map((entry) => (
              <Group key={entry.userId} justify="space-between" gap="sm" wrap="wrap">
                <Group gap="xs" wrap="wrap">
                  <Text size="sm" fw={entry.userId === currentUserId ? 600 : 400}>
                    {entry.name}
                  </Text>
                  {entry.userId === currentUserId ? (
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

interface DealerInfoProps {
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

/** Dealer label, total, name/selector and bank shown in the top-left corner of the felt. */
function DealerInfo({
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
}: DealerInfoProps) {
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
    <section className="bj-dealer-info" aria-label={t('blackjack.dealer.title')}>
      <div className="bj-dealer__heading">
        <span className="bj-eyebrow">{t('blackjack.dealer.title')}</span>
        {hasCards ? (
          <span className="bj-dealer__total">
            {dealer.hidden
              ? t('blackjack.dealer.visibleTotal', { total: dealer.total })
              : t('blackjack.total', { total: dealer.total })}
          </span>
        ) : null}
      </div>

      {isOwner && canSelectDealer ? (
        <Select
          className="bj-dealer__select"
          aria-label={t('blackjack.dealer.selectLabel')}
          placeholder={t('blackjack.dealer.notSelected')}
          data={dealerOptions}
          value={dealerPlayer?.userId ?? null}
          onChange={onSelectDealer}
          onDropdownOpen={onSelectOpen}
          allowDeselect={false}
          maw={260}
          w="100%"
        />
      ) : (
        <Text
          size="sm"
          fw={dealerPlayer === null ? undefined : 700}
          className={dealerPlayer === null ? 'bj-muted' : undefined}
        >
          {dealerPlayer === null ? t('blackjack.dealer.notSelected') : dealerPlayer.name}
        </Text>
      )}

      {dealerPlayer !== null ? (
        <div className="bj-dealer__bank">
          <Text
            size="sm"
            fw={700}
            c={dealerPlayer.score > 0 ? 'green.3' : dealerPlayer.score < 0 ? 'red.3' : 'gray.3'}
          >
            {t('blackjack.dealer.bank', { bank: formatSigned(dealerPlayer.score) })}
          </Text>
          {isCurrentUserDealer ? (
            <Badge color="blue" variant="light">
              {t('blackjack.dealer.currentUser')}
            </Badge>
          ) : null}
        </div>
      ) : isOwner ? (
        <Text size="sm" className="bj-muted">
          {t('blackjack.dealer.hint')}
        </Text>
      ) : null}

      {dealerPlayer !== null && !dealerIsMember ? (
        <Text size="sm" c="red.3">
          {isOwner ? t('blackjack.dealer.missingOwnerHint') : t('blackjack.dealer.missing')}
        </Text>
      ) : null}
    </section>
  );
}

interface DealerCardsProps {
  readonly dealer: DealerState;
  readonly hasCards: boolean;
}

/** Dealer hand centered below the felt top bar. */
function DealerCards({ dealer, hasCards }: DealerCardsProps) {
  const { t } = useTranslation();

  return (
    <div className="bj-dealer__cards">
      {hasCards ? (
        <CardRow
          cards={dealer.cards}
          hidden={dealer.hidden}
          label={t('blackjack.cards.dealer')}
          variant="dealer"
        />
      ) : (
        <Text size="sm" className="bj-muted">
          {t('blackjack.dealer.empty')}
        </Text>
      )}
    </div>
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

  return (
    <article className="bj-seat" aria-label={player.name}>
      <div className="bj-seat__head">
        <div className="bj-seat__identity">
          <Text fw={700} size="sm">
            {player.name}
          </Text>
          {isCurrentUser ? (
            <Badge size="xs" variant="light">
              {t('room.member.you')}
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="bj-seat__hands">
        {player.hands.map((hand, handIndex) => {
          const firstCard = hand.cards[0];
          const handKey =
            firstCard === undefined ? `hand-${handIndex}` : `${firstCard.suit}-${firstCard.rank}`;
          return (
            <HandArticle
              key={handKey}
              hand={hand}
              playerName={player.name}
              handIndex={handIndex}
              handCount={player.hands.length}
              isActive={activeHandIndex === handIndex}
            />
          );
        })}
      </div>
    </article>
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
    <div className="bj-hand">
      <div className="bj-hand__head">
        <span className="bj-hand__total">{hand.total}</span>
      </div>

      <CardRow cards={hand.cards} label={cardsLabel} highlighted={isActive} />

      <span className="bj-hand__bet">{t('blackjack.bet', { bet: hand.bet })}</span>

      <div className="bj-hand__chips">
        {isActive ? (
          <Badge color="blue" size="xs" variant="light">
            {t('blackjack.turn')}
          </Badge>
        ) : null}
        {hand.outcome !== null ? (
          <Badge color={OUTCOME_COLORS[hand.outcome]} size="xs" variant="light">
            {t(OUTCOME_LABEL_KEYS[hand.outcome])}
          </Badge>
        ) : null}
        <Badge color={PLAYER_STATUS_COLORS[hand.status]} size="xs" variant="light">
          {t(PLAYER_STATUS_LABEL_KEYS[hand.status])}
        </Badge>
      </div>
    </div>
  );
}

interface MyHandPeekProps {
  readonly player: PlayerState | null;
  readonly activeHandIndex: number | null;
}

/** Cards-only duplicate of the current player's hands above the action bar. */
function MyHandPeek({ player, activeHandIndex }: MyHandPeekProps) {
  const { t } = useTranslation();

  if (player === null || player.hands.length === 0) {
    return null;
  }

  return (
    <div className="blackjack-table__my-hand" aria-hidden="true">
      {player.hands.map((hand, handIndex) => {
        const firstCard = hand.cards[0];
        return (
          <CardRow
            key={
              firstCard === undefined ? `hand-${handIndex}` : `${firstCard.suit}-${firstCard.rank}`
            }
            cards={hand.cards}
            label={t('blackjack.cards.player', { name: player.name })}
            variant="peek"
            highlighted={activeHandIndex === handIndex}
          />
        );
      })}
    </div>
  );
}

interface CardRowProps {
  readonly cards: readonly Card[];
  readonly label: string;
  readonly hidden?: boolean;
  readonly variant?: 'dealer' | 'player' | 'peek';
  readonly highlighted?: boolean;
}

function CardRow({
  cards,
  label,
  hidden = false,
  variant = 'player',
  highlighted = false,
}: CardRowProps) {
  const { t } = useTranslation();

  return (
    <fieldset
      className={`bj-card-row bj-card-row--${variant}${highlighted ? ' bj-card-row--current' : ''}`}
      aria-label={label}
    >
      {cards.map((card, index) => (
        <PlayingCard
          key={`${card.suit}-${card.rank}`}
          card={card}
          index={index}
          label={t('blackjack.card.aria', {
            rank: card.rank,
            suit: t(SUIT_LABEL_KEYS[card.suit]),
          })}
        />
      ))}
      {hidden ? <FaceDownCard index={cards.length} label={t('blackjack.card.back')} /> : null}
    </fieldset>
  );
}

interface PlayingCardProps {
  readonly card: Card;
  readonly index: number;
  readonly label: string;
}

function PlayingCard({ card, index, label }: PlayingCardProps) {
  const symbol = SUIT_SYMBOLS[card.suit];

  return (
    <div
      className={`bj-card${RED_SUITS.has(card.suit) ? ' bj-card--red' : ''}`}
      role="img"
      aria-label={label}
      style={{ animationDelay: cardDealDelay(index) }}
    >
      <span className="bj-card__corner" aria-hidden>
        <span className="bj-card__rank">{card.rank}</span>
        <span className="bj-card__suit">{symbol}</span>
      </span>
      <span className="bj-card__center" aria-hidden>
        {symbol}
      </span>
    </div>
  );
}

interface FaceDownCardProps {
  readonly label: string;
  readonly index: number;
}

function FaceDownCard({ label, index }: FaceDownCardProps) {
  return (
    <div
      className="bj-card bj-card--back"
      role="img"
      aria-label={label}
      style={{ animationDelay: cardDealDelay(index) }}
    />
  );
}

const CARD_DEAL_STAGGER_MS = 55;
const CARD_DEAL_STAGGER_LIMIT = 4;

/** Staggers the deal animation, keeping long hands from waiting too long for the last card. */
function cardDealDelay(index: number): string {
  return `${Math.min(index, CARD_DEAL_STAGGER_LIMIT) * CARD_DEAL_STAGGER_MS}ms`;
}

function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}
