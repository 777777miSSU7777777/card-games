import { type ErrorCode, isErrorCode } from '../api/blackjack-api';
import { ApiError, ERR_NETWORK } from '../api/client';
import type { MessageKey } from '../i18n/i18n';

/**
 * Maps a blackjack wire error code to a localized message key.
 *
 * The server `message` is technical English and is never rendered; both the socket and the
 * HTTP snapshot go through this stable code mapping instead.
 */
export function messageKeyForBlackjackError(code: ErrorCode): MessageKey {
  switch (code) {
    case 'ERR_BLACKJACK_NOT_BLACKJACK':
      return 'error.blackjack.notBlackjack';
    case 'ERR_BLACKJACK_WRONG_PHASE':
      return 'error.blackjack.wrongPhase';
    case 'ERR_BLACKJACK_NOT_YOUR_TURN':
      return 'error.blackjack.notYourTurn';
    case 'ERR_BLACKJACK_INVALID_ACTION':
      return 'error.blackjack.invalidAction';
    case 'ERR_BLACKJACK_DOUBLE_NOT_ALLOWED':
      return 'error.blackjack.doubleNotAllowed';
    case 'ERR_BLACKJACK_SPLIT_NOT_ALLOWED':
      return 'error.blackjack.splitNotAllowed';
    case 'ERR_BLACKJACK_HAND_LIMIT_REACHED':
      return 'error.blackjack.handLimitReached';
    case 'ERR_BLACKJACK_DEALER_REQUIRED':
      return 'error.blackjack.dealerRequired';
    case 'ERR_BLACKJACK_DEALER_FORBIDDEN':
      return 'error.blackjack.dealerForbidden';
    case 'ERR_BLACKJACK_INVALID_DEALER':
      return 'error.blackjack.invalidDealer';
    case 'ERR_BLACKJACK_NOT_DEALER':
      return 'error.blackjack.notDealer';
    case 'ERR_BLACKJACK_PLAYERS_NOT_READY':
      return 'error.blackjack.playersNotReady';
    case 'ERR_BLACKJACK_NO_PLAYERS':
      return 'error.blackjack.noPlayers';
    case 'ERR_BLACKJACK_TABLE_FULL':
      return 'error.blackjack.tableFull';
    case 'ERR_BLACKJACK_DECK_EXHAUSTED':
      return 'error.blackjack.deckExhausted';
    case 'ERR_BLACKJACK_UNKNOWN_EVENT':
      return 'error.blackjack.unknownEvent';
    case 'ERR_UNAUTHORIZED':
      return 'error.unauthorized';
    case 'ERR_ROOM_NOT_FOUND':
      return 'error.roomNotFound';
  }
}

/**
 * Maps an unknown thrown value to a localized message key.
 *
 * The API returns technical English messages; users only ever see the resources selected
 * by the stable `code` (or, when a proxy drops the contract, by the HTTP status).
 */
export function messageKeyForError(error: unknown): MessageKey {
  if (!(error instanceof ApiError)) {
    return 'error.unexpected';
  }

  if (error.code !== null && isErrorCode(error.code)) {
    return messageKeyForBlackjackError(error.code);
  }

  switch (error.code) {
    case 'ERR_INVALID_RECOVERY_CODE':
      return 'error.invalidRecoveryCode';
    case 'ERR_UNAUTHORIZED':
      return 'error.unauthorized';
    case 'ERR_INVALID_INVITE_CODE':
      return 'error.invalidInviteCode';
    case 'ERR_ALREADY_MEMBER':
      return 'error.alreadyMember';
    case 'ERR_ROOM_FORBIDDEN':
      return 'error.roomForbidden';
    case 'ERR_OWNER_CANNOT_LEAVE':
      return 'error.ownerCannotLeave';
    case 'ERR_CANNOT_KICK_OWNER':
      return 'error.cannotKickOwner';
    case 'ERR_MEMBER_NOT_FOUND':
      return 'error.memberNotFound';
    case 'ERR_ROOM_NOT_FOUND':
      return 'error.roomNotFound';
    case 'ERR_VALIDATION':
      return 'error.validation';
    case ERR_NETWORK:
      return 'error.network';
  }

  if (error.status === 401) {
    return 'error.unauthorized';
  }
  if (error.status === 400) {
    return 'error.validation';
  }
  if (error.status >= 500) {
    return 'error.server';
  }

  return 'error.unexpected';
}
