import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ErrorCode } from './blackjack.types.js';

/** Room exists but its game is not blackjack; HTTP 409 and WS auth failure. */
export function notBlackjackRoom(): ConflictException {
  return new ConflictException({
    code: 'ERR_BLACKJACK_NOT_BLACKJACK',
    message: 'Room is not a blackjack room',
  });
}

/** A round was requested while no connected member chose at least one hand. */
export function noConnectedPlayers(): ConflictException {
  return new ConflictException({
    code: 'ERR_BLACKJACK_NO_PLAYERS',
    message: 'At least one connected player with at least one hand is required to start a round',
  });
}

/** A round was requested while no dealer is selected or the selected dealer is not a member. */
export function dealerRequired(): ConflictException {
  return new ConflictException({
    code: 'ERR_BLACKJACK_DEALER_REQUIRED',
    message: 'A dealer must be selected before starting a round',
  });
}

/** The dealer selection was requested by a user who is not the room owner. */
export function dealerForbidden(): ForbiddenException {
  return new ForbiddenException({
    code: 'ERR_BLACKJACK_DEALER_FORBIDDEN',
    message: 'Only the room owner can select the dealer',
  });
}

/** A round was started by a user other than the selected dealer. */
export function notDealer(): ForbiddenException {
  return new ForbiddenException({
    code: 'ERR_BLACKJACK_NOT_DEALER',
    message: 'Only the selected dealer can start a round',
  });
}

/** At least one connected non-dealer has not marked themselves ready. */
export function playersNotReady(): ConflictException {
  return new ConflictException({
    code: 'ERR_BLACKJACK_PLAYERS_NOT_READY',
    message: 'Every connected player must be ready before the round starts',
  });
}

/** The dealer selection points to a user who is not a member of the room. */
export function invalidDealer(): BadRequestException {
  return new BadRequestException({
    code: 'ERR_BLACKJACK_INVALID_DEALER',
    message: 'The selected dealer is not a member of the room',
  });
}

/** A round lifecycle operation was requested in the wrong phase. */
export function wrongPhase(
  message = 'The round is not in a valid phase for this action',
): ConflictException {
  return new ConflictException({
    code: 'ERR_BLACKJACK_WRONG_PHASE',
    message,
  });
}

/** Redis is unavailable; no new game error code is introduced for this infrastructure failure. */
export function storageUnavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    message: 'Game state storage is unavailable',
  });
}

/**
 * Extracts the stable API error code from a Nest HTTP exception. Used by the gateway to
 * translate `RoomsService`/`AuthService` failures into WS error frames.
 */
export function errorCodeOf(error: unknown): ErrorCode | null {
  if (!(error instanceof HttpException)) {
    return null;
  }

  const response = error.getResponse();
  if (typeof response !== 'object' || response === null || !('code' in response)) {
    return null;
  }

  const code = (response as { code?: unknown }).code;
  return typeof code === 'string' ? (code as ErrorCode) : null;
}

/** Human-readable technical message for an error frame; never contains tokens. */
export function errorMessageOf(error: unknown): string {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (typeof response === 'object' && response !== null && 'message' in response) {
      const message = (response as { message?: unknown }).message;
      if (typeof message === 'string') {
        return message;
      }
    }
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Internal server error';
}
