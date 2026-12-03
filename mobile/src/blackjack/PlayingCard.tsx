import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import type { Card } from '../api/blackjack-api';
import { RED_SUITS, SUIT_SYMBOLS } from './blackjack-labels';
import { TABLE_COLORS } from './table-theme';

/** Visual size of a card row: dealer and hand peek are larger than the player seats. */
export type CardVariant = 'dealer' | 'player' | 'peek';

export interface CardRowProps {
  readonly cards: readonly Card[];
  /** Localized accessible name of the row, read before every card. */
  readonly label: string;
  /** Localized accessible name of a face-down card. */
  readonly hiddenLabel: string;
  /** Renders one face-down card after the visible cards. */
  readonly hidden?: boolean;
  /** Marks the cards of the hand that is acting now with the gold table glow. */
  readonly highlighted?: boolean;
  readonly variant?: CardVariant;
}

interface CardMetrics {
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly rank: number;
  readonly suit: number;
  readonly center: number;
}

const CARD_METRICS: Record<CardVariant, CardMetrics> = {
  dealer: { width: 58, height: 81, radius: 7, rank: 17, suit: 15, center: 30 },
  peek: { width: 54, height: 76, radius: 7, rank: 16, suit: 14, center: 28 },
  player: { width: 40, height: 56, radius: 5, rank: 12, suit: 11, center: 21 },
};

const ROW_VARIANTS: Record<CardVariant, number> = {
  dealer: 8,
  peek: 8,
  player: 4,
};

const DEAL_STAGGER_MS = 55;
const DEAL_STAGGER_LIMIT = 4;
const DEAL_DURATION_MS = 260;

/** A row of playing cards with an optional face-down hole card. */
export function CardRow({
  cards,
  label,
  hiddenLabel,
  hidden = false,
  highlighted = false,
  variant = 'player',
}: CardRowProps) {
  return (
    <View style={[styles.row, { gap: ROW_VARIANTS[variant] }]}>
      {cards.map((card, index) => (
        <PlayingCard
          key={`${card.suit}-${card.rank}`}
          card={card}
          index={index}
          label={label}
          variant={variant}
          highlighted={highlighted}
        />
      ))}
      {hidden ? (
        <FaceDownCard
          index={cards.length}
          label={`${label}: ${hiddenLabel}`}
          variant={variant}
          highlighted={highlighted}
        />
      ) : null}
    </View>
  );
}

interface PlayingCardProps {
  readonly card: Card;
  readonly index: number;
  readonly label: string;
  readonly variant: CardVariant;
  readonly highlighted: boolean;
}

/** One public card: rank and suit in the corner, the large suit symbol in the center. */
function PlayingCard({ card, index, label, variant, highlighted }: PlayingCardProps) {
  const symbol = SUIT_SYMBOLS[card.suit];
  const isRed = RED_SUITS.has(card.suit);
  const metrics = CARD_METRICS[variant];
  const dealStyle = useDealAnimation(index);

  return (
    <Animated.View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${label}: ${card.rank} ${symbol}`}
      style={[
        styles.card,
        {
          width: metrics.width,
          height: metrics.height,
          borderRadius: metrics.radius,
        },
        isRed ? styles.cardRed : null,
        highlighted ? styles.cardHighlighted : null,
        dealStyle,
      ]}
    >
      <View style={styles.corner}>
        <Text style={[styles.rank, { fontSize: metrics.rank }, isRed ? styles.redText : null]}>
          {card.rank}
        </Text>
        <Text style={[styles.suit, { fontSize: metrics.suit }, isRed ? styles.redText : null]}>
          {symbol}
        </Text>
      </View>
      <Text style={[styles.center, { fontSize: metrics.center }, isRed ? styles.redText : null]}>
        {symbol}
      </Text>
    </Animated.View>
  );
}

interface FaceDownCardProps {
  readonly index: number;
  readonly label: string;
  readonly variant: CardVariant;
  readonly highlighted: boolean;
}

/** The dealer's hidden hole card: a navy back with the printed diamond pattern. */
function FaceDownCard({ index, label, variant, highlighted }: FaceDownCardProps) {
  const metrics = CARD_METRICS[variant];
  const dealStyle = useDealAnimation(index);
  const diamond = Math.round(metrics.width * 0.36);

  return (
    <Animated.View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[
        styles.card,
        styles.faceDown,
        {
          width: metrics.width,
          height: metrics.height,
          borderRadius: metrics.radius,
        },
        highlighted ? styles.cardHighlighted : null,
        dealStyle,
      ]}
    >
      <View style={styles.backInner} />
      <View style={[styles.backDiamond, { width: diamond, height: diamond }]} />
    </Animated.View>
  );
}

/**
 * Deal animation: the card slides in from above with a slight fade. Reduced-motion users get
 * the final state immediately, matching the web table's `prefers-reduced-motion` fallback.
 */
function useDealAnimation(index: number) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;
    const animate = (): void => {
      if (cancelled) {
        return;
      }
      progress.setValue(0);
      Animated.timing(progress, {
        toValue: 1,
        duration: DEAL_DURATION_MS,
        delay: Math.min(index, DEAL_STAGGER_LIMIT) * DEAL_STAGGER_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    };

    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduceMotion) => {
        if (cancelled) {
          return;
        }
        if (reduceMotion) {
          progress.setValue(1);
        } else {
          animate();
        }
      })
      .catch(animate);

    return () => {
      cancelled = true;
      progress.stopAnimation();
    };
  }, [index, progress]);

  return {
    opacity: progress,
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
    ],
  };
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  card: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#dedcd3',
    backgroundColor: '#ffffff',
    shadowColor: '#000000',
    shadowOpacity: 0.28,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  cardRed: {
    borderColor: '#e4c4c2',
  },
  cardHighlighted: {
    borderWidth: 2,
    borderColor: TABLE_COLORS.gold,
    shadowColor: TABLE_COLORS.gold,
    shadowOpacity: 0.9,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
    elevation: 7,
  },
  corner: {
    position: 'absolute',
    top: 4,
    left: 5,
    alignItems: 'center',
  },
  rank: {
    fontWeight: '800',
    color: TABLE_COLORS.cardInk,
  },
  suit: {
    color: TABLE_COLORS.cardInk,
  },
  redText: {
    color: TABLE_COLORS.cardRed,
  },
  center: {
    marginTop: 5,
    color: TABLE_COLORS.cardInk,
    opacity: 0.92,
  },
  faceDown: {
    borderColor: 'rgba(255, 255, 255, 0.8)',
    backgroundColor: TABLE_COLORS.cardBack,
    shadowColor: '#000000',
  },
  backInner: {
    position: 'absolute',
    top: 3,
    right: 3,
    bottom: 3,
    left: 3,
    borderWidth: 1,
    borderColor: TABLE_COLORS.cardBackDeep,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  backDiamond: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    transform: [{ rotate: '45deg' }],
  },
});
