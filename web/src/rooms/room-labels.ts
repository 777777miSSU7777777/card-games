import type { Game, RoomRole } from '../api/rooms-api.js';
import type { MessageKey } from '../i18n/i18n.js';

/** The only games a room can be created for, in the order they are offered to the user. */
export const ROOM_GAMES = ['blackjack', 'durak', 'texas_holdem'] as const;

const GAME_LABEL_KEYS: Record<Game, MessageKey> = {
  blackjack: 'rooms.game.blackjack',
  durak: 'rooms.game.durak',
  texas_holdem: 'rooms.game.texasHoldem',
};

const ROLE_LABEL_KEYS: Record<RoomRole, MessageKey> = {
  owner: 'rooms.role.owner',
  invited: 'rooms.role.invited',
};

/** Returns true when an arbitrary string is one of the supported game ids. */
export function isGame(value: string): value is Game {
  return (ROOM_GAMES as readonly string[]).includes(value);
}

/** Returns the locale key with the human-readable name of a game. */
export function gameLabelKey(game: Game): MessageKey {
  return GAME_LABEL_KEYS[game];
}

/** Returns the locale key with the human-readable name of a room role. */
export function roleLabelKey(role: RoomRole): MessageKey {
  return ROLE_LABEL_KEYS[role];
}
