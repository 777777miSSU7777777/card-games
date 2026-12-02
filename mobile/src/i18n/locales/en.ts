import type { MessageKey } from './ru';

/**
 * English locale resources.
 *
 * The explicit `Record<MessageKey, string>` annotation makes a missing or unknown key a
 * compile-time error instead of a runtime fallback.
 */
export const en: Record<MessageKey, string> = {
  'app.name': 'card-games',

  'entry.title': 'Welcome',
  'entry.subtitle': 'Create an account with a name or sign in with your saved recovery code.',
  'entry.modeRegister': 'Create account',
  'entry.modeLogin': 'Sign in with code',
  'entry.nameLabel': 'Name',
  'entry.namePlaceholder': 'For example, Alex',
  'entry.nameHint': '1 to 32 characters.',
  'entry.codeLabel': 'Recovery code',
  'entry.codePlaceholder': 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX',
  'entry.codeHint': 'Dashes and letter case do not matter.',
  'entry.registerAction': 'Create account',
  'entry.loginAction': 'Sign in',

  'recovery.title': 'Account created',
  'recovery.subtitle': 'Save your recovery code — it is shown only once.',
  'recovery.codeLabel': 'Your code',
  'recovery.copyHint': 'Press and hold the code to select and copy it manually.',
  'recovery.warning':
    'The app does not store the code and will not show it again. Without the code you cannot restore access.',
  'recovery.confirm': 'I have saved the code',

  'home.greeting': 'Hi, {{name}}!',
  'home.placeholder': 'Games will appear here soon',
  'home.logout': 'Sign out',

  'error.network': 'No connection to the server. Check your internet and try again.',
  'error.invalidRecoveryCode': 'That code did not work. Check it and try again.',
  'error.validation': 'Check the entered data and try again.',
  'error.server': 'The server is temporarily unavailable. Try again later.',
  'error.unexpected': 'Something went wrong. Try again.',
  'error.nameRequired': 'Enter a name.',
  'error.codeRequired': 'Enter a recovery code.',
};
