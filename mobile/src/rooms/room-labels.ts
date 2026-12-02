import type { Game, RoomRole } from '../api/rooms-api';
import type { MessageKey } from '../i18n/i18n';

/** Localized label key for every supported game. */
export const GAME_LABEL_KEYS: Record<Game, MessageKey> = {
  blackjack: 'game.blackjack',
  durak: 'game.durak',
  texas_holdem: 'game.texasHoldem',
};

/** Localized label key for every room role. */
export const ROLE_LABEL_KEYS: Record<RoomRole, MessageKey> = {
  owner: 'role.owner',
  invited: 'role.invited',
};
