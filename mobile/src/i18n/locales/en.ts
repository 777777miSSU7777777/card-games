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

  'game.blackjack': 'Blackjack',
  'game.durak': 'Durak',
  'game.texasHoldem': "Texas Hold'em",

  'role.owner': 'Owner',
  'role.invited': 'Invited',

  'home.greeting': 'Hi, {{name}}!',
  'home.roomsTitle': 'My rooms',
  'home.roomsEmpty': 'No rooms yet. Create a room or join with an invite code.',
  'home.roomsRetry': 'Refresh',
  'home.roomsMemberCount': 'Members: {{count}}',
  'home.createTitle': 'Create a room',
  'home.createGameLabel': 'Game',
  'home.createAction': 'Create room',
  'home.joinTitle': 'Join by code',
  'home.joinCodeLabel': 'Invite code',
  'home.joinCodePlaceholder': 'For example, AB12-CD34',
  'home.joinAction': 'Join',
  'home.logout': 'Sign out',

  'room.back': 'Back',
  'room.inviteCodeLabel': 'Invite code',
  'room.inviteCodeHint': 'Press and hold the code to copy it manually.',
  'room.membersTitle': 'Members',
  'room.leave': 'Leave room',
  'room.delete': 'Delete room',
  'room.kick': 'Remove',
  'room.leaveConfirmTitle': 'Leave the room?',
  'room.leaveConfirmMessage': 'You will lose access to this room.',
  'room.deleteConfirmTitle': 'Delete the room?',
  'room.deleteConfirmMessage': 'The room and its members will be removed. This cannot be undone.',
  'room.kickConfirmTitle': 'Remove this member?',
  'room.kickConfirmMessage': '{{name}} will lose access to the room.',

  'common.cancel': 'Cancel',

  'error.network': 'No connection to the server. Check your internet and try again.',
  'error.invalidRecoveryCode': 'That code did not work. Check it and try again.',
  'error.unauthorized': 'Your session has expired. Sign in again.',
  'error.invalidInviteCode': 'That invite code is invalid. Check it and try again.',
  'error.alreadyMember': 'You are already a member of this room.',
  'error.roomForbidden': 'You do not have permission to do that.',
  'error.ownerCannotLeave': 'The owner cannot leave the room. Delete it instead.',
  'error.cannotKickOwner': 'The room owner cannot be removed.',
  'error.memberNotFound': 'That member is no longer in the room.',
  'error.roomNotFound': 'The room was not found or is no longer available.',
  'error.validation': 'Check the entered data and try again.',
  'error.server': 'The server is temporarily unavailable. Try again later.',
  'error.unexpected': 'Something went wrong. Try again.',
  'error.nameRequired': 'Enter a name.',
  'error.codeRequired': 'Enter a recovery code.',
  'error.inviteCodeRequired': 'Enter an invite code.',
};
