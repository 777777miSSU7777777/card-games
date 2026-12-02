import { ApiError, ERR_NETWORK } from '../api/client';
import type { MessageKey } from '../i18n/i18n';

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
