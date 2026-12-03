import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type {
  BlackjackAction,
  ClientEvent,
  GameView,
  HandOutcome,
  HandState,
  Phase,
  PlayerState,
  PlayerStatus,
} from '../api/blackjack-api';
import type { Room, RoomMember } from '../api/rooms-api';
import { messageKeyForBlackjackError } from '../auth/error-message';
import { type Locale, type MessageKey, translate } from '../i18n/i18n';
import { PresenceDot } from '../rooms/PresenceDot';
import {
  CONNECTION_LABEL_KEYS,
  canSplitCards,
  formatSigned,
  maxHandsPerPlayer,
  OUTCOME_LABEL_KEYS,
  PHASE_LABEL_KEYS,
  PLAYER_STATUS_LABEL_KEYS,
  tableHandCount,
} from './blackjack-labels';
import { type BlackjackConnectionStatus, BlackjackSocket } from './blackjack-socket';
import { CardRow } from './PlayingCard';

const CONNECTION_COLORS: Record<BlackjackConnectionStatus, string> = {
  idle: '#9ca3af',
  connecting: '#d97706',
  open: '#16a34a',
  reconnecting: '#d97706',
  closed: '#b3261e',
};

const STATUS_TONES: Record<PlayerStatus, BadgeTone> = {
  playing: 'blue',
  stood: 'gray',
  bust: 'red',
  blackjack: 'yellow',
};

const OUTCOME_TONES: Record<HandOutcome, BadgeTone> = {
  win: 'green',
  lose: 'red',
  push: 'gray',
  blackjack: 'yellow',
};

export interface BlackjackScreenProps {
  readonly locale: Locale;
  readonly room: Room;
  readonly sessionToken: string;
  readonly currentUserId: string;
  /** Live room membership and presence from the room realtime channel. */
  readonly onlineUserIds: readonly string[];
  readonly presenceKnown: boolean;
  readonly onBack: () => void;
  /** Terminal channel failure: App clears the room, shows the message and refreshes rooms. */
  readonly onAccessRevoked: (messageKey: MessageKey) => void;
}

/**
 * Blackjack table of one room.
 *
 * The screen owns only the blackjack WebSocket; the member list and presence come from the
 * room channel owned by `App`, so no second room socket is opened. It renders the public
 * `GameView` and sends intents (`set_dealer`, `set_ready`, `set_hands`, `start_round`, player
 * and dealer actions). All rules and validation stay on the server. A terminal `4401` is
 * handed to `App`, which closes the room and the table together.
 */
export function BlackjackScreen({
  locale,
  room,
  sessionToken,
  currentUserId,
  onlineUserIds,
  presenceKnown,
  onBack,
  onAccessRevoked,
}: BlackjackScreenProps) {
  const [connection, setConnection] = useState<BlackjackConnectionStatus>('idle');
  const [game, setGame] = useState<GameView | null>(null);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const socketRef = useRef<BlackjackSocket | null>(null);
  const onAccessRevokedRef = useRef(onAccessRevoked);
  onAccessRevokedRef.current = onAccessRevoked;

  useEffect(() => {
    let cancelled = false;
    setConnection('idle');
    setGame(null);
    setErrorKey(null);

    const socket = new BlackjackSocket(room.id, sessionToken, {
      onStatus: (status) => {
        if (cancelled) {
          return;
        }
        setConnection(status);
        if (status === 'open') {
          setErrorKey(null);
        }
      },
      onState: (state) => {
        if (cancelled) {
          return;
        }
        setGame(state);
      },
      onError: (socketError) => {
        if (cancelled) {
          return;
        }
        setErrorKey(messageKeyForBlackjackError(socketError.code));
      },
      onTerminal: (socketError) => {
        if (cancelled) {
          return;
        }
        onAccessRevokedRef.current(messageKeyForBlackjackError(socketError.code));
      },
    });

    socketRef.current = socket;
    socket.connect();

    return () => {
      cancelled = true;
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, [room.id, sessionToken]);

  const send = (event: ClientEvent): void => {
    setErrorKey(null);
    socketRef.current?.send(event);
  };

  const phase: Phase = game?.phase ?? 'lobby';
  const connectionOpen = connection === 'open';
  const dealerPlayer = game?.dealerPlayer ?? null;
  const isOwner = room.role === 'owner';
  const isDealerPlayer = dealerPlayer !== null && dealerPlayer.userId === currentUserId;
  const dealerIsMember =
    dealerPlayer === null || room.members.some((member) => member.user.id === dealerPlayer.userId);
  const betweenRounds = game !== null && (game.phase === 'lobby' || game.phase === 'settled');
  const dealerTurn = game !== null && game.phase === 'dealer_turn';
  const currentPlayer = game?.players.find((player) => player.userId === currentUserId) ?? null;
  const myActiveHandIndex =
    game !== null && game.currentTurnUserId === currentUserId ? game.currentTurnHandIndex : null;
  const activeHand =
    currentPlayer !== null && myActiveHandIndex !== null
      ? (currentPlayer.hands[myActiveHandIndex] ?? null)
      : null;
  const currentUserReady = game?.readyUserIds.includes(currentUserId) ?? false;
  const currentUserSelection =
    game?.handSelections.find((entry) => entry.userId === currentUserId)?.hands ?? 1;
  const onlineUsers = new Set(onlineUserIds);
  const livePlayerCount = countLivePlayers(
    room.members,
    onlineUsers,
    presenceKnown,
    dealerPlayer?.userId ?? null,
    currentUserId,
  );
  const handLimit =
    game === null
      ? 0
      : maxHandsPerPlayer(game.rules, betweenRounds ? livePlayerCount : game.players.length);

  const canSelectDealer = connectionOpen && betweenRounds && isOwner;
  const canStartRound =
    connectionOpen && betweenRounds && isDealerPlayer && dealerPlayer !== null && dealerIsMember;
  const canSetReady = connectionOpen && betweenRounds && !isDealerPlayer;
  const canSetHands = connectionOpen && betweenRounds && !isDealerPlayer;
  const isMyTurn =
    connectionOpen &&
    game !== null &&
    game.phase === 'player_turns' &&
    game.currentTurnUserId === currentUserId &&
    activeHand !== null &&
    activeHand.status === 'playing';
  const canDouble = isMyTurn && activeHand !== null && activeHand.cards.length === 2;
  const canSplit =
    isMyTurn &&
    game !== null &&
    activeHand !== null &&
    currentPlayer !== null &&
    canSplitCards(activeHand) &&
    handLimit > 0 &&
    currentPlayer.hands.length < handLimit &&
    tableHandCount(game.players) < game.rules.maxHandsPerTable;
  const isDealerDecision = connectionOpen && dealerTurn && isDealerPlayer;
  const canDealerHit = isDealerDecision && game?.dealerCanDraw === true;
  const isSpectator =
    game !== null &&
    (game.phase === 'player_turns' || game.phase === 'dealer_turn') &&
    !isDealerPlayer &&
    !game.players.some((player) => player.userId === currentUserId);
  const isSittingOut =
    (phase === 'player_turns' || phase === 'dealer_turn') &&
    !isDealerPlayer &&
    currentUserSelection === 0;
  const dealerHasCards = game !== null && (game.dealer.cards.length > 0 || game.dealer.hidden);
  const playingScoreboard =
    game === null ? [] : game.scoreboard.filter((entry) => entry.userId !== dealerPlayer?.userId);
  const scoreByUser = new Map(playingScoreboard.map((entry) => [entry.userId, entry.score]));
  const handOptions = Array.from({ length: handLimit + 1 }, (_, hands) => hands);

  function selectDealer(userId: string): void {
    if (!canSelectDealer || userId === dealerPlayer?.userId) {
      return;
    }
    send({ event: 'set_dealer', data: { userId } });
  }

  function toggleReady(): void {
    if (!canSetReady) {
      return;
    }
    send({ event: 'set_ready', data: { ready: !currentUserReady } });
  }

  function chooseHands(hands: number): void {
    if (!canSetHands) {
      return;
    }
    send({ event: 'set_hands', data: { hands } });
  }

  function sendAction(action: BlackjackAction): void {
    send({ event: action, data: {} });
  }

  function sendDealerAction(action: 'dealer_hit' | 'dealer_stand'): void {
    send({ event: action, data: {} });
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          hitSlop={8}
          style={({ pressed }) => (pressed ? styles.backPressed : null)}
        >
          <Text style={styles.backLabel}>{translate(locale, 'room.back')}</Text>
        </Pressable>
        <Text style={styles.title}>{translate(locale, 'blackjack.title')}</Text>
      </View>

      <View style={styles.statusRow}>
        <View style={[styles.connectionDot, { backgroundColor: CONNECTION_COLORS[connection] }]} />
        <Text style={styles.statusText}>
          {translate(locale, CONNECTION_LABEL_KEYS[connection])}
        </Text>
        <Text style={styles.statusText}>·</Text>
        <Text style={styles.statusText}>{translate(locale, PHASE_LABEL_KEYS[phase])}</Text>
        {game !== null && game.round > 0 ? (
          <>
            <Text style={styles.statusText}>·</Text>
            <Text style={styles.statusText}>
              {translate(locale, 'blackjack.round', { round: game.round })}
            </Text>
          </>
        ) : null}
      </View>

      {errorKey !== null ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorText} accessibilityLiveRegion="polite">
            {translate(locale, errorKey)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translate(locale, 'blackjack.error.dismiss')}
            onPress={() => setErrorKey(null)}
            hitSlop={8}
            style={({ pressed }) => (pressed ? styles.dismissPressed : null)}
          >
            <Text style={styles.dismissLabel}>{translate(locale, 'blackjack.error.dismiss')}</Text>
          </Pressable>
        </View>
      ) : null}

      {game === null ? (
        <View style={styles.loadingCard}>
          {connection === 'closed' ? (
            <Text style={styles.muted}>{translate(locale, 'blackjack.unavailable')}</Text>
          ) : (
            <>
              <ActivityIndicator size="small" color="#2563eb" />
              <Text style={styles.muted}>{translate(locale, 'blackjack.waiting')}</Text>
            </>
          )}
        </View>
      ) : (
        <>
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{translate(locale, 'blackjack.dealer.title')}</Text>
              {dealerHasCards ? (
                <Text style={styles.sectionMeta}>
                  {game.dealer.hidden
                    ? translate(locale, 'blackjack.dealer.visibleTotal', {
                        total: game.dealer.total,
                      })
                    : translate(locale, 'blackjack.total', { total: game.dealer.total })}
                </Text>
              ) : null}
            </View>

            {dealerHasCards ? (
              <CardRow
                cards={game.dealer.cards}
                label={translate(locale, 'blackjack.cards.dealer')}
                hiddenLabel={translate(locale, 'blackjack.card.back')}
                hidden={game.dealer.hidden}
              />
            ) : (
              <Text style={styles.muted}>{translate(locale, 'blackjack.dealer.empty')}</Text>
            )}

            <View style={styles.dealerLine}>
              {dealerPlayer === null ? (
                <Text style={styles.muted}>
                  {translate(locale, 'blackjack.dealer.notSelected')}
                </Text>
              ) : (
                <Text style={styles.dealerName}>{dealerPlayer.name}</Text>
              )}
              {isDealerPlayer ? (
                <Badge label={translate(locale, 'blackjack.dealer.currentUser')} tone="blue" />
              ) : null}
            </View>

            {dealerPlayer !== null ? (
              <Text style={styles.muted}>
                {translate(locale, 'blackjack.dealer.bank', {
                  bank: formatSigned(dealerPlayer.score),
                })}
              </Text>
            ) : null}

            {dealerPlayer !== null && !dealerIsMember ? (
              <Text style={styles.inlineError}>
                {translate(
                  locale,
                  isOwner ? 'blackjack.dealer.missingOwnerHint' : 'blackjack.dealer.missing',
                )}
              </Text>
            ) : null}

            {canSelectDealer ? (
              <>
                <Text style={styles.label}>
                  {translate(locale, 'blackjack.dealer.selectLabel')}
                </Text>
                <View style={styles.chipRow}>
                  {room.members.map((member) => {
                    const isSelected = member.user.id === dealerPlayer?.userId;
                    const isOnline = onlineUsers.has(member.user.id);
                    return (
                      <Pressable
                        key={member.user.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isSelected }}
                        onPress={() => selectDealer(member.user.id)}
                        style={({ pressed }) => [
                          styles.chip,
                          isSelected ? styles.chipSelected : null,
                          pressed ? styles.chipPressed : null,
                        ]}
                      >
                        {presenceKnown ? (
                          <PresenceDot
                            online={isOnline}
                            label={translate(
                              locale,
                              isOnline ? 'room.members.online' : 'room.members.offline',
                            )}
                          />
                        ) : null}
                        <Text
                          style={[styles.chipLabel, isSelected ? styles.chipLabelSelected : null]}
                          numberOfLines={1}
                        >
                          {member.user.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : dealerPlayer === null && isOwner ? (
              <Text style={styles.muted}>{translate(locale, 'blackjack.dealer.hint')}</Text>
            ) : null}
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                {translate(locale, 'blackjack.players.title')}
              </Text>
              {game.players.length > 0 ? (
                <Text style={styles.sectionMeta}>
                  {translate(locale, 'blackjack.handLimit', { limit: handLimit })}
                </Text>
              ) : null}
            </View>

            {game.players.length === 0 ? (
              <Text style={styles.muted}>{translate(locale, 'blackjack.lobby.empty')}</Text>
            ) : (
              game.players.map((player) => (
                <PlayerBlock
                  key={player.userId}
                  locale={locale}
                  player={player}
                  currentUserId={currentUserId}
                  activeHandIndex={
                    game.currentTurnUserId === player.userId ? game.currentTurnHandIndex : null
                  }
                />
              ))
            )}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{translate(locale, 'blackjack.actions')}</Text>

            {isDealerPlayer ? (
              <>
                {betweenRounds ? (
                  <View style={styles.actionRow}>
                    <ActionButton
                      label={translate(locale, 'blackjack.action.startRound')}
                      onPress={() => send({ event: 'start_round', data: {} })}
                      disabled={!canStartRound}
                      variant="primary"
                    />
                  </View>
                ) : null}

                {dealerTurn ? (
                  <>
                    <Text style={styles.hint}>
                      {translate(locale, 'blackjack.dealer.soft17Hint')}
                    </Text>
                    <View style={styles.actionRow}>
                      <ActionButton
                        label={translate(locale, 'blackjack.action.dealerHit')}
                        onPress={() => sendDealerAction('dealer_hit')}
                        disabled={!canDealerHit}
                      />
                      <ActionButton
                        label={translate(locale, 'blackjack.action.dealerStand')}
                        onPress={() => sendDealerAction('dealer_stand')}
                        disabled={!isDealerDecision}
                      />
                    </View>
                  </>
                ) : null}

                {!betweenRounds && !dealerTurn ? (
                  <Text style={styles.muted}>
                    {translate(locale, 'blackjack.dealer.waitingPlayers')}
                  </Text>
                ) : null}
              </>
            ) : (
              <>
                {betweenRounds ? (
                  <>
                    <Text style={styles.label}>
                      {translate(locale, 'blackjack.hands.selectLabel')}
                    </Text>
                    <View style={styles.chipRow}>
                      {handOptions.map((hands) => {
                        const isSelected = hands === currentUserSelection;
                        return (
                          <Pressable
                            key={hands}
                            accessibilityRole="button"
                            accessibilityState={{ selected: isSelected }}
                            disabled={!canSetHands}
                            onPress={() => chooseHands(hands)}
                            style={({ pressed }) => [
                              styles.chip,
                              isSelected ? styles.chipSelected : null,
                              pressed && canSetHands ? styles.chipPressed : null,
                              !canSetHands ? styles.chipDisabled : null,
                            ]}
                          >
                            <Text
                              style={[
                                styles.chipLabel,
                                isSelected ? styles.chipLabelSelected : null,
                              ]}
                            >
                              {hands === 0
                                ? translate(locale, 'blackjack.hands.skip')
                                : String(hands)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View style={styles.actionRow}>
                      <ActionButton
                        label={translate(
                          locale,
                          currentUserReady ? 'blackjack.ready.unmark' : 'blackjack.ready.mark',
                        )}
                        onPress={toggleReady}
                        disabled={!canSetReady}
                        variant={currentUserReady ? 'secondary' : 'primary'}
                      />
                    </View>
                  </>
                ) : null}

                {dealerTurn ? (
                  <Text style={styles.muted}>
                    {translate(locale, 'blackjack.dealer.waitingForDealer')}
                  </Text>
                ) : null}

                {!betweenRounds && !dealerTurn ? (
                  <View style={styles.actionRow}>
                    <ActionButton
                      label={translate(locale, 'blackjack.action.hit')}
                      onPress={() => sendAction('hit')}
                      disabled={!isMyTurn}
                    />
                    <ActionButton
                      label={translate(locale, 'blackjack.action.stand')}
                      onPress={() => sendAction('stand')}
                      disabled={!isMyTurn}
                    />
                    <ActionButton
                      label={translate(locale, 'blackjack.action.double')}
                      onPress={() => sendAction('double')}
                      disabled={!canDouble}
                    />
                    <ActionButton
                      label={translate(locale, 'blackjack.action.split')}
                      onPress={() => sendAction('split')}
                      disabled={!canSplit}
                    />
                  </View>
                ) : null}
              </>
            )}

            {isSittingOut ? (
              <Text style={styles.notice}>{translate(locale, 'blackjack.sittingOut')}</Text>
            ) : isSpectator ? (
              <Text style={styles.notice}>{translate(locale, 'blackjack.spectator')}</Text>
            ) : null}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{translate(locale, 'room.membersTitle')}</Text>
            <View style={styles.card}>
              {room.members.map((member, index) => (
                <ParticipantRow
                  key={member.user.id}
                  locale={locale}
                  member={member}
                  game={game}
                  dealerPlayerId={dealerPlayer?.userId ?? null}
                  dealerScore={dealerPlayer?.score ?? 0}
                  currentUserId={currentUserId}
                  isOnline={onlineUsers.has(member.user.id)}
                  presenceKnown={presenceKnown}
                  score={scoreByUser.get(member.user.id) ?? 0}
                  isFirst={index === 0}
                />
              ))}
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              {translate(locale, 'blackjack.scoreboard.title')}
            </Text>
            {playingScoreboard.length === 0 ? (
              <Text style={styles.muted}>{translate(locale, 'blackjack.scoreboard.empty')}</Text>
            ) : (
              <View style={styles.card}>
                {playingScoreboard.map((entry, index) => (
                  <View
                    key={entry.userId}
                    style={[styles.scoreRow, index > 0 ? styles.rowDivider : null]}
                  >
                    <Text style={styles.scoreName} numberOfLines={1}>
                      {entry.name}
                    </Text>
                    <Text style={styles.scoreValue}>{formatSigned(entry.score)}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>

          <View style={styles.rulesCard}>
            <Text style={styles.rulesText}>
              {translate(locale, 'blackjack.rules', {
                bet: game.rules.bet,
                standsOn: game.rules.dealerStandsOn,
                numerator: game.rules.blackjackPayout.numerator,
                denominator: game.rules.blackjackPayout.denominator,
              })}
            </Text>
            <Text style={styles.rulesText}>
              {translate(locale, 'blackjack.limits', {
                players: game.rules.maxPlayers,
                hands: game.rules.maxHandsPerTable,
              })}
            </Text>
          </View>
        </>
      )}
    </ScrollView>
  );
}

interface PlayerBlockProps {
  readonly locale: Locale;
  readonly player: PlayerState;
  readonly currentUserId: string;
  readonly activeHandIndex: number | null;
}

/** One player seat with all hands and their public per-hand values. */
function PlayerBlock({ locale, player, currentUserId, activeHandIndex }: PlayerBlockProps) {
  return (
    <View style={styles.playerCard}>
      <View style={styles.playerHeader}>
        <Text style={styles.playerName} numberOfLines={1}>
          {player.name}
        </Text>
        {player.userId === currentUserId ? (
          <Badge label={translate(locale, 'room.member.you')} tone="gray" />
        ) : null}
      </View>

      {player.hands.map((hand, handIndex) => {
        const firstCard = hand.cards[0];
        const handKey =
          firstCard === undefined
            ? `${player.userId}-${hand.total}`
            : `${player.userId}-${firstCard.suit}-${firstCard.rank}`;
        return (
          <HandBlock
            key={handKey}
            locale={locale}
            hand={hand}
            playerName={player.name}
            handIndex={handIndex}
            handCount={player.hands.length}
            isActive={activeHandIndex === handIndex}
          />
        );
      })}
    </View>
  );
}

interface HandBlockProps {
  readonly locale: Locale;
  readonly hand: HandState;
  readonly playerName: string;
  readonly handIndex: number;
  readonly handCount: number;
  readonly isActive: boolean;
}

/** One hand: total, cards, bet, status, outcome and score delta. */
function HandBlock({ locale, hand, playerName, handIndex, handCount, isActive }: HandBlockProps) {
  const cardsLabel =
    handCount > 1
      ? translate(locale, 'blackjack.cards.playerHand', {
          name: playerName,
          index: handIndex + 1,
        })
      : translate(locale, 'blackjack.cards.player', { name: playerName });

  return (
    <View style={[styles.handCard, isActive ? styles.handActive : null]}>
      <View style={styles.handHeader}>
        <Text style={styles.handTotal}>
          {translate(locale, 'blackjack.total', { total: hand.total })}
        </Text>
        <View style={styles.badgeRow}>
          {isActive ? <Badge label={translate(locale, 'blackjack.turn')} tone="blue" /> : null}
          {hand.outcome !== null ? (
            <Badge
              label={translate(locale, OUTCOME_LABEL_KEYS[hand.outcome])}
              tone={OUTCOME_TONES[hand.outcome]}
            />
          ) : null}
          <Badge
            label={translate(locale, PLAYER_STATUS_LABEL_KEYS[hand.status])}
            tone={STATUS_TONES[hand.status]}
          />
        </View>
      </View>

      <CardRow
        cards={hand.cards}
        label={cardsLabel}
        hiddenLabel={translate(locale, 'blackjack.card.back')}
        highlighted={isActive}
      />

      <View style={styles.handMeta}>
        <Text style={styles.muted}>{translate(locale, 'blackjack.bet', { bet: hand.bet })}</Text>
        <Text style={styles.muted}>
          {translate(locale, 'blackjack.net', { net: formatSigned(hand.net) })}
        </Text>
      </View>
    </View>
  );
}

interface ParticipantRowProps {
  readonly locale: Locale;
  readonly member: RoomMember;
  readonly game: GameView;
  readonly dealerPlayerId: string | null;
  readonly dealerScore: number;
  readonly currentUserId: string;
  readonly isOnline: boolean;
  readonly presenceKnown: boolean;
  readonly score: number;
  readonly isFirst: boolean;
}

/** One live room member with presence, readiness, hands selection and score. */
function ParticipantRow({
  locale,
  member,
  game,
  dealerPlayerId,
  dealerScore,
  currentUserId,
  isOnline,
  presenceKnown,
  score,
  isFirst,
}: ParticipantRowProps) {
  const isDealer = member.user.id === dealerPlayerId;
  const isReady = game.readyUserIds.includes(member.user.id);
  const selection =
    game.handSelections.find((entry) => entry.userId === member.user.id)?.hands ?? 1;
  const memberScore = isDealer ? dealerScore : score;

  return (
    <View style={[styles.participantRow, isFirst ? null : styles.rowDivider]}>
      <View style={styles.participantMain}>
        {presenceKnown ? (
          <PresenceDot
            online={isOnline}
            label={translate(locale, isOnline ? 'room.members.online' : 'room.members.offline')}
          />
        ) : null}
        <Text style={styles.participantName} numberOfLines={1}>
          {member.user.name}
        </Text>
        {isDealer ? (
          <Badge label={translate(locale, 'blackjack.ready.dealer')} tone="blue" />
        ) : null}
        {member.user.id === currentUserId ? (
          <Badge label={translate(locale, 'room.member.you')} tone="gray" />
        ) : null}
        <Text style={styles.participantScore}>{formatSigned(memberScore)}</Text>
      </View>

      <View style={styles.participantMeta}>
        {isDealer ? (
          <Text style={styles.muted}>—</Text>
        ) : (
          <>
            <Badge
              label={translate(
                locale,
                isReady ? 'blackjack.ready.badge.ready' : 'blackjack.ready.badge.notReady',
              )}
              tone={isReady ? 'green' : 'gray'}
            />
            <Text style={styles.muted}>
              {selection === 0
                ? translate(locale, 'blackjack.hands.skip')
                : translate(locale, 'blackjack.hands.count', { hands: selection })}
            </Text>
          </>
        )}
      </View>
    </View>
  );
}

type BadgeTone = 'gray' | 'blue' | 'green' | 'red' | 'yellow';

const BADGE_COLORS: Record<BadgeTone, { readonly background: string; readonly text: string }> = {
  gray: { background: '#ececf1', text: '#444' },
  blue: { background: '#e0ecff', text: '#1d4ed8' },
  green: { background: '#dcfce7', text: '#15803d' },
  red: { background: '#fdecea', text: '#b3261e' },
  yellow: { background: '#fef3c7', text: '#92400e' },
};

interface BadgeProps {
  readonly label: string;
  readonly tone: BadgeTone;
}

function Badge({ label, tone }: BadgeProps) {
  const colors = BADGE_COLORS[tone];
  return (
    <View style={[styles.badge, { backgroundColor: colors.background }]}>
      <Text style={[styles.badgeText, { color: colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

interface ActionButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly variant?: 'primary' | 'secondary';
}

function ActionButton({
  label,
  onPress,
  disabled = false,
  variant = 'secondary',
}: ActionButtonProps) {
  const isPrimary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        isPrimary ? styles.buttonPrimary : styles.buttonSecondary,
        disabled ? styles.buttonDisabled : null,
        pressed && !disabled ? styles.buttonPressed : null,
      ]}
    >
      <Text style={[styles.buttonLabel, isPrimary ? styles.buttonLabelPrimary : null]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Non-dealer room members who are connected and therefore count towards the hand limit. */
function countLivePlayers(
  members: readonly RoomMember[],
  onlineUsers: ReadonlySet<string>,
  presenceKnown: boolean,
  dealerUserId: string | null,
  currentUserId: string,
): number {
  return members.filter(
    (member) =>
      member.user.id !== dealerUserId &&
      (member.user.id === currentUserId || !presenceKnown || onlineUsers.has(member.user.id)),
  ).length;
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 48,
    paddingBottom: 32,
    backgroundColor: '#fff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 8,
  },
  backPressed: {
    opacity: 0.6,
  },
  backLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#2563eb',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#111',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 16,
  },
  connectionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 13,
    color: '#555',
  },
  errorCard: {
    borderWidth: 1,
    borderColor: '#e3b4b4',
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
    backgroundColor: '#fdecea',
    gap: 8,
  },
  errorText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#b3261e',
  },
  dismissPressed: {
    opacity: 0.6,
  },
  dismissLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#b3261e',
  },
  loadingCard: {
    borderWidth: 1,
    borderColor: '#e0e0e5',
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fafafa',
  },
  section: {
    marginBottom: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111',
    marginBottom: 10,
  },
  sectionMeta: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: 12,
    color: '#666',
    marginBottom: 10,
  },
  muted: {
    fontSize: 13,
    lineHeight: 19,
    color: '#666',
  },
  inlineError: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 19,
    color: '#b3261e',
  },
  dealerLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  dealerName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111',
  },
  label: {
    marginTop: 12,
    marginBottom: 6,
    fontSize: 13,
    fontWeight: '600',
    color: '#333',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#d0d0d7',
    backgroundColor: '#fafafa',
  },
  chipSelected: {
    borderColor: '#2563eb',
    backgroundColor: '#eef4ff',
  },
  chipPressed: {
    opacity: 0.7,
  },
  chipDisabled: {
    opacity: 0.5,
  },
  chipLabel: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#444',
  },
  chipLabelSelected: {
    color: '#1d4ed8',
  },
  playerCard: {
    borderWidth: 1,
    borderColor: '#e0e0e5',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    backgroundColor: '#fafafa',
    gap: 8,
  },
  playerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  playerName: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '700',
    color: '#111',
  },
  handCard: {
    borderWidth: 1,
    borderColor: '#e0e0e5',
    borderRadius: 10,
    padding: 10,
    backgroundColor: '#fff',
    gap: 6,
  },
  handActive: {
    borderColor: '#2563eb',
    backgroundColor: '#f7faff',
  },
  handHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  handTotal: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  handMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  badge: {
    maxWidth: 180,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  button: {
    minHeight: 44,
    minWidth: 92,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  buttonPrimary: {
    borderColor: '#2563eb',
    backgroundColor: '#2563eb',
  },
  buttonSecondary: {
    borderColor: '#d0d0d7',
    backgroundColor: '#fff',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonPressed: {
    opacity: 0.75,
  },
  buttonLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2563eb',
  },
  buttonLabelPrimary: {
    color: '#fff',
  },
  hint: {
    marginTop: 8,
    fontSize: 13,
    lineHeight: 19,
    color: '#555',
  },
  notice: {
    marginTop: 10,
    fontSize: 13,
    lineHeight: 19,
    color: '#1d4ed8',
  },
  card: {
    borderWidth: 1,
    borderColor: '#e0e0e5',
    borderRadius: 12,
    backgroundColor: '#fafafa',
  },
  participantRow: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 6,
  },
  participantMain: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  participantName: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#111',
  },
  participantScore: {
    marginLeft: 'auto',
    fontSize: 14,
    fontWeight: '700',
    color: '#111',
  },
  participantMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: '#e0e0e5',
  },
  scoreName: {
    flexShrink: 1,
    fontSize: 14,
    color: '#111',
  },
  scoreValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111',
  },
  rulesCard: {
    borderWidth: 1,
    borderColor: '#e0e0e5',
    borderRadius: 12,
    padding: 12,
    gap: 6,
    backgroundColor: '#fafafa',
  },
  rulesText: {
    fontSize: 13,
    lineHeight: 19,
    color: '#555',
  },
});
