import type { MessageKey } from './ru.js';

/**
 * English locale. The `Record<MessageKey, string>` annotation makes a missing or unknown
 * key a TypeScript error, keeping both dictionaries in sync.
 */
export const en: Record<MessageKey, string> = {
  'app.name': 'card-games',
  'app.loading': 'Loading…',

  'language.label': 'Interface language',

  'auth.title': 'Sign in to card-games',
  'auth.subtitle': 'Create an account with your name or sign in with a recovery code.',
  'auth.mode.label': 'Sign-in mode',
  'auth.mode.register': 'Create account',
  'auth.mode.login': 'Sign in with code',
  'auth.name.label': 'Name',
  'auth.name.placeholder': 'What is your name?',
  'auth.name.description': '1 to 32 characters.',
  'auth.code.label': 'Recovery code',
  'auth.code.placeholder': 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX',
  'auth.code.description': 'The code is shown once when the account is created.',
  'auth.name.submit': 'Create account',
  'auth.code.submit': 'Sign in',
  'auth.pending': 'Please wait…',
  'auth.retry': 'Retry',

  'recovery.title': 'Account created',
  'recovery.warning.title': 'Save this code',
  'recovery.warning':
    'The recovery code is shown only once. Without it you will not be able to sign in again.',
  'recovery.code.label': 'Your recovery code',
  'recovery.copy': 'Copy code',
  'recovery.copied': 'Copied',
  'recovery.continue': 'Continue',

  'home.title': 'Welcome',
  'home.greeting': 'Hi, {{name}}!',
  'home.description': 'You are signed in. Game tables will appear in the next versions.',
  'home.logout': 'Sign out',

  'errors.title': 'Error',
  'errors.network': 'Could not reach the server. Check your connection and try again.',
  'errors.validation': 'Check the entered data.',
  'errors.invalidRecoveryCode': 'Invalid recovery code.',
  'errors.unauthorized': 'The session has expired, please sign in again.',
  'errors.badRequest': 'The request was invalid. Try again.',
  'errors.forbidden': 'Access is forbidden.',
  'errors.notFound': 'The requested data was not found.',
  'errors.conflict': 'The action failed because the data has already changed.',
  'errors.rateLimited': 'Too many attempts. Try again later.',
  'errors.server': 'The server is temporarily unavailable. Try again later.',
  'errors.unknown': 'Could not complete the action. Try again.',
};
