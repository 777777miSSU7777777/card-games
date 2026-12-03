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
import { TABLE_COLORS } from './table-theme';

const CONNECTION_COLORS: Record<BlackjackConnectionStatus, string> = {
  idle: '#9ca3af',
  connecting: '#4dabf7',
  open: '#51cf66',
  reconnecting: '#fcc419',
  closed: '#ff6b6b',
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
 *
 * Presentation follows the web felt (`web/src/blackjack`): a green carpet inside a wooden
 * rail, dealer on top, the seats below the divider and the action bar underneath them.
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

  const actionBar = (
    <View style={styles.actionBar}>
      <View style={styles.actionHead}>
        <Text style={styles.actionTitle}>{translate(locale, 'blackjack.actions')}</Text>
      </View>

      <View style={styles.actionButtons}>
        {isDealerPlayer ? (
          <ActionButton
            label={translate(locale, 'blackjack.action.startRound')}
            onPress={() => send({ event: 'start_round', data: {} })}
            disabled={!canStartRound}
            tone="blue"
            filled
          />
        ) : null}

        {dealerTurn ? (
          isDealerPlayer ? (
            <>
              <Text style={styles.actionHint}>
                {translate(locale, 'blackjack.dealer.soft17Hint')}
              </Text>
              <ActionButton
                label={translate(locale, 'blackjack.action.dealerHit')}
                onPress={() => sendDealerAction('dealer_hit')}
                disabled={!canDealerHit}
              />
              <ActionButton
                label={translate(locale, 'blackjack.action.dealerStand')}
                onPress={() => sendDealerAction('dealer_stand')}
                disabled={!isDealerDecision}
                tone="gray"
              />
            </>
          ) : (
            <Text style={styles.actionHint}>
              {translate(locale, 'blackjack.dealer.waitingForDealer')}
            </Text>
          )
        ) : isDealerPlayer ? (
          !betweenRounds ? (
            <Text style={styles.actionHint}>
              {translate(locale, 'blackjack.dealer.waitingPlayers')}
            </Text>
          ) : null
        ) : (
          <>
            <ActionButton
              label={translate(locale, 'blackjack.action.hit')}
              onPress={() => sendAction('hit')}
              disabled={!isMyTurn}
            />
            <ActionButton
              label={translate(locale, 'blackjack.action.stand')}
              onPress={() => sendAction('stand')}
              disabled={!isMyTurn}
              tone="gray"
            />
            <ActionButton
              label={translate(locale, 'blackjack.action.double')}
              onPress={() => sendAction('double')}
              disabled={!canDouble}
              tone="yellow"
            />
            <ActionButton
              label={translate(locale, 'blackjack.action.split')}
              onPress={() => sendAction('split')}
              disabled={!canSplit}
              tone="grape"
            />
          </>
        )}
      </View>

      {canSetHands || canSetReady ? (
        <View style={styles.readyControls}>
          <Text style={styles.readyLabel}>{translate(locale, 'blackjack.hands.selectLabel')}</Text>
          <View style={styles.handsChips}>
            {handOptions.map((hands) => {
              const isSelected = hands === currentUserSelection;
              return (
                <Pressable
                  key={hands}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected, disabled: !canSetHands }}
                  disabled={!canSetHands}
                  onPress={() => chooseHands(hands)}
                  style={({ pressed }) => [
                    styles.handsChip,
                    isSelected ? styles.handsChipSelected : null,
                    pressed && canSetHands ? styles.handsChipPressed : null,
                    !canSetHands ? styles.chipDisabled : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.handsChipLabel,
                      isSelected ? styles.handsChipLabelSelected : null,
                    ]}
                  >
                    {hands === 0 ? translate(locale, 'blackjack.hands.skip') : String(hands)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {canSetReady ? (
            <ActionButton
              label={translate(
                locale,
                currentUserReady ? 'blackjack.ready.unmark' : 'blackjack.ready.mark',
              )}
              onPress={toggleReady}
              disabled={!canSetReady}
              tone={currentUserReady ? 'gray' : 'green'}
              filled={!currentUserReady}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.topBar}>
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

      <View style={styles.felt}>
        <View pointerEvents="none" style={styles.feltRail} />
        <View pointerEvents="none" style={styles.feltGlow} />

        <View style={styles.feltHeader}>
          {game !== null ? (
            <DealerInfo
              locale={locale}
              dealer={game.dealer}
              hasCards={dealerHasCards}
              dealerPlayer={dealerPlayer}
              members={room.members}
              onlineUserIds={onlineUserIds}
              presenceKnown={presenceKnown}
              isOwner={isOwner}
              isCurrentUserDealer={isDealerPlayer}
              dealerIsMember={dealerIsMember}
              canSelectDealer={canSelectDealer}
              onSelectDealer={selectDealer}
            />
          ) : null}
          <TableStatus
            locale={locale}
            connection={connection}
            phase={phase}
            round={game?.round ?? 0}
          />
        </View>

        {game === null ? (
          <View style={styles.loadingCard}>
            {connection === 'closed' ? (
              <Text style={styles.muted}>{translate(locale, 'blackjack.unavailable')}</Text>
            ) : (
              <>
                <ActivityIndicator size="small" color={TABLE_COLORS.gold} />
                <Text style={styles.muted}>{translate(locale, 'blackjack.waiting')}</Text>
              </>
            )}
          </View>
        ) : (
          <>
            <DealerCards locale={locale} dealer={game.dealer} hasCards={dealerHasCards} />

            <TableDivider locale={locale} />

            <PlayersBlock
              locale={locale}
              game={game}
              currentUserId={currentUserId}
              handLimit={handLimit}
            />

            <MyHandPeek
              locale={locale}
              player={currentPlayer}
              activeHandIndex={myActiveHandIndex}
            />

            {actionBar}

            {isSittingOut ? (
              <Notice text={translate(locale, 'blackjack.sittingOut')} tone="gold" />
            ) : isSpectator ? (
              <Notice text={translate(locale, 'blackjack.spectator')} tone="blue" />
            ) : null}
          </>
        )}
      </View>

      {game !== null ? (
        <>
          <ParticipantsPanel
            locale={locale}
            members={room.members}
            onlineUserIds={onlineUserIds}
            presenceKnown={presenceKnown}
            dealerPlayer={dealerPlayer}
            readyUserIds={game.readyUserIds}
            handSelections={game.handSelections}
            scoreByUser={scoreByUser}
            currentUserId={currentUserId}
          />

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
      ) : null}
    </ScrollView>
  );
}

interface TableStatusProps {
  readonly locale: Locale;
  readonly connection: BlackjackConnectionStatus;
  readonly phase: Phase;
  readonly round: number;
}

/** Live connection, phase and round, printed on the felt next to the dealer. */
function TableStatus({ locale, connection, phase, round }: TableStatusProps) {
  return (
    <View style={styles.statusBlock}>
      <View style={styles.statusLine}>
        <View style={[styles.connectionDot, { backgroundColor: CONNECTION_COLORS[connection] }]} />
        <Text style={styles.statusText}>
          {translate(locale, CONNECTION_LABEL_KEYS[connection])}
        </Text>
        <Text style={styles.statusSep}>·</Text>
        <Text style={styles.statusText}>{translate(locale, PHASE_LABEL_KEYS[phase])}</Text>
        {round > 0 ? (
          <>
            <Text style={styles.statusSep}>·</Text>
            <Text style={styles.statusText}>{translate(locale, 'blackjack.round', { round })}</Text>
          </>
        ) : null}
      </View>
    </View>
  );
}

interface DealerInfoProps {
  readonly locale: Locale;
  readonly dealer: GameView['dealer'];
  readonly hasCards: boolean;
  readonly dealerPlayer: GameView['dealerPlayer'];
  readonly members: readonly RoomMember[];
  readonly onlineUserIds: readonly string[];
  readonly presenceKnown: boolean;
  readonly isOwner: boolean;
  readonly isCurrentUserDealer: boolean;
  readonly dealerIsMember: boolean;
  readonly canSelectDealer: boolean;
  readonly onSelectDealer: (userId: string) => void;
}

/** Dealer name, hand total, bank and (for the owner) the member picker. */
function DealerInfo({
  locale,
  dealer,
  hasCards,
  dealerPlayer,
  members,
  onlineUserIds,
  presenceKnown,
  isOwner,
  isCurrentUserDealer,
  dealerIsMember,
  canSelectDealer,
  onSelectDealer,
}: DealerInfoProps) {
  const online = new Set(onlineUserIds);
  const bankScore = dealerPlayer?.score ?? 0;
  const bankTone =
    bankScore > 0 ? styles.bankPositive : bankScore < 0 ? styles.bankNegative : styles.bankNeutral;

  return (
    <View style={styles.dealerInfo}>
      <View style={styles.eyebrowRow}>
        <Text style={styles.eyebrow}>{translate(locale, 'blackjack.dealer.title')}</Text>
        {hasCards ? (
          <Text style={styles.dealerTotal}>
            {dealer.hidden
              ? translate(locale, 'blackjack.dealer.visibleTotal', { total: dealer.total })
              : translate(locale, 'blackjack.total', { total: dealer.total })}
          </Text>
        ) : null}
      </View>

      {canSelectDealer ? (
        <View style={styles.chipRow}>
          {members.map((member) => {
            const isSelected = member.user.id === dealerPlayer?.userId;
            const isOnline = online.has(member.user.id);
            return (
              <Pressable
                key={member.user.id}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                onPress={() => onSelectDealer(member.user.id)}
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
          {dealerPlayer !== null && !dealerIsMember ? (
            <View style={[styles.chip, styles.chipMissing]}>
              <Text style={styles.chipLabel} numberOfLines={1}>
                {dealerPlayer.name}
              </Text>
            </View>
          ) : null}
        </View>
      ) : (
        <Text style={dealerPlayer === null ? styles.muted : styles.dealerName}>
          {dealerPlayer === null
            ? translate(locale, 'blackjack.dealer.notSelected')
            : dealerPlayer.name}
        </Text>
      )}

      {dealerPlayer !== null ? (
        <View style={styles.bankRow}>
          <Text style={[styles.bankText, bankTone]}>
            {translate(locale, 'blackjack.dealer.bank', {
              bank: formatSigned(dealerPlayer.score),
            })}
          </Text>
          {isCurrentUserDealer ? (
            <Badge label={translate(locale, 'blackjack.dealer.currentUser')} tone="blue" />
          ) : null}
        </View>
      ) : isOwner ? (
        <Text style={styles.muted}>{translate(locale, 'blackjack.dealer.hint')}</Text>
      ) : null}

      {dealerPlayer !== null && !dealerIsMember ? (
        <Text style={styles.inlineError}>
          {translate(
            locale,
            isOwner ? 'blackjack.dealer.missingOwnerHint' : 'blackjack.dealer.missing',
          )}
        </Text>
      ) : null}
    </View>
  );
}

interface DealerCardsProps {
  readonly locale: Locale;
  readonly dealer: GameView['dealer'];
  readonly hasCards: boolean;
}

/** Dealer hand centered below the felt header. */
function DealerCards({ locale, dealer, hasCards }: DealerCardsProps) {
  return (
    <View style={styles.dealerCards}>
      {hasCards ? (
        <CardRow
          cards={dealer.cards}
          hidden={dealer.hidden}
          label={translate(locale, 'blackjack.cards.dealer')}
          hiddenLabel={translate(locale, 'blackjack.card.back')}
          variant="dealer"
        />
      ) : (
        <Text style={styles.muted}>{translate(locale, 'blackjack.dealer.empty')}</Text>
      )}
    </View>
  );
}

/** Printed divider between the dealer and the player seats. */
function TableDivider({ locale }: { readonly locale: Locale }) {
  return (
    <View style={styles.divider}>
      <View style={styles.dividerLine} />
      <Text style={styles.dividerMark}>{translate(locale, 'blackjack.title').toUpperCase()}</Text>
      <View style={styles.dividerLine} />
    </View>
  );
}

interface PlayersBlockProps {
  readonly locale: Locale;
  readonly game: GameView;
  readonly currentUserId: string;
  readonly handLimit: number;
}

/** Horizontally scrollable strip of player seats, mirroring the web table. */
function PlayersBlock({ locale, game, currentUserId, handLimit }: PlayersBlockProps) {
  return (
    <View style={styles.playersSection}>
      <View style={styles.sectionHead}>
        <Text style={styles.eyebrow}>{translate(locale, 'blackjack.players.title')}</Text>
        {game.players.length > 0 ? (
          <Text style={styles.muted}>
            {translate(locale, 'blackjack.handLimit', { limit: handLimit })}
          </Text>
        ) : null}
      </View>

      {game.players.length === 0 ? (
        <Text style={styles.muted}>{translate(locale, 'blackjack.lobby.empty')}</Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.seatsRow}
        >
          {game.players.map((player) => (
            <PlayerSeat
              key={player.userId}
              locale={locale}
              player={player}
              isCurrentUser={player.userId === currentUserId}
              activeHandIndex={
                game.currentTurnUserId === player.userId ? game.currentTurnHandIndex : null
              }
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

interface PlayerSeatProps {
  readonly locale: Locale;
  readonly player: PlayerState;
  readonly isCurrentUser: boolean;
  /** Index of the hand that is acting now, or `null` when it is not this player's turn. */
  readonly activeHandIndex: number | null;
}

function PlayerSeat({ locale, player, isCurrentUser, activeHandIndex }: PlayerSeatProps) {
  return (
    <View style={styles.seat}>
      <View style={styles.seatHead}>
        <Text style={styles.seatName} numberOfLines={1}>
          {player.name}
        </Text>
        {isCurrentUser ? <Badge label={translate(locale, 'room.member.you')} tone="gray" /> : null}
      </View>

      {player.hands.map((hand, handIndex) => (
        <HandBlock
          key={handKey(player.userId, hand)}
          locale={locale}
          hand={hand}
          playerName={player.name}
          handIndex={handIndex}
          handCount={player.hands.length}
          isActive={activeHandIndex === handIndex}
        />
      ))}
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

/** One hand: total, cards, bet and net, then the turn/outcome/status chips. */
function HandBlock({ locale, hand, playerName, handIndex, handCount, isActive }: HandBlockProps) {
  const cardsLabel =
    handCount > 1
      ? translate(locale, 'blackjack.cards.playerHand', {
          name: playerName,
          index: handIndex + 1,
        })
      : translate(locale, 'blackjack.cards.player', { name: playerName });

  return (
    <View style={styles.hand}>
      <Text style={styles.handTotal}>{hand.total}</Text>

      <CardRow
        cards={hand.cards}
        label={cardsLabel}
        hiddenLabel={translate(locale, 'blackjack.card.back')}
        highlighted={isActive}
      />

      <View style={styles.handMeta}>
        <Text style={styles.handMetaText}>
          {translate(locale, 'blackjack.bet', { bet: hand.bet })}
        </Text>
        {hand.net !== 0 ? (
          <Text style={styles.handMetaText}>
            {translate(locale, 'blackjack.net', { net: formatSigned(hand.net) })}
          </Text>
        ) : null}
      </View>

      <View style={styles.handChips}>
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
  );
}

interface MyHandPeekProps {
  readonly locale: Locale;
  readonly player: PlayerState | null;
  readonly activeHandIndex: number | null;
}

/**
 * Cards-only duplicate of the current player's hands above the action bar.
 *
 * It repeats what the seats already announce, so it is hidden from screen readers.
 */
function MyHandPeek({ locale, player, activeHandIndex }: MyHandPeekProps) {
  if (player === null || player.hands.length === 0) {
    return null;
  }

  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.myHand}
    >
      {player.hands.map((hand, handIndex) => (
        <CardRow
          key={handKey(player.userId, hand)}
          cards={hand.cards}
          label={translate(locale, 'blackjack.cards.player', { name: player.name })}
          hiddenLabel={translate(locale, 'blackjack.card.back')}
          variant="peek"
          highlighted={activeHandIndex === handIndex}
        />
      ))}
    </View>
  );
}

interface ParticipantsPanelProps {
  readonly locale: Locale;
  readonly members: readonly RoomMember[];
  readonly onlineUserIds: readonly string[];
  readonly presenceKnown: boolean;
  readonly dealerPlayer: GameView['dealerPlayer'];
  readonly readyUserIds: readonly string[];
  readonly handSelections: GameView['handSelections'];
  readonly scoreByUser: ReadonlyMap<string, number>;
  readonly currentUserId: string;
}

/** Room members with presence, dealer/you badges, score, readiness and hand selection. */
function ParticipantsPanel({
  locale,
  members,
  onlineUserIds,
  presenceKnown,
  dealerPlayer,
  readyUserIds,
  handSelections,
  scoreByUser,
  currentUserId,
}: ParticipantsPanelProps) {
  const online = new Set(onlineUserIds);
  const ready = new Set(readyUserIds);

  return (
    <View style={styles.participants}>
      <Text style={styles.eyebrow}>{translate(locale, 'room.membersTitle')}</Text>

      {members.map((member, index) => {
        const isDealer = member.user.id === dealerPlayer?.userId;
        const isCurrent = member.user.id === currentUserId;
        const isOnline = online.has(member.user.id);
        const isReady = ready.has(member.user.id);
        const selection =
          handSelections.find((entry) => entry.userId === member.user.id)?.hands ?? 1;
        const score = isDealer
          ? (dealerPlayer?.score ?? 0)
          : (scoreByUser.get(member.user.id) ?? 0);

        return (
          <View
            key={member.user.id}
            style={[styles.participantRow, index > 0 ? styles.participantDivider : null]}
          >
            <View style={styles.participantMain}>
              {presenceKnown ? (
                <PresenceDot
                  online={isOnline}
                  label={translate(
                    locale,
                    isOnline ? 'room.members.online' : 'room.members.offline',
                  )}
                />
              ) : null}
              <Text style={styles.participantName} numberOfLines={1}>
                {member.user.name}
              </Text>
              {isDealer ? (
                <Badge label={translate(locale, 'blackjack.ready.dealer')} tone="blue" />
              ) : null}
              {isCurrent ? (
                <Badge label={translate(locale, 'room.member.you')} tone="gray" />
              ) : null}
              <Text
                style={[
                  styles.participantScore,
                  score > 0
                    ? styles.participantScorePositive
                    : score < 0
                      ? styles.participantScoreNegative
                      : null,
                ]}
              >
                {formatSigned(score)}
              </Text>
            </View>

            <View style={styles.participantMeta}>
              {isDealer ? (
                <Text style={styles.participantReadyText}>—</Text>
              ) : (
                <>
                  <Badge
                    label={translate(
                      locale,
                      isReady ? 'blackjack.ready.badge.ready' : 'blackjack.ready.badge.notReady',
                    )}
                    tone={isReady ? 'green' : 'gray'}
                  />
                  <Text style={styles.participantReadyText}>
                    {selection === 0
                      ? translate(locale, 'blackjack.hands.skip')
                      : translate(locale, 'blackjack.hands.count', { hands: selection })}
                  </Text>
                </>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

interface NoticeProps {
  readonly text: string;
  readonly tone: 'gold' | 'blue';
}

/** Spectator / sitting-out note at the bottom of the felt. */
function Notice({ text, tone }: NoticeProps) {
  return (
    <View style={[styles.notice, tone === 'gold' ? styles.noticeGold : styles.noticeBlue]}>
      <Text style={styles.noticeText}>{text}</Text>
    </View>
  );
}

type BadgeTone = 'gray' | 'blue' | 'green' | 'red' | 'yellow';

const BADGE_COLORS: Record<BadgeTone, { readonly background: string; readonly text: string }> = {
  gray: { background: 'rgba(233, 247, 239, 0.18)', text: '#e9f7ef' },
  blue: { background: 'rgba(77, 171, 247, 0.22)', text: '#d0ebff' },
  green: { background: 'rgba(81, 207, 102, 0.22)', text: '#b2f2bb' },
  red: { background: 'rgba(255, 107, 107, 0.22)', text: '#ffc9c9' },
  yellow: { background: 'rgba(252, 196, 25, 0.22)', text: '#ffe8a3' },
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

type ActionTone = 'blue' | 'gray' | 'green' | 'yellow' | 'grape';

interface ActionToneStyle {
  readonly border: string;
  readonly background: string;
  readonly text: string;
  readonly solid: string;
  readonly solidText: string;
}

const ACTION_TONES: Record<ActionTone, ActionToneStyle> = {
  blue: {
    border: '#4dabf7',
    background: 'rgba(77, 171, 247, 0.16)',
    text: '#d0ebff',
    solid: '#1971c2',
    solidText: '#ffffff',
  },
  gray: {
    border: 'rgba(233, 247, 239, 0.3)',
    background: 'rgba(255, 255, 255, 0.08)',
    text: '#e9f7ef',
    solid: '#495057',
    solidText: '#ffffff',
  },
  green: {
    border: '#51cf66',
    background: 'rgba(81, 207, 102, 0.16)',
    text: '#b2f2bb',
    solid: '#2f9e44',
    solidText: '#ffffff',
  },
  yellow: {
    border: '#fcc419',
    background: 'rgba(252, 196, 25, 0.16)',
    text: '#ffe8a3',
    solid: '#e67700',
    solidText: '#ffffff',
  },
  grape: {
    border: '#da77f2',
    background: 'rgba(218, 119, 242, 0.16)',
    text: '#f3d9fb',
    solid: '#9c36b5',
    solidText: '#ffffff',
  },
};

interface ActionButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly tone?: ActionTone;
  /** Filled buttons are used for the primary action (start round / mark ready). */
  readonly filled?: boolean;
}

function ActionButton({
  label,
  onPress,
  disabled = false,
  tone = 'blue',
  filled = false,
}: ActionButtonProps) {
  const palette = ACTION_TONES[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          borderColor: palette.border,
          backgroundColor: filled ? palette.solid : palette.background,
        },
        disabled ? styles.buttonDisabled : null,
        pressed && !disabled ? styles.buttonPressed : null,
      ]}
    >
      <Text style={[styles.buttonLabel, { color: filled ? palette.solidText : palette.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Stable hand key: the first card identifies a hand across updates, so a hit does not remount
 * the cards while a new split hand gets its own key. Duplicate first cards cannot occur because
 * every card of the single deck is unique.
 */
function handKey(playerId: string, hand: HandState): string {
  const firstCard = hand.cards[0];
  return firstCard === undefined
    ? `${playerId}-hand-${hand.total}`
    : `${playerId}-${firstCard.suit}-${firstCard.rank}`;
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
    backgroundColor: '#ffffff',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 12,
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
    color: '#111111',
  },
  errorCard: {
    borderWidth: 1,
    borderColor: '#e3b4b4',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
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
  felt: {
    overflow: 'hidden',
    padding: 16,
    borderWidth: 8,
    borderColor: TABLE_COLORS.wood,
    borderRadius: 26,
    backgroundColor: TABLE_COLORS.felt,
    shadowColor: '#000000',
    shadowOpacity: 0.28,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 14 },
    elevation: 10,
  },
  feltRail: {
    position: 'absolute',
    top: 8,
    right: 8,
    bottom: 8,
    left: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: TABLE_COLORS.goldSoft,
    borderRadius: 16,
  },
  feltGlow: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    height: 120,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  feltHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 6,
  },
  dealerInfo: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 160,
    gap: 6,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  eyebrow: {
    color: 'rgba(244, 224, 168, 0.72)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.6,
    textTransform: 'uppercase',
  },
  dealerTotal: {
    color: TABLE_COLORS.feltMuted,
    fontSize: 12,
  },
  muted: {
    fontSize: 13,
    lineHeight: 19,
    color: TABLE_COLORS.feltMuted,
  },
  dealerName: {
    fontSize: 16,
    fontWeight: '700',
    color: TABLE_COLORS.feltInk,
  },
  bankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  bankText: {
    fontSize: 12,
    fontWeight: '700',
  },
  bankPositive: {
    color: TABLE_COLORS.positive,
  },
  bankNegative: {
    color: TABLE_COLORS.negative,
  },
  bankNeutral: {
    color: 'rgba(233, 247, 239, 0.8)',
  },
  inlineError: {
    fontSize: 12,
    lineHeight: 18,
    color: '#ffa8a8',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: 'rgba(244, 224, 168, 0.28)',
    borderRadius: 17,
    backgroundColor: 'rgba(2, 26, 16, 0.35)',
  },
  chipSelected: {
    borderColor: TABLE_COLORS.gold,
    backgroundColor: 'rgba(244, 224, 168, 0.18)',
  },
  chipMissing: {
    borderStyle: 'dashed',
    opacity: 0.6,
  },
  chipPressed: {
    opacity: 0.7,
  },
  chipDisabled: {
    opacity: 0.45,
  },
  chipLabel: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    color: TABLE_COLORS.feltInk,
  },
  chipLabelSelected: {
    color: TABLE_COLORS.gold,
  },
  statusBlock: {
    marginLeft: 'auto',
    alignItems: 'flex-end',
    gap: 2,
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  connectionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 12,
    color: TABLE_COLORS.feltMuted,
  },
  statusSep: {
    fontSize: 12,
    color: 'rgba(233, 247, 239, 0.45)',
  },
  dealerCards: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 84,
    marginTop: 2,
    marginBottom: 10,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: TABLE_COLORS.line,
  },
  dividerMark: {
    color: 'rgba(244, 224, 168, 0.5)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 3,
  },
  playersSection: {
    marginBottom: 8,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  seatsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: 8,
    minWidth: '100%',
    paddingVertical: 4,
  },
  seat: {
    width: 150,
    alignItems: 'center',
    gap: 8,
  },
  seatHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  seatName: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: TABLE_COLORS.feltInk,
  },
  hand: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 4,
  },
  handTotal: {
    fontSize: 12,
    fontWeight: '700',
    color: TABLE_COLORS.feltInk,
  },
  handMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  handMetaText: {
    fontSize: 10,
    color: TABLE_COLORS.feltMuted,
  },
  handChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 4,
  },
  myHand: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 12,
    marginTop: 10,
    marginBottom: 2,
  },
  actionBar: {
    marginTop: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: TABLE_COLORS.panelBorder,
    borderRadius: 14,
    backgroundColor: TABLE_COLORS.panel,
    gap: 8,
  },
  actionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  actionTitle: {
    color: 'rgba(244, 224, 168, 0.62)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.6,
    textTransform: 'uppercase',
  },
  actionButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginVertical: 2,
  },
  actionHint: {
    width: '100%',
    fontSize: 12,
    lineHeight: 18,
    color: TABLE_COLORS.feltMuted,
    textAlign: 'center',
  },
  readyControls: {
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(244, 224, 168, 0.14)',
  },
  readyLabel: {
    fontSize: 11,
    color: TABLE_COLORS.feltMuted,
  },
  handsChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  handsChip: {
    minWidth: 34,
    minHeight: 34,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: 'rgba(244, 224, 168, 0.28)',
    borderRadius: 17,
    backgroundColor: 'rgba(2, 26, 16, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  handsChipSelected: {
    borderColor: TABLE_COLORS.gold,
    backgroundColor: 'rgba(244, 224, 168, 0.18)',
  },
  handsChipPressed: {
    opacity: 0.7,
  },
  handsChipLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: TABLE_COLORS.feltInk,
  },
  handsChipLabelSelected: {
    color: TABLE_COLORS.gold,
  },
  notice: {
    marginTop: 8,
    padding: 10,
    borderWidth: 1,
    borderRadius: 10,
  },
  noticeGold: {
    borderColor: 'rgba(244, 224, 168, 0.4)',
    backgroundColor: 'rgba(244, 224, 168, 0.1)',
  },
  noticeBlue: {
    borderColor: 'rgba(77, 171, 247, 0.4)',
    backgroundColor: 'rgba(77, 171, 247, 0.12)',
  },
  noticeText: {
    fontSize: 12,
    lineHeight: 18,
    color: TABLE_COLORS.feltInk,
  },
  loadingCard: {
    minHeight: 160,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 40,
  },
  participants: {
    marginTop: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(244, 224, 168, 0.2)',
    borderRadius: 18,
    backgroundColor: TABLE_COLORS.felt,
    gap: 6,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  participantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 8,
  },
  participantDivider: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(244, 224, 168, 0.14)',
  },
  participantMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  participantName: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '600',
    color: TABLE_COLORS.feltInk,
  },
  participantScore: {
    marginLeft: 'auto',
    fontSize: 13,
    fontWeight: '700',
    color: TABLE_COLORS.feltMuted,
  },
  participantScorePositive: {
    color: TABLE_COLORS.positive,
  },
  participantScoreNegative: {
    color: TABLE_COLORS.negative,
  },
  participantMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  participantReadyText: {
    fontSize: 12,
    color: TABLE_COLORS.feltMuted,
  },
  rulesCard: {
    marginTop: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e0e0e5',
    borderRadius: 12,
    backgroundColor: '#fafafa',
    gap: 6,
  },
  rulesText: {
    fontSize: 12,
    lineHeight: 18,
    color: '#555555',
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
  button: {
    minWidth: 84,
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  buttonPressed: {
    opacity: 0.75,
  },
  buttonLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
});
