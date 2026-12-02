# card-games

Внутренняя платформа карточных игр: blackjack, дурак и Texas Hold'em (web + mobile).

## Статус

Реализована авторизация по имени с восстановительным кодом: web и mobile умеют создать
аккаунт по имени, один раз показать выданный код и войти по нему снова. Появились комнаты:
создатель выбирает одну из трёх игр (blackjack, дурак, Texas Hold'em), получает invite-код
и приглашает по нему других игроков. У комнаты две роли — создатель (`owner`) и
приглашённый (`invited`): создатель может исключить приглашённого и удалить комнату,
приглашённый — выйти из неё. Интерфейс обоих клиентов локализован (RU/EN). Игровой логики
по-прежнему нет: стол, раздача и правила не реализованы. `GET /health` по-прежнему
проверяет PostgreSQL и Redis.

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

### Комнаты

1. **Создание.** Авторизованный пользователь выбирает игру (`blackjack`, `durak`,
   `texas_holdem`) → `POST /api/v1/rooms`. Он становится владельцем комнаты (`role: owner`),
   а сервер возвращает invite-код вида `XXXX-XXXX` (8 символов Crockford Base32, 40 бит).
2. **Кто видит код.** Код в формате `XXXX-XXXX` возвращается только владельцу — в ответах на
   создание и на `GET /rooms/:id`. У приглашённого участника `inviteCode` всегда `null`.
3. **Вход по коду.** Другой пользователь отправляет код в `POST /api/v1/rooms/join` и
   становится приглашённым (`role: invited`). Регистр, пробелы и дефисы не важны, как и
   визуальные замены `O`→`0`, `I`/`L`→`1`. Повторный вход в ту же комнату — `409
   ERR_ALREADY_MEMBER`, несуществующий или испорченный код — `404 ERR_INVALID_INVITE_CODE`.
4. **Список и просмотр.** `GET /api/v1/rooms` отдаёт только комнаты, где пользователь
   состоит, с числом участников (`memberCount`). `GET /api/v1/rooms/:id` доступен только
   участникам: чужая или несуществующая комната одинаково отвечают `404 ERR_ROOM_NOT_FOUND`,
   участники отсортированы по времени входа (`joinedAt` по возрастанию).
5. **Выход и исключение.** Приглашённый выходит сам: `POST /api/v1/rooms/:id/leave` → `204`;
   код при этом продолжает работать, поэтому позже можно войти снова. Владелец исключает
   приглашённого: `DELETE /api/v1/rooms/:id/members/:userId` → `204`, после чего исключённый
   получает `404` на эту комнату.
6. **Правило владельца.** Владелец не может выйти из комнаты (`409
   ERR_OWNER_CANNOT_LEAVE`) — он её удаляет. `DELETE /api/v1/rooms/:id` доступен только
   владельцу (`204`), членства удаляются каскадом, и комната пропадает у всех участников.
   Передачи владения нет.
7. **Без realtime.** Комната не обновляется в реальном времени: вышедший или исключённый
   участник узнаёт об этом при следующем запросе (`404`), а состав комнаты клиенты
   перезапрашивают вручную.

## Структура

```
server/   NestJS + Fastify, PostgreSQL (pg + Drizzle), Redis, /health, /api/v1/auth/* и /api/v1/rooms/*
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
Если таблиц ещё нет (`relation "users" does not exist` или `relation "rooms" does not exist`),
выполните `npm run db:migrate`.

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

## Rooms API

Все пути — под префиксом `/api/v1`. Все запросы требуют `Authorization: Bearer <token>`:
без него любой endpoint отвечает `401 ERR_UNAUTHORIZED`.

| Метод и путь | Запрос | Успех | Ошибки |
|---|---|---|---|
| `POST /api/v1/rooms` | `{"game": "blackjack" \| "durak" \| "texas_holdem"}` | `201 {"room": Room}` — вызывающий `owner`, `inviteCode` заполнен | `400 ERR_VALIDATION`, `401 ERR_UNAUTHORIZED` |
| `GET /api/v1/rooms` | — | `200 {"rooms": RoomSummary[]}` — только комнаты пользователя | `401 ERR_UNAUTHORIZED` |
| `GET /api/v1/rooms/:id` | — | `200 {"room": Room}` | `400 ERR_VALIDATION` (`id` не uuid), `401`, `404 ERR_ROOM_NOT_FOUND` |
| `POST /api/v1/rooms/join` | `{"inviteCode": "XXXX-XXXX"}` (1–64 символа, trim) | `200 {"room": Room}` — вызывающий `invited`, `inviteCode: null` | `400 ERR_VALIDATION`, `401`, `404 ERR_INVALID_INVITE_CODE`, `409 ERR_ALREADY_MEMBER` |
| `POST /api/v1/rooms/:id/leave` | — | `204` без тела | `400`, `401`, `404 ERR_ROOM_NOT_FOUND`, `409 ERR_OWNER_CANNOT_LEAVE` |
| `DELETE /api/v1/rooms/:id` | — | `204` без тела | `400`, `401`, `403 ERR_ROOM_FORBIDDEN` (не владелец), `404 ERR_ROOM_NOT_FOUND` |
| `DELETE /api/v1/rooms/:id/members/:userId` | — | `204` без тела | `400`, `401`, `403 ERR_ROOM_FORBIDDEN` (не владелец), `404 ERR_ROOM_NOT_FOUND` / `ERR_MEMBER_NOT_FOUND`, `409 ERR_CANNOT_KICK_OWNER` |

`Room` — полное представление:

```json
{
  "id": "uuid",
  "game": "blackjack",
  "inviteCode": "24WE-XG85",
  "role": "owner",
  "createdAt": "ISO-8601",
  "members": [
    {"user": {"id": "uuid", "name": "..."}, "role": "owner", "joinedAt": "ISO-8601"}
  ]
}
```

- `game` — одна из трёх игр; больше о комнате ничего не хранится, игрового состояния нет;
- `inviteCode` — `"XXXX-XXXX"` только для владельца, для `invited` всегда `null`;
- `role` — роль запрашивающего пользователя: `owner` или `invited`;
- `members` отсортированы по `joinedAt` по возрастанию; у каждого участника своя `role`.

`RoomSummary` — компактная запись для списка:
`{"id": uuid, "game": "...", "role": "owner" | "invited", "memberCount": number, "createdAt": "ISO-8601"}`.

Не-участник не отличает чужую комнату от несуществующей: оба случая дают
`404 ERR_ROOM_NOT_FOUND`. Исключение не-участника владельцем даёт
`404 ERR_MEMBER_NOT_FOUND`, попытка исключить самого владельца — `409 ERR_CANNOT_KICK_OWNER`.

## Сессия и язык

**Web** (`http://localhost:5173`):

- токен хранится в `localStorage` под ключом `cg.session-token`; при загрузке проверяется
  через `GET /me`; ответ `401` удаляет токен, сетевой сбой — нет (показывается ошибка);
- восстановительный код живёт только в памяти Redux: после «Продолжить» или перезагрузки
  страницы он исчезает и повторно не показывается;
- язык: переключатель RU/EN на экранах входа, кода и дома; стартовая локаль — сохранённая
  `cg.locale`, иначе `navigator.language` (`en…` → EN, остальные → RU); выбор сохраняется;
- комнаты: список и формы создания/входа — на главном экране, открытая комната — отдельный
  экран (без роутера, по выбранной комнате); список комнат, открытая комната и состояния
  запросов хранятся в Redux (`rooms`) и очищаются при выходе из аккаунта, а выбор игры для
  создания — локальное состояние формы на главном экране (`RoomsPanel`). Все новые строки
  есть в `ru.ts` и `en.ts`.

**Mobile**:

- сессия и выбранный язык хранятся только в памяти приложения: перезапуск возвращает на
  экран входа и требует код, язык сбрасывается на RU;
- переключатель RU/EN на экранах входа и дома; код показывается один раз в `selectable` Text
  (долгое нажатие — ручное копирование) и удаляется из состояния после подтверждения;
- комнаты: те же экраны (список, создание с выбором игры, вход по коду, комната) с теми же
  правилами ролей; список комнат, открытая комната и состояния запросов живут в состоянии
  `App`, а выбор игры для создания и поле кода — локальное состояние главного экрана
  (`HomeScreen`). Все новые строки есть в `mobile/src/i18n/locales/{ru,en}.ts`.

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

Миграция комнат — `server/drizzle/0001_robust_echo.sql`: перечисления `game_type` и
`room_role`, таблицы `rooms` и `room_members` (составной первичный ключ, внешние ключи с
`ON DELETE CASCADE`, уникальный `invite_code`, индекс по `user_id`). Применяется тем же
`npm run db:migrate`; новых зависимостей для комнат не добавлялось.

Остановить инфраструктуру: `npm run infra:down` (том PostgreSQL сохраняется;
`docker compose -f infra/docker-compose.yml down -v` удалит данные).

## Ограничения

- нет rate limiting и защиты от перебора восстановительных кодов;
- CORS не настроен: web обращается к API через Vite-прокси (`/api` → `localhost:8080`),
  mobile — напрямую по `EXPO_PUBLIC_API_URL`;
- мобильная сессия и выбранный язык не персистятся (для этого нужны AsyncStorage/SecureStore —
  отдельная задача);
- у web нет автотестов UI и браузерного e2e; mobile проверяется только typecheck/lint;
  экраны комнат в браузере/эмуляторе автоматизацией не покрыты — проверяются вручную;
- игровых экранов стола и игровой логики нет: комнаты с выбором игры есть, но раздача,
  ставки и правила не реализованы;
- нет передачи владения комнатой и выхода владельца: владелец может только удалить комнату;
- нет realtime-обновлений: состав комнаты обновляется запросом, а исключённый или вышедший
  участник узнаёт об изменении при следующем запросе (получает `404`);
- invite-код не перевыпускается: он живёт, пока существует комната;
- нет refresh-токенов, «выйти на всех устройствах» и восстановления доступа без кода.

## Правила работы

Процесс разработки, требования к коммитам и определение готовности — в [`AGENTS.md`](./AGENTS.md).
