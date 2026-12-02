/**
 * Russian locale resources; the source of truth for message keys.
 *
 * `MessageKey` is derived from this object, so adding a key here immediately requires
 * the same key in `en.ts` (typed as `Record<MessageKey, string>`) and vice versa.
 */
export const ru = {
  'app.name': 'card-games',

  'entry.title': 'Добро пожаловать',
  'entry.subtitle':
    'Создайте аккаунт по имени или войдите по сохранённому восстановительному коду.',
  'entry.modeRegister': 'Создать аккаунт',
  'entry.modeLogin': 'Войти по коду',
  'entry.nameLabel': 'Имя',
  'entry.namePlaceholder': 'Например, Алекс',
  'entry.nameHint': 'От 1 до 32 символов.',
  'entry.codeLabel': 'Восстановительный код',
  'entry.codePlaceholder': 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX',
  'entry.codeHint': 'Дефисы и регистр букв не важны.',
  'entry.registerAction': 'Создать аккаунт',
  'entry.loginAction': 'Войти',

  'recovery.title': 'Аккаунт создан',
  'recovery.subtitle': 'Сохраните восстановительный код — он показывается только один раз.',
  'recovery.codeLabel': 'Ваш код',
  'recovery.copyHint': 'Нажмите и удерживайте код, чтобы выделить и скопировать его вручную.',
  'recovery.warning':
    'Приложение не сохраняет код и не покажет его снова. Без кода восстановить доступ не получится.',
  'recovery.confirm': 'Я сохранил(а) код',

  'game.blackjack': 'Блэкджек',
  'game.durak': 'Дурак',
  'game.texasHoldem': 'Техасский холд’ем',

  'role.owner': 'Владелец',
  'role.invited': 'Приглашённый',

  'home.greeting': 'Привет, {{name}}!',
  'home.roomsTitle': 'Мои комнаты',
  'home.roomsEmpty': 'Пока нет комнат. Создайте комнату или войдите по коду приглашения.',
  'home.roomsRetry': 'Обновить',
  'home.roomsMemberCount': 'Участников: {{count}}',
  'home.createTitle': 'Создать комнату',
  'home.createGameLabel': 'Игра',
  'home.createAction': 'Создать комнату',
  'home.joinTitle': 'Войти по коду',
  'home.joinCodeLabel': 'Код приглашения',
  'home.joinCodePlaceholder': 'Например, AB12-CD34',
  'home.joinAction': 'Войти',
  'home.logout': 'Выйти',

  'room.back': 'Назад',
  'room.inviteCodeLabel': 'Код приглашения',
  'room.inviteCodeHint': 'Нажмите и удерживайте код, чтобы скопировать его вручную.',
  'room.membersTitle': 'Участники',
  'room.leave': 'Покинуть комнату',
  'room.delete': 'Удалить комнату',
  'room.kick': 'Исключить',
  'room.leaveConfirmTitle': 'Покинуть комнату?',
  'room.leaveConfirmMessage': 'Вы потеряете доступ к этой комнате.',
  'room.deleteConfirmTitle': 'Удалить комнату?',
  'room.deleteConfirmMessage': 'Комната и её участники будут удалены. Это необратимо.',
  'room.kickConfirmTitle': 'Исключить участника?',
  'room.kickConfirmMessage': '{{name}} потеряет доступ к комнате.',

  'common.cancel': 'Отмена',

  'error.network': 'Нет связи с сервером. Проверьте интернет и попробуйте снова.',
  'error.invalidRecoveryCode': 'Неверный код. Проверьте его и попробуйте снова.',
  'error.unauthorized': 'Сессия истекла. Войдите снова.',
  'error.invalidInviteCode': 'Неверный код приглашения. Проверьте его и попробуйте снова.',
  'error.alreadyMember': 'Вы уже участник этой комнаты.',
  'error.roomForbidden': 'Недостаточно прав для этого действия.',
  'error.ownerCannotLeave': 'Владелец не может покинуть комнату. Удалите её.',
  'error.cannotKickOwner': 'Нельзя исключить владельца комнаты.',
  'error.memberNotFound': 'Этот участник больше не в комнате.',
  'error.roomNotFound': 'Комната не найдена или больше недоступна.',
  'error.validation': 'Проверьте введённые данные и попробуйте снова.',
  'error.server': 'Сервер временно недоступен. Попробуйте позже.',
  'error.unexpected': 'Что-то пошло не так. Попробуйте снова.',
  'error.nameRequired': 'Введите имя.',
  'error.codeRequired': 'Введите восстановительный код.',
  'error.inviteCodeRequired': 'Введите код приглашения.',
} as const;

/** Every user-facing message the app can render. */
export type MessageKey = keyof typeof ru;
