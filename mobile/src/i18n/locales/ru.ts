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

  'home.greeting': 'Привет, {{name}}!',
  'home.placeholder': 'Скоро здесь будут игры',
  'home.logout': 'Выйти',

  'error.network': 'Нет связи с сервером. Проверьте интернет и попробуйте снова.',
  'error.invalidRecoveryCode': 'Неверный код. Проверьте его и попробуйте снова.',
  'error.validation': 'Проверьте введённые данные и попробуйте снова.',
  'error.server': 'Сервер временно недоступен. Попробуйте позже.',
  'error.unexpected': 'Что-то пошло не так. Попробуйте снова.',
  'error.nameRequired': 'Введите имя.',
  'error.codeRequired': 'Введите восстановительный код.',
} as const;

/** Every user-facing message the app can render. */
export type MessageKey = keyof typeof ru;
