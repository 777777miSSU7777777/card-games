# card-games

Внутренняя платформа карточных игр: blackjack, дурак и Texas Hold'em (web + mobile).

## Статус

Реализована авторизация по имени с восстановительным кодом: web и mobile умеют создать
аккаунт по имени, один раз показать выданный код и войти по нему снова. Интерфейс обоих
клиентов локализован (RU/EN). Игровой логики пока нет — после входа клиенты показывают
заглушку. `GET /health` по-прежнему проверяет PostgreSQL и Redis.

## Как это работает

1. **Регистрация.** Пользователь вводит имя (после trim 1–32 символа) → `POST /api/v1/auth/register`.
   Сервер создаёт пользователя и сессию и возвращает восстановительный код вида
   `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX` (Crockford Base32, 24 символа, 120 бит) и токен сессии.
2. **Один показ.** Код показывается ровно один раз и не сохраняется клиентами. В PostgreSQL
   лежат только sha256-хэши кода и токена; срок жизни сессии — 30 дней.
3. **Повторный вход.** Режим «Войти по коду» → `POST /api/v1/auth/login`. Регистр, дефисы и
   пробелы в коде не важны (`O`→`0`, `I`/`L`→`1`). Неверный и несуществующий код дают
   одинаковый `401 ERR_INVALID_RECOVERY_CODE`.
4. **Восстановления без кода нет:** если код потерян, войти в аккаунт невозможно.

## Структура

```
server/   NestJS + Fastify, PostgreSQL (pg + Drizzle), Redis, /health и /api/v1/auth/*
web/      React + Vite + Redux Toolkit + Mantine, RU/EN i18n
mobile/   React Native (Expo) + TypeScript, RU/EN i18n
infra/    docker-compose.yml: PostgreSQL 18 + Redis 8
docs/     инструкции (локальный запуск)
```

## Требования

- Node.js 26 LTS (npm входит в поставку; во всех проектах `engines.node: ^26.0.0`);
- Docker — для PostgreSQL и Redis.

## Быстрый старт

```bash
# PostgreSQL и Redis
cp infra/.env.example infra/.env
npm run infra:up

# Сервер (порт 8080)
cd server
cp .env.example .env
npm install
npm run db:migrate   # применить миграции (один раз после infra:up)
npm run dev

# Web (порт 5173)
cd ../web
npm install
npm run dev

# Mobile (Expo dev server)
cd ../mobile
npm install
npm run start
```

`GET http://localhost:8080/health` → `{"status":"ok","database":"up","redis":"up"}`.
`DATABASE_URL`/`REDIS_URL` в `server/.env` должны совпадать с портами из `infra/.env`.
Если таблиц ещё нет (`relation "users" does not exist`), выполните `npm run db:migrate`.

Подробная инструкция и сценарий проверки через `curl` — [`docs/run.md`](./docs/run.md).

## Конфигурация

Все `.env` создаются из `.env.example`, не коммитятся и настраиваются локально:

- `infra/.env` — `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_PORT` (55432),
  `REDIS_PORT` (56379);
- `server/.env` — `DATABASE_URL`, `REDIS_URL`, `PORT` (8080), `LOG_LEVEL`, `NODE_ENV`;
- web — `VITE_API_URL` (по умолчанию `/api/v1`, в dev/preview работает Vite-прокси);
- mobile — `EXPO_PUBLIC_API_URL` (только origin, `/api/v1` добавляется приложением;
  по умолчанию `http://localhost:8080`).

Сервер не стартует без `DATABASE_URL` и `REDIS_URL` — конфиг валидируется при запуске.

## Auth API

Все пути — под префиксом `/api/v1`; `/health` остаётся без префикса.

| Метод и путь | Запрос | Успех | Ошибки |
|---|---|---|---|
| `POST /api/v1/auth/register` | `{"name": "..."}` | `201 {"user":{...},"recoveryCode":"...","sessionToken":"..."}` | `400 {"code":"ERR_VALIDATION"}` |
| `POST /api/v1/auth/login` | `{"recoveryCode": "..."}` | `200 {"user":{...},"sessionToken":"..."}` | `401 ERR_INVALID_RECOVERY_CODE`, `400 ERR_VALIDATION` |
| `GET /api/v1/auth/me` | `Authorization: Bearer <token>` | `200 {"user":{...}}` | `401 ERR_UNAUTHORIZED` |
| `POST /api/v1/auth/logout` | `Authorization: Bearer <token>` | `204` без тела | `401 ERR_UNAUTHORIZED` |

`user` — `{"id": uuid, "name": string, "createdAt": ISO-8601}`. В ответах нет ни хэшей, ни
кода, ни токена, кроме одноразовой выдачи: `register` возвращает код и токен, `login` —
только токен. Ошибки имеют форму `{"code": "...", "message": "..."}`; серверные `message` —
технические (EN), клиенты показывают локализованный текст по `code` и/или HTTP-статусу.

## Сессия и язык

**Web** (`http://localhost:5173`):

- токен хранится в `localStorage` под ключом `cg.session-token`; при загрузке проверяется
  через `GET /me`; ответ `401` удаляет токен, сетевой сбой — нет (показывается ошибка);
- восстановительный код живёт только в памяти Redux: после «Продолжить» или перезагрузки
  страницы он исчезает и повторно не показывается;
- язык: переключатель RU/EN на экранах входа, кода и дома; стартовая локаль — сохранённая
  `cg.locale`, иначе `navigator.language` (`en…` → EN, остальные → RU); выбор сохраняется.

**Mobile**:

- сессия и выбранный язык хранятся только в памяти приложения: перезапуск возвращает на
  экран входа и требует код, язык сбрасывается на RU;
- переключатель RU/EN на экранах входа и дома; код показывается один раз в `selectable` Text
  (долгое нажатие — ручное копирование) и удаляется из состояния после подтверждения.

## Команды

Внутри каждого проекта: `npm install`, `npm run typecheck`, `npm run lint`, `npm run format`.

- server: `npm run dev`, `npm run build`, `npm run start`, `npm test` (сборка + `node --test`
  под Node 26), `npm run db:generate`, `npm run db:migrate`;
- web: `npm run dev`, `npm run build` (typecheck + сборка), `npm run preview`;
- mobile: `npm run start`, `npm run android`, `npm run ios`, `npm run web`;
- инфраструктура (из корня): `npm run infra:up`, `npm run infra:ps`, `npm run infra:logs`,
  `npm run infra:down`.

Порты: server 8080, web 5173, PostgreSQL 55432, Redis 56379.

Миграции лежат в `server/drizzle/`. После изменения `server/src/infra/db/schema.ts`:
`npm run db:generate` (новая миграция) и `npm run db:migrate` (применение). Миграции
forward-only, уже применённые файлы не редактируются; повторный `db:generate` без изменений
схемы сообщает «No schema changes».

Остановить инфраструктуру: `npm run infra:down` (том PostgreSQL сохраняется;
`docker compose -f infra/docker-compose.yml down -v` удалит данные).

## Ограничения

- нет rate limiting и защиты от перебора восстановительных кодов;
- CORS не настроен: web обращается к API через Vite-прокси (`/api` → `localhost:8080`),
  mobile — напрямую по `EXPO_PUBLIC_API_URL`;
- мобильная сессия и выбранный язык не персистятся (для этого нужны AsyncStorage/SecureStore —
  отдельная задача);
- у web нет автотестов UI и браузерного e2e; mobile проверяется только typecheck/lint;
- игровых экранов и игровой логики нет;
- нет refresh-токенов, «выйти на всех устройствах» и восстановления доступа без кода.

## Правила работы

Процесс разработки, требования к коммитам и определение готовности — в [`AGENTS.md`](./AGENTS.md).
