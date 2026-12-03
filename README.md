# card-games

Внутренняя платформа карточных игр: blackjack, дурак и Texas Hold'em (web + mobile).

## Статус

Реализована авторизация по имени с восстановительным кодом: web и mobile умеют создать
аккаунт по имени, один раз показать выданный код и войти по нему снова. Появились комнаты:
создатель выбирает одну из трёх игр (blackjack, дурак, Texas Hold'em), получает invite-код
и приглашает по нему других игроков. У комнаты две роли — создатель (`owner`) и
приглашённый (`invited`): создатель может исключить приглашённого и удалить комнату,
приглашённый — выйти из неё. Интерфейс обоих клиентов локализован (RU/EN).

Блекджек играбелен в web: у комнаты с `game: "blackjack"` есть серверный авторитетный
движок, realtime по WebSocket и HTTP-снимок состояния. На столе работают фиксированная
ставка 10, `hit`/`stand`/`double`, дилер стоит на 17, блэкджек платит 3:2. Дурак и Texas
Hold'em по-прежнему без стола и правил, mobile-стол не реализован — mobile умеет только
аккаунт и комнаты. `GET /health` по-прежнему проверяет PostgreSQL и Redis. Полный
контракт блекджека — [`docs/blackjack.md`](./docs/blackjack.md).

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
7. **Состав комнаты без realtime.** Участники и роли не обновляются в реальном времени:
   вышедший или исключённый участник узнаёт об этом при следующем запросе (`404`), а состав
   комнаты клиенты перезапрашивают вручную. Realtime есть только у стола блекджека
   (см. [Blackjack](#blackjack)).

## Структура

```
server/   NestJS + Fastify, PostgreSQL (pg + Drizzle), Redis, /health, /api/v1/auth/*,
          /api/v1/rooms/*, blackjack-движок и WS /api/v1/blackjack/ws
web/      React + Vite + Redux Toolkit + Mantine, RU/EN i18n, стол блекджека
mobile/   React Native (Expo) + TypeScript, RU/EN i18n (стола блекджека нет)
infra/    docker-compose.yml: PostgreSQL 18 + Redis 8 (Redis без персистентности)
docs/     инструкции (локальный запуск) и контракт блекджека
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

- `game` — одна из трёх игр; в PostgreSQL хранятся только метаданные комнаты и участники.
  Игровое состояние блекджека лежит отдельно в Redis (см. [Blackjack](#blackjack));
- `inviteCode` — `"XXXX-XXXX"` только для владельца, для `invited` всегда `null`;
- `role` — роль запрашивающего пользователя: `owner` или `invited`;
- `members` отсортированы по `joinedAt` по возрастанию; у каждого участника своя `role`.

`RoomSummary` — компактная запись для списка:
`{"id": uuid, "game": "...", "role": "owner" | "invited", "memberCount": number, "createdAt": "ISO-8601"}`.

Не-участник не отличает чужую комнату от несуществующей: оба случая дают
`404 ERR_ROOM_NOT_FOUND`. Исключение не-участника владельцем даёт
`404 ERR_MEMBER_NOT_FOUND`, попытка исключить самого владельца — `409 ERR_CANNOT_KICK_OWNER`.

## Blackjack

Блекджек работает в комнате с `game: "blackjack"`. Сервер авторитетен: клиент только
отображает состояние и отправляет намерения, а правила, очередь хода, раскрытие закрытой
карты и расчёт выполняет сервер. Полный контракт — [`docs/blackjack.md`](./docs/blackjack.md).

### Правила

- одна стандартная колода 52 карты, перемешивается перед каждым раундом (`crypto.randomInt`);
- фиксированная ставка 10; `double` повышает её до 20 и даёт ровно одну карту;
- `hit`, `stand`, `double`; split, insurance, surrender и side bets не поддерживаются;
- дилер добирает до 17 и стоит на любых 17 (включая soft 17);
- блэкджек — ровно две карты с суммой 21; платит 3:2, обычная победа 1:1, push 0;
- раунд играют участники комнаты, подключённые по WebSocket на момент старта; подключившийся
  позже — наблюдатель до следующего раунда; за столом максимум 12 подключённых игроков: 26 карт на
  раздачу, 26 в резерве; при 13+ — `ERR_BLACKJACK_TABLE_FULL`, при исчерпании резерва —
  `ERR_BLACKJACK_DECK_EXHAUSTED`. Исчерпание резерва — защитный редкий сценарий: раунд
  остаётся в `player_turns`, `start_round` недоступен, восстановление — только TTL или
  рестарт Redis (рестарт сервера состояние сохраняет и не помогает);
- если игрок отключается в свой ход, сервер автоматически делает `stand` за него.

Баланса и денег нет: копится только **scoreboard** — сумма `net` по раундам, может быть
отрицательной. Scoreboard хранится вместе с игровым состоянием в Redis и не пишется в
PostgreSQL.

### Стол в web

Экран комнаты с `game: "blackjack"` показывает `BlackjackTable`: карты игроков и дилера
(закрытая карта дилера скрыта до расчёта), суммы, ставки, статусы, scoreboard, правила и
кнопки «Начать раунд» / «Взять» / «Хватит» / «Удвоить». Кнопки недоступны вне фазы, не в свой
ход и когда `double` запрещён. Стол сам открывает WebSocket при входе в комнату,
переподключается с задержкой 1–30 с и закрывает соединение при выходе; состояние стола
обновляется только по кадрам сервера, ручной перезапрос не нужен. Строки RU/EN есть в
`web/src/i18n/locales/`.

### WebSocket

URL: `ws(s)://<host>/api/v1/blackjack/ws` (в dev — через Vite-прокси с `ws: true`).
Первый кадр после открытия — `auth` (в течение 10 с), токен передаётся только в кадре:

```json
{"event":"auth","data":{"token":"<session-token>","roomId":"<uuid>"}}
```

Кадры клиента: `{"event":"start_round","data":{}}` (`lobby`/`settled`), `hit`, `stand`,
`double` (свой ход в `player_turns`). Кадры сервера: `auth_ok` с `userId`, `state` с полным
`GameView` после авторизации и каждого изменения, `error` с `code` и техническим `message`.
`state` одинаков для всех сокетов комнаты; колода и закрытая карта дилера в `GameView` не
попадают.

Коды закрытия: `1000` — нормальное, `1001` — graceful shutdown сервера, `1011` — внутренняя
ошибка (например, Redis недоступен), `4401` — ошибка авторизации, таймаут `auth` или отзыв
доступа (leave/kick/delete).

### HTTP-снимок

`GET /api/v1/rooms/:id/blackjack` с `Authorization: Bearer <token>` возвращает
`200 {"game": GameView}`. Если состояния в Redis ещё нет, отдаётся свежий `lobby` с
`round: 0` (ключ при этом не создаётся); `GET` не меняет состояние и не продлевает TTL.

| HTTP | Код | Когда |
|---|---|---|
| `400` | `ERR_VALIDATION` | `id` не uuid |
| `401` | `ERR_UNAUTHORIZED` | Нет или невалидный токен |
| `404` | `ERR_ROOM_NOT_FOUND` | Комната не существует, пользователь не участник или доступ отозван |
| `409` | `ERR_BLACKJACK_NOT_BLACKJACK` | Комната существует, но её игра — не blackjack |
| `503` | — | Redis недоступен |

### Коды ошибок WebSocket

`message` — технический (EN); клиенты локализуют по `code`.

| Код | Когда |
|---|---|
| `ERR_BLACKJACK_NOT_BLACKJACK` | auth в комнату другой игры |
| `ERR_BLACKJACK_WRONG_PHASE` | `start_round` во время раунда; действие не в `player_turns` |
| `ERR_BLACKJACK_NOT_YOUR_TURN` | Ход не принадлежит игроку (включая наблюдателя) |
| `ERR_BLACKJACK_INVALID_ACTION` | Невалидный `data`, повторный `auth`, не-`auth` до авторизации |
| `ERR_BLACKJACK_DOUBLE_NOT_ALLOWED` | `double` не на первых двух картах, на блэкджеке или не в статусе `playing` |
| `ERR_BLACKJACK_NO_PLAYERS` | `start_round` без подключённых участников |
| `ERR_BLACKJACK_TABLE_FULL` | `start_round` при более чем 12 подключённых игроках |
| `ERR_BLACKJACK_DECK_EXHAUSTED` | Резерв колоды исчерпан во время hit/double или добора дилера |
| `ERR_BLACKJACK_UNKNOWN_EVENT` | Неизвестный `event` или невалидный JSON после авторизации |
| `ERR_UNAUTHORIZED` | Невалидный или отсутствующий токен |
| `ERR_ROOM_NOT_FOUND` | Комната не существует, пользователь не участник или доступ отозван |

### Хранение и рестарты

- полное состояние игры (`GameState`, включая колоду и закрытую карту дилера) лежит в Redis
  под ключом `cg:blackjack:game:<roomId>` как JSON; TTL — 24 часа (`86400`), обновляется при
  каждой записи. В Redis нет токенов, сессий и recovery-кодов;
- состояние переживает рестарт сервера: после перезапуска игроки переподключаются и получают
  актуальный `GameView` с тем же раундом и scoreboard. Рестарт Redis (в infra он без
  персистентности) или истечение TTL теряет состояние — следующая загрузка начинается заново
  с `lobby`;
- presence (WebSocket-подключения) и per-room lock живут в памяти процесса. Сервер рассчитан
  на один инстанс: несколько инстансов не разделяют presence и broadcast;
- при недоступном Redis HTTP-снимок отвечает `503`, а WebSocket закрывается с кодом `1011`,
  не роняя процесс.

## Сессия и язык

**Web** (`http://localhost:5173`):

- токен хранится в `localStorage` под ключом `cg.session-token`; при загрузке проверяется
  через `GET /me`; ответ `401` удаляет токен, сетевой сбой — нет (показывается ошибка);
- восстановительный код живёт только в памяти Redux: после «Продолжить» или перезагрузки
  страницы он исчезает и повторно не показывается;
- язык: переключатель RU/EN на экранах входа, кода и дома; стартовая локаль — сохранённая
  `cg.locale`, иначе `navigator.language` (`en…` → EN, остальные → RU); выбор сохраняется;
- тема: переключатель «Системная / Светлая / Тёмная» рядом с языком на экранах входа, кода,
  дома и комнаты; по умолчанию — системная тема, выбор сохраняется в
  `mantine-color-scheme-value` и применяется до отрисовки страницы;
- комнаты: список и формы создания/входа — на главном экране, открытая комната — отдельный
  экран (без роутера, по выбранной комнате); список комнат, открытая комната и состояния
  запросов хранятся в Redux (`rooms`) и очищаются при выходе из аккаунта, а выбор игры для
  создания — локальное состояние формы на главном экране (`RoomsPanel`). Все новые строки
  есть в `ru.ts` и `en.ts`;
- блекджек: WebSocket-клиент (`web/src/blackjack/`) берёт токен из `localStorage` и отправляет
  его только в кадре `auth`; токен не попадает в URL, Redux и логи. Статус соединения
  (`idle`/`connecting`/`open`/`reconnecting`/`closed`) и последний `GameView` хранятся в
  срезе `blackjack`; при выходе из аккаунта и при закрытии комнаты срез очищается, а сокет
  закрывается. Ошибки показываются локализованно по коду, технический `message` — нет.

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
  под Node 26; включает тесты движка, сервиса и Redis-store блекджека), `npm run db:generate`,
  `npm run db:migrate`;
- web: `npm run dev`, `npm run build` (typecheck + сборка, включая стол блекджека),
  `npm run preview`;
- mobile: `npm run start`, `npm run android`, `npm run ios`, `npm run web`;
- инфраструктура (из корня): `npm run infra:up`, `npm run infra:ps`, `npm run infra:logs`,
  `npm run infra:down`.

Полная проверка перед коммитом: в `server/` — `npm run typecheck && npm run lint && npm run build
&& npm test && npm run db:generate` (последняя команда должна ответить «No schema changes»),
в `web/` — `npm run typecheck && npm run lint && npm run build`, в `mobile/` — `npm run
typecheck && npm run lint`. Сценарий проверки игры через WebSocket и HTTP, а также проверка
ключа Redis описаны в [`docs/run.md`](./docs/run.md).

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
  экраны комнат и стол блекджека в браузере/эмуляторе автоматизацией не покрыты —
  проверяются вручную (серверный API и WebSocket покрыты unit-тестами и сценарием в
  [`docs/run.md`](./docs/run.md));
- блекджек рассчитан на один инстанс сервера: presence и per-room lock живут в памяти,
  несколько инстансов не поддерживаются;
- mobile вне scope: стол блекджека есть только в web;
- у блекджека нет баланса, депозитов и денежных операций — только scoreboard; нет split,
  insurance и surrender; за столом максимум 12 подключённых игроков;
- состояние игры и scoreboard живут в Redis не дольше TTL 24 ч: рестарт Redis (в infra он без
  персистентности) или истечение TTL начинает игру заново с `lobby`; после рестарта сервера
  состояние сохраняется;
- нет grace-периода на переподключение: отключение в свой ход сразу авто-стоит игрока;
  leave/kick/delete немедленно отзывает WebSocket-сокеты (`ERR_ROOM_NOT_FOUND`, close `4401`);
- дурак и Texas Hold'em: игрового стола нет — доступны только комнаты;
- нет передачи владения комнатой и выхода владельца: владелец может только удалить комнату;
- нет realtime-обновлений состава комнаты: он обновляется запросом, а исключённый или вышедший
  участник узнаёт об изменении при следующем запросе (получает `404`); у стола блекджека
  realtime есть;
- invite-код не перевыпускается: он живёт, пока существует комната;
- нет refresh-токенов, «выйти на всех устройствах» и восстановления доступа без кода.

## Правила работы

Процесс разработки, требования к коммитам и определение готовности — в [`AGENTS.md`](./AGENTS.md).
