import { en } from './locales/en.js';
import { type MessageKey, ru } from './locales/ru.js';

export type { MessageKey } from './locales/ru.js';

/** Locales supported by the application. */
export type Locale = 'ru' | 'en';

/** Values that can be substituted into `{{name}}` placeholders. */
export type TranslationParams = Record<string, string | number>;

/** Shape of an error that can be rendered as a localized user-facing message. */
export interface ErrorDescriptor {
  readonly status?: number | null;
  readonly code?: string | null;
}

/** localStorage key that keeps the user's language choice between visits. */
export const LOCALE_STORAGE_KEY = 'cg.locale';

/** Locale used when nothing is stored and the browser language is not English. */
export const DEFAULT_LOCALE: Locale = 'ru';

const dictionaries: Record<Locale, Record<MessageKey, string>> = { ru, en };

/** Returns true for the two locales supported by the application. */
export function isLocale(value: string): value is Locale {
  return value === 'ru' || value === 'en';
}

/**
 * Translates a message key and substitutes `{{name}}`-style placeholders.
 *
 * Keys are typed from the Russian dictionary, so an unknown key fails compilation.
 */
export function translate(locale: Locale, key: MessageKey, params?: TranslationParams): string {
  const template = dictionaries[locale][key];
  if (!params) {
    return template;
  }

  return template.replace(/\{\{(\w+)\}\}/g, (match: string, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Resolves the initial locale: an explicit `cg.locale` choice wins, otherwise an English
 * browser language selects `en` and every other language falls back to `ru`.
 */
export function detectLocale(): Locale {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored !== null && isLocale(stored)) {
      return stored;
    }
  } catch {
    // Storage may be unavailable (private mode or disabled cookies); the browser locale is used.
  }

  if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('en')) {
    return 'en';
  }

  return DEFAULT_LOCALE;
}

/** Persists the language choice; a storage failure only loses the preference between visits. */
export function setLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Saving the preference is best-effort: the in-memory Redux state still changes.
  }
}

/**
 * Maps an API error to a localized message.
 *
 * Stable machine-readable codes take precedence over the HTTP status; the status is used to
 * distinguish network, auth, validation, throttling, and server failures from each other.
 */
export function translateError(locale: Locale, error: ErrorDescriptor): string {
  switch (error.code) {
    case 'ERR_INVALID_RECOVERY_CODE':
      return translate(locale, 'errors.invalidRecoveryCode');
    case 'ERR_VALIDATION':
      return translate(locale, 'errors.validation');
    case 'ERR_UNAUTHORIZED':
      return translate(locale, 'errors.unauthorized');
    case 'ERR_ROOM_NOT_FOUND':
      return translate(locale, 'errors.roomNotFound');
    case 'ERR_INVALID_INVITE_CODE':
      return translate(locale, 'errors.invalidInviteCode');
    case 'ERR_ALREADY_MEMBER':
      return translate(locale, 'errors.alreadyMember');
    case 'ERR_ROOM_FORBIDDEN':
      return translate(locale, 'errors.roomForbidden');
    case 'ERR_OWNER_CANNOT_LEAVE':
      return translate(locale, 'errors.ownerCannotLeave');
    case 'ERR_CANNOT_KICK_OWNER':
      return translate(locale, 'errors.cannotKickOwner');
    case 'ERR_MEMBER_NOT_FOUND':
      return translate(locale, 'errors.memberNotFound');
    case 'ERR_BLACKJACK_NOT_BLACKJACK':
      return translate(locale, 'errors.blackjack.notBlackjack');
    case 'ERR_BLACKJACK_WRONG_PHASE':
      return translate(locale, 'errors.blackjack.wrongPhase');
    case 'ERR_BLACKJACK_NOT_YOUR_TURN':
      return translate(locale, 'errors.blackjack.notYourTurn');
    case 'ERR_BLACKJACK_INVALID_ACTION':
      return translate(locale, 'errors.blackjack.invalidAction');
    case 'ERR_BLACKJACK_DOUBLE_NOT_ALLOWED':
      return translate(locale, 'errors.blackjack.doubleNotAllowed');
    case 'ERR_BLACKJACK_SPLIT_NOT_ALLOWED':
      return translate(locale, 'errors.blackjack.splitNotAllowed');
    case 'ERR_BLACKJACK_HAND_LIMIT_REACHED':
      return translate(locale, 'errors.blackjack.handLimitReached');
    case 'ERR_BLACKJACK_DEALER_REQUIRED':
      return translate(locale, 'errors.blackjack.dealerRequired');
    case 'ERR_BLACKJACK_DEALER_FORBIDDEN':
      return translate(locale, 'errors.blackjack.dealerForbidden');
    case 'ERR_BLACKJACK_INVALID_DEALER':
      return translate(locale, 'errors.blackjack.invalidDealer');
    case 'ERR_BLACKJACK_NOT_DEALER':
      return translate(locale, 'errors.blackjack.notDealer');
    case 'ERR_BLACKJACK_PLAYERS_NOT_READY':
      return translate(locale, 'errors.blackjack.playersNotReady');
    case 'ERR_BLACKJACK_NO_PLAYERS':
      return translate(locale, 'errors.blackjack.noPlayers');
    case 'ERR_BLACKJACK_TABLE_FULL':
      return translate(locale, 'errors.blackjack.tableFull');
    case 'ERR_BLACKJACK_DECK_EXHAUSTED':
      return translate(locale, 'errors.blackjack.deckExhausted');
    case 'ERR_BLACKJACK_UNKNOWN_EVENT':
      return translate(locale, 'errors.blackjack.unknownEvent');
    default:
      break;
  }

  const status = error.status ?? null;
  switch (status) {
    case 0:
      return translate(locale, 'errors.network');
    case 400:
      return translate(locale, 'errors.badRequest');
    case 401:
      return translate(locale, 'errors.unauthorized');
    case 403:
      return translate(locale, 'errors.forbidden');
    case 404:
      return translate(locale, 'errors.notFound');
    case 409:
      return translate(locale, 'errors.conflict');
    case 429:
      return translate(locale, 'errors.rateLimited');
    default:
      break;
  }

  if (status !== null && status >= 500) {
    return translate(locale, 'errors.server');
  }

  return translate(locale, 'errors.unknown');
}
