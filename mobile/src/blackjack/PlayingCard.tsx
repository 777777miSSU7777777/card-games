import { StyleSheet, Text, View } from 'react-native';
import type { Card } from '../api/blackjack-api';
import { RED_SUITS, SUIT_SYMBOLS } from './blackjack-labels';

export interface CardRowProps {
  readonly cards: readonly Card[];
  /** Localized accessible name of the row, read before every card. */
  readonly label: string;
  /** Localized accessible name of a face-down card. */
  readonly hiddenLabel: string;
  /** Renders one face-down card after the visible cards. */
  readonly hidden?: boolean;
  readonly highlighted?: boolean;
}

/** A row of playing cards with an optional face-down hole card. */
export function CardRow({
  cards,
  label,
  hiddenLabel,
  hidden = false,
  highlighted = false,
}: CardRowProps) {
  return (
    <View style={[styles.row, highlighted ? styles.rowHighlighted : null]}>
      {cards.map((card) => (
        <PlayingCard key={`${card.suit}-${card.rank}`} card={card} rowLabel={label} />
      ))}
      {hidden ? (
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`${label}: ${hiddenLabel}`}
          style={[styles.card, styles.faceDown]}
        >
          <Text style={styles.faceDownMark}>?</Text>
        </View>
      ) : null}
    </View>
  );
}

interface PlayingCardProps {
  readonly card: Card;
  readonly rowLabel: string;
}

/** One public card. */
function PlayingCard({ card, rowLabel }: PlayingCardProps) {
  const symbol = SUIT_SYMBOLS[card.suit];
  const isRed = RED_SUITS.has(card.suit);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${rowLabel}: ${card.rank} ${symbol}`}
      style={[styles.card, isRed ? styles.cardRed : null]}
    >
      <Text style={[styles.rank, isRed ? styles.redText : null]}>{card.rank}</Text>
      <Text style={[styles.suit, isRed ? styles.redText : null]}>{symbol}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderRadius: 10,
  },
  rowHighlighted: {
    backgroundColor: '#eef4ff',
    borderWidth: 1,
    borderColor: '#2563eb',
  },
  card: {
    width: 44,
    height: 62,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#c7c7d1',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  cardRed: {
    borderColor: '#e3b4b4',
  },
  rank: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111',
  },
  suit: {
    fontSize: 18,
    color: '#111',
  },
  redText: {
    color: '#b3261e',
  },
  faceDown: {
    backgroundColor: '#1e3a8a',
    borderColor: '#1e3a8a',
  },
  faceDownMark: {
    fontSize: 20,
    fontWeight: '700',
    color: '#dbeafe',
  },
});
