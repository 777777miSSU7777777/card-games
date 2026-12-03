/**
 * Presentation tokens of the blackjack table.
 *
 * The palette mirrors the web felt (`web/src/blackjack/blackjack-table.css`) so both clients
 * read as the same casino table: green felt inside a wooden rail with gold accents. The mobile
 * app has no theme switcher, so the table keeps these colors in the light app shell, exactly
 * like the web table does under both color schemes.
 */
export const TABLE_COLORS = {
  felt: '#0a5c35',
  feltInk: '#f3fbf6',
  feltMuted: 'rgba(233, 247, 239, 0.66)',
  gold: '#f4e0a8',
  goldSoft: 'rgba(244, 224, 168, 0.55)',
  line: 'rgba(244, 224, 168, 0.22)',
  wood: '#4a2c17',
  panel: 'rgba(2, 26, 16, 0.5)',
  panelBorder: 'rgba(244, 224, 168, 0.18)',
  cardInk: '#1c2520',
  cardRed: '#b3122b',
  cardBack: '#123a6b',
  cardBackDeep: '#0a2342',
  positive: '#8ce99a',
  negative: '#ffa8a8',
} as const;
