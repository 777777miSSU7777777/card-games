/**
 * Russian locale. This object is the source of truth for the message key union:
 * `MessageKey` is derived from it, so every other locale must provide the same keys.
 */
export const ru = {
  'app.name': 'card-games',
  'app.loading': 'Загрузка…',

  'language.label': 'Язык интерфейса',

  'auth.title': 'Вход в card-games',
  'auth.subtitle': 'Создайте аккаунт по имени или войдите по восстановительному коду.',
  'auth.mode.label': 'Режим входа',
  'auth.mode.register': 'Создать аккаунт',
  'auth.mode.login': 'Войти по коду',
  'auth.name.label': 'Имя',
  'auth.name.placeholder': 'Как вас зовут?',
  'auth.name.description': 'От 1 до 32 символов.',
  'auth.code.label': 'Восстановительный код',
  'auth.code.placeholder': 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX',
  'auth.code.description': 'Код выдаётся один раз при создании аккаунта.',
  'auth.name.submit': 'Создать аккаунт',
  'auth.code.submit': 'Войти',
  'auth.pending': 'Подождите…',
  'auth.retry': 'Повторить',

  'recovery.title': 'Аккаунт создан',
  'recovery.warning.title': 'Сохраните код',
  'recovery.warning':
    'Восстановительный код показывается только один раз. Без него не получится войти в аккаунт.',
  'recovery.code.label': 'Ваш восстановительный код',
  'recovery.copy': 'Копировать код',
  'recovery.copied': 'Скопировано',
  'recovery.continue': 'Продолжить',

  'home.title': 'Добро пожаловать',
  'home.greeting': 'Привет, {{name}}!',
  'home.description': 'Вы вошли в аккаунт. Игровые столы появятся в следующих версиях.',
  'home.logout': 'Выйти',

  'errors.title': 'Ошибка',
  'errors.network': 'Не удалось связаться с сервером. Проверьте подключение и попробуйте снова.',
  'errors.validation': 'Проверьте введённые данные.',
  'errors.invalidRecoveryCode': 'Неверный восстановительный код.',
  'errors.unauthorized': 'Сессия истекла, войдите снова.',
  'errors.badRequest': 'Некорректный запрос. Попробуйте ещё раз.',
  'errors.forbidden': 'Доступ запрещён.',
  'errors.notFound': 'Запрашиваемые данные не найдены.',
  'errors.conflict': 'Действие не удалось: данные уже изменились.',
  'errors.rateLimited': 'Слишком много попыток. Попробуйте позже.',
  'errors.server': 'Сервер временно недоступен. Попробуйте позже.',
  'errors.unknown': 'Не удалось выполнить действие. Попробуйте снова.',
} as const;

/** Union of every user-facing message key supported by the application. */
export type MessageKey = keyof typeof ru;
