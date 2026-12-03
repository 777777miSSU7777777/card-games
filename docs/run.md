# Локальный запуск

## Требования

- Node.js 26 LTS (npm входит в поставку; во всех проектах `engines.node: ^26.0.0`).
  `npm test` в `server/` запускает `node --test dist`, а на Node 24 и более старых версиях
  каталог не принимается как аргумент — команда падает, хотя код исправен. Проверяйте
  `node --version`. В Node 26 есть глобальные `WebSocket` и `fetch`, поэтому для сценария
  проверки блекджека не нужны дополнительные пакеты.
- Docker Desktop для PostgreSQL и Redis.

Команды выполняются из корня репозитория, если не указано иное. Локальные `.env` создаются
из `.env.example`, не коммитятся и не являются частью поставки.

## 1. База и Redis

```bash
cp infra/.env.example infra/.env   # один раз
npm run infra:up
```

`npm run infra:up` — это `docker compose -f infra/docker-compose.yml up -d --wait`:
команда возвращается, когда PostgreSQL и Redis прошли healthcheck. Пароль и порты
задаются в `infra/.env`.

| Команда | Что делает |
|---|---|
| `npm run infra:ps` | статус контейнеров |
| `npm run infra:logs` | логи в реальном времени (`Ctrl+C` для выхода) |
| `npm run infra:down` | остановить контейнеры (данные PostgreSQL в томе сохраняются) |

Удалить данные PostgreSQL: `docker compose -f infra/docker-compose.yml down -v`.
Redis без персистентности — данные теряются при рестарте.

Порты по умолчанию: **PostgreSQL 55432**, **Redis 56379**. Меняются через
`POSTGRES_PORT` и `REDIS_PORT` в `infra/.env` — после этого поправьте `server/.env`.

## 2. Backend

```bash
cd server
cp .env.example .env      # один раз, при необходимости поправьте порты
npm install
npm run db:migrate        # создать users, sessions и таблицы комнат (один раз после запуска БД)
npm run dev
```

- `npm run db:migrate` применяет миграции из `server/drizzle/`; повторный запуск безопасен,
  уже применённые миграции пропускаются. Не удаляйте том PostgreSQL, если данные нужны;
- `npm run dev` — watch-режим: пересборка `dist/` и перезапуск при изменениях;
- `npm run build && npm run start` — сборка и запуск без watch;
- проверка: `GET http://localhost:8080/health` → `{"status":"ok","database":"up","redis":"up"}`;
  если что-то недоступно, `/health` вернёт 503 с пометкой `database`/`redis: down`;
- `DATABASE_URL` и `REDIS_URL` в `server/.env` должны смотреть на порты из `infra/.env`;
- `npm test` собирает `dist/` и запускает unit-тесты `node --test` (Node 26, БД не нужна);
- другие команды: `npm run typecheck`, `npm run lint`, `npm run db:generate`.

Сервер не поднимется без `DATABASE_URL` и `REDIS_URL` — конфиг валидируется при старте.
Если таблиц нет (`relation "users" does not exist` или `relation "rooms" does not exist`),
API ответит ошибкой БД — примените `npm run db:migrate`.

### Миграции

- `npm run db:generate` — сгенерировать новую миграцию после изменения
  `server/src/infra/db/schema.ts`; если схема не менялась, выводится «No schema changes»;
- `npm run db:migrate` — применить миграции; файлы в `server/drizzle/` считаются
  forward-only и вручную не редактируются;
- миграция `0001_robust_echo.sql` добавляет комнаты: перечисления `game_type`
  (`blackjack`, `durak`, `texas_holdem`) и `room_role` (`owner`, `invited`), таблицы `rooms`
  и `room_members` (составной первичный ключ, `ON DELETE CASCADE`, уникальный `invite_code`,
  индекс по `user_id`);
- в БД хранятся только sha256-хэши восстановительного кода (`users.recovery_code_hash`) и
  токена сессии (`sessions.token_hash`), сырых значений там нет.

## 3. Web

```bash
cd web
npm install
npm run dev     # http://localhost:5173
npm run build   # typecheck + сборка в dist/
```

- `server.proxy` и `preview.proxy` в `web/vite.config.ts` направляют `/api` на
  `http://localhost:8080` (`changeOrigin: true`, `ws: true`), поэтому в dev и preview CORS не
  нужен, а WebSocket блекджека и комнаты идёт через тот же прокси;
- базовый URL API — `import.meta.env.VITE_API_URL ?? '/api/v1'`; CORS на сервере не настроен;
- сессия: токен в `localStorage` (`cg.session-token`), восстановительный код не персистится;
- язык: RU/EN на экранах входа, кода и дома; по умолчанию `cg.locale`, иначе
  `navigator.language` (`en…` → EN, остальные → RU); выбор сохраняется в `cg.locale`;
- стол блекджека появляется в открытой комнате с `game: "blackjack"`; он сам открывает
  WebSocket, переподключается с задержкой 1–30 с и закрывает соединение при выходе из
  комнаты. Ошибки локализованы (RU/EN) по коду из кадра `error`;
- любая открытая комната держит WebSocket `/api/v1/rooms/ws`: состав и онлайн-статус
  участников обновляются без перезапроса, исключённый участник возвращается на главный
  экран. Протокол описан в README, раздел «Realtime комнаты».

## 4. Mobile

```bash
cd mobile
cp .env.example .env   # опционально: без него используется http://localhost:8080
npm install
npm run start          # Expo dev server: QR-код для Expo Go
npm run android        # или npm run ios — запуск на эмуляторе/симуляторе
```

`EXPO_PUBLIC_API_URL` содержит **только origin**, `/api/v1` приложение добавляет само:

| Где запущено | Значение |
|---|---|
| iOS-симулятор / Expo web | `http://localhost:8080` (по умолчанию) |
| Android-эмулятор | `http://10.0.2.2:8080` — так эмулятор видит хост-машину |
| Expo Go на телефоне | `http://<LAN-IP-компьютера>:8080`; телефон и компьютер в одной сети |

Комментарии и примеры — в `mobile/.env.example`; сам `.env` в git не попадает. После
изменения `.env` перезапустите Expo (`npm run start -- --clear`). Сессия и выбранный язык
хранятся только в памяти: перезапуск приложения возвращает на экран входа, язык — RU.
Нужен Expo Go на устройстве либо эмулятор Android / симулятор iOS. Сборки в сторы не настроены.

Открытая комната (любой игры) держит WebSocket `/api/v1/rooms/ws`: адрес строится из
`EXPO_PUBLIC_API_URL` (`http`→`ws`, `https`→`wss`), первым кадром уходит `auth` с токеном
(токен не попадает в URL и логи), после `auth_ok` приходят `members` и `presence`. Состав и
онлайн-статус в `RoomScreen` обновляются без повторного `GET /rooms/:id`, а зелёная/серая
точка показывается только при авторизованном канале. Сокет закрывается при возврате на
главный экран, выходе, удалении комнаты и исключении; `4401` терминален, а
`ERR_ROOM_NOT_FOUND` очищает комнату и возвращает на главный экран с локализованной ошибкой.

В комнате `game: "blackjack"` кнопка «Открыть стол» открывает экран стола
(`mobile/src/blackjack/`). Стол держит только `WS /api/v1/blackjack/ws` и использует live-состав
и presence из канала комнаты: владелец выбирает дилера из актуального списка, не-дилер
управляет готовностью и числом рук, выбранный дилер начинает раунд, в свой ход доступны
`hit`/`stand`/`double`/`split`, в `dealer_turn` — `dealer_hit`/`dealer_stand`. Экран
показывает `GameView`, правила и лимиты; ошибки локализуются по `code`, токен передаётся только
в кадре `auth`. Возврат в комнату закрывает сокет стола, не закрывая канал комнаты.

### Ручная проверка mobile-стола

1. Запустите server, web (для второго участника) и mobile; в `EXPO_PUBLIC_API_URL` укажите
   доступный телефону/эмулятору origin.
2. Войдите двумя аккаунтами, создайте комнату `blackjack` и пригласите второго участника по
   коду. На экране комнаты у обоих должна быть кнопка «Открыть стол» (у комнат `durak` и
   `texas_holdem` её нет).
3. Откройте стол на обоих устройствах: статус подключения должен смениться на «На связи»,
   появиться `lobby`, пустые руки и live-список участников с зелёными/серыми точками.
4. Владелец выбирает дилера из списка; у выбранного участника появляется бейдж «Дилер» и банк.
   Второй участник выбирает 1–6 рук и нажимает «Готов». Дилер нажимает «Начать раунд».
5. Проверьте закрытую карту дилера в `player_turns`, ходы `Взять`/`Хватит`/`Удвоить`/`Разделить`
   (кнопки недоступны не в свой ход), на мягких 17 у дилера — «Добрать»/«Хватит», после
   расчёта — исходы, `net` и scoreboard без текущего дилера. Смена дилера в `settled`
   возвращает `lobby`, не теряя scoreboard и банк.
6. Исключите второго участника или удалите комнату: его стол должен закрыться, появиться
   локализованная ошибка на главном экране, а список комнат — обновиться. Проверьте «Назад»:
   стол закрывается, канал комнаты остаётся, повторного открытия room WS нет.

## 5. Проверка регистрации и входа через curl

Сервер должен быть запущен, `/health` — 200. Сценарий печатает реальные код и токен в
терминал: не копируйте их в issues, чаты и логи, а временные файлы `/tmp/cg-*.json`
удалите после проверки.

```bash
BASE=http://localhost:8080/api/v1

# 1. Регистрация: имя после trim — от 1 до 32 символов
curl -s -X POST "$BASE/auth/register" -H 'content-type: application/json' \
  -d '{"name":"Тестовый игрок"}' | tee /tmp/cg-register.json
# 201 {"user":{"id":"...","name":"Тестовый игрок","createdAt":"..."},
#      "recoveryCode":"XXXX-XXXX-XXXX-XXXX-XXXX-XXXX","sessionToken":"..."}

CODE=$(node -e 'process.stdout.write(require("/tmp/cg-register.json").recoveryCode)')
TOKEN=$(node -e 'process.stdout.write(require("/tmp/cg-register.json").sessionToken)')

# 2. Текущий пользователь по токену из регистрации
curl -s "$BASE/auth/me" -H "authorization: Bearer $TOKEN"; echo
# 200 {"user":{...}} — без recoveryCode и sessionToken

# 3. Повторный вход тем же кодом в нижнем регистре и с пробелами вместо дефисов
NORMALIZED=$(node -e 'process.stdout.write(process.argv[1].toLowerCase().replace(/-/g," "))' "$CODE")
curl -s -X POST "$BASE/auth/login" -H 'content-type: application/json' \
  -d "{\"recoveryCode\":\"$NORMALIZED\"}" | tee /tmp/cg-login.json
# 200 {"user":{...},"sessionToken":"..."} — новый токен
LOGIN_TOKEN=$(node -e 'process.stdout.write(require("/tmp/cg-login.json").sessionToken)')

# 4. Выход: сессия удаляется, повторный запрос — 401
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$BASE/auth/logout" \
  -H "authorization: Bearer $LOGIN_TOKEN"                                  # 204
curl -s "$BASE/auth/me" -H "authorization: Bearer $LOGIN_TOKEN"; echo     # 401 ERR_UNAUTHORIZED

# 5. Ошибки валидации и неверного кода
curl -s -X POST "$BASE/auth/login" -H 'content-type: application/json' \
  -d '{"recoveryCode":"ZZZZZZZZZZZZZZZZZZZZZZZZ"}'; echo   # 401 ERR_INVALID_RECOVERY_CODE
curl -s -X POST "$BASE/auth/register" -H 'content-type: application/json' \
  -d '{"name":"   "}'; echo                                # 400 ERR_VALIDATION
```

## 6. Проверка комнат через curl

Сервер должен быть запущен, `/health` — 200. Нужны два пользователя: **A** — владелец
комнаты, **B** — приглашённый. Сценарий печатает токены и invite-код: не копируйте их в
issues, чаты и публичные логи, а временные файлы `/tmp/cg-room-*.json` удалите после
проверки (`rm -f /tmp/cg-*`).

```bash
BASE=http://localhost:8080/api/v1
J='content-type: application/json'

# 0. Два пользователя: A станет владельцем, B — приглашённым
curl -s -X POST "$BASE/auth/register" -H "$J" -d '{"name":"Владелец A"}' > /tmp/cg-room-a.json
curl -s -X POST "$BASE/auth/register" -H "$J" -d '{"name":"Гость B"}'    > /tmp/cg-room-b.json
A=$(node -e 'process.stdout.write(require("/tmp/cg-room-a.json").sessionToken)')
B=$(node -e 'process.stdout.write(require("/tmp/cg-room-b.json").sessionToken)')
A_ID=$(node -e 'process.stdout.write(require("/tmp/cg-room-a.json").user.id)')
B_ID=$(node -e 'process.stdout.write(require("/tmp/cg-room-b.json").user.id)')

# 1. A создаёт комнату: 201, роль owner, inviteCode формата XXXX-XXXX, в members только A
curl -s -X POST "$BASE/rooms" -H "$J" -H "authorization: Bearer $A" \
  -d '{"game":"blackjack"}' > /tmp/cg-room.json
ROOM=$(node -e 'process.stdout.write(require("/tmp/cg-room.json").room.id)')
CODE=$(node -e 'process.stdout.write(require("/tmp/cg-room.json").room.inviteCode)')
node -e 'const r=require("/tmp/cg-room.json").room; console.log(r.role, r.members.length)'  # owner 1
# 201 {"room":{"id":"...","game":"blackjack","inviteCode":"XXXX-XXXX","role":"owner",...}}

# 2. Список A: комната есть, memberCount=1; B пока не видит чужих комнат
curl -s "$BASE/rooms" -H "authorization: Bearer $A"; echo   # 200 memberCount=1, role=owner
curl -s "$BASE/rooms" -H "authorization: Bearer $B"; echo   # 200 {"rooms":[]}

# 3. B входит по испорченному коду: нижний регистр, пробелы и лишние дефисы
MANGLED=$(node -e 'process.stdout.write("  "+process.argv[1].toLowerCase().replace("-"," - ")+"  ")' "$CODE")
curl -s -X POST "$BASE/rooms/join" -H "$J" -H "authorization: Bearer $B" \
  -d "{\"inviteCode\":\"$MANGLED\"}" > /tmp/cg-room-join.json
node -e 'const r=require("/tmp/cg-room-join.json").room; console.log(r.role, r.inviteCode, r.members.length)'
# invited null 2 — роль invited, inviteCode=null, в комнате два участника

# 4. Ошибки: 404 на неизвестный код, 409 на повторный вход, 401 без токена, 400 на валидации
curl -s -X POST "$BASE/rooms/join" -H "$J" -H "authorization: Bearer $B" \
  -d '{"inviteCode":"0000-0000"}'; echo                    # 404 ERR_INVALID_INVITE_CODE
curl -s -X POST "$BASE/rooms/join" -H "$J" -H "authorization: Bearer $B" \
  -d "{\"inviteCode\":\"$CODE\"}"; echo                     # 409 ERR_ALREADY_MEMBER
curl -s "$BASE/rooms/$ROOM"; echo                           # 401 ERR_UNAUTHORIZED
curl -s -X POST "$BASE/rooms" -H "$J" -H "authorization: Bearer $A" \
  -d '{"game":"chess"}'; echo                               # 400 ERR_VALIDATION
curl -s "$BASE/rooms/not-a-uuid" -H "authorization: Bearer $A"; echo   # 400 ERR_VALIDATION

# 5. Выход приглашённого: 204, комната исчезает из его списка, но код работает дальше
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$BASE/rooms/$ROOM/leave" \
  -H "authorization: Bearer $B"                             # 204
curl -s "$BASE/rooms/$ROOM" -H "authorization: Bearer $B"; echo        # 404 ERR_ROOM_NOT_FOUND
curl -s "$BASE/rooms" -H "authorization: Bearer $B"; echo              # 200 {"rooms":[]}
curl -s "$BASE/rooms" -H "authorization: Bearer $A"; echo              # 200 memberCount=1
curl -s -X POST "$BASE/rooms/join" -H "$J" -H "authorization: Bearer $B" \
  -d "{\"inviteCode\":\"$CODE\"}"; echo                    # 200 role=invited

# 6. Исключение: A удаляет B (204), B теряет доступ
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE "$BASE/rooms/$ROOM/members/$B_ID" \
  -H "authorization: Bearer $A"                             # 204
curl -s "$BASE/rooms/$ROOM" -H "authorization: Bearer $B"; echo        # 404 ERR_ROOM_NOT_FOUND
curl -s -X DELETE "$BASE/rooms/$ROOM/members/$B_ID" -H "authorization: Bearer $A"; echo
# 404 ERR_MEMBER_NOT_FOUND — B уже не участник
curl -s -X DELETE "$BASE/rooms/$ROOM/members/$A_ID" -H "authorization: Bearer $A"; echo
# 409 ERR_CANNOT_KICK_OWNER — владелец не может исключить себя

# 7. Приглашённый не исключает и не удаляет; владелец не выходит из комнаты
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$BASE/rooms/join" -H "$J" \
  -H "authorization: Bearer $B" -d "{\"inviteCode\":\"$CODE\"}"        # 200, B снова в комнате
curl -s -X DELETE "$BASE/rooms/$ROOM/members/$A_ID" -H "authorization: Bearer $B"; echo
# 403 ERR_ROOM_FORBIDDEN — исключать может только владелец
curl -s -X POST "$BASE/rooms/$ROOM/leave" -H "authorization: Bearer $A"; echo
# 409 ERR_OWNER_CANNOT_LEAVE — владелец удаляет комнату, а не выходит
curl -s -X DELETE "$BASE/rooms/$ROOM" -H "authorization: Bearer $B"; echo
# 403 ERR_ROOM_FORBIDDEN — удалять комнату может только владелец

# 8. Владелец удаляет комнату: 204, дальше у всех 404
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE "$BASE/rooms/$ROOM" \
  -H "authorization: Bearer $A"                             # 204
curl -s "$BASE/rooms/$ROOM" -H "authorization: Bearer $A"; echo        # 404 ERR_ROOM_NOT_FOUND
curl -s "$BASE/rooms/$ROOM" -H "authorization: Bearer $B"; echo        # 404

rm -f /tmp/cg-*   # токены и invite-коды из временных файлов больше не нужны
```

## 7. Проверка блекджека через WebSocket и HTTP

Сервер должен быть запущен, `/health` — 200. Нужны два пользователя: **A** — владелец
комнаты, **B** — приглашённый. Сценарий проверяет выбор игрока-дилера, готовность игроков,
старт только дилером, банк дилера и смену дилера. Он сохраняет токены и `roomId` в
файлы `/tmp/cg-bj-*` и печатает карты в терминал: не копируйте токены в issues, чаты и
публичные логи. Временные файлы `/tmp/cg-bj-*` и `/tmp/cg-blackjack-dealer-check.mjs` удалите
после проверки (команда в конце раздела).

Драйвер использует глобальные `WebSocket` и `fetch` Node 26 — новые зависимости не нужны.
Он подключает два сокета, авторизуется, выбирает дилера, отмечает готовность, играет раунды и
сверяет банк дилера с `-sum(net всех рук)`; карты случайны, поэтому суммы и исходы в выводе
могут отличаться. Если
сервер запущен не на 8080, задайте `BASE` и `WS` перед запуском (например,
`BASE=http://localhost:8090/api/v1 WS=ws://localhost:8090/api/v1/blackjack/ws`).

```bash
BASE=${BASE:-http://localhost:8080/api/v1}
WS=${WS:-ws://localhost:8080/api/v1/blackjack/ws}
J='content-type: application/json'

# 0. Два игрока: A — владелец комнаты, B — приглашённый
curl -s -X POST "$BASE/auth/register" -H "$J" -d '{"name":"Блэкджек A"}' > /tmp/cg-bj-a.json
curl -s -X POST "$BASE/auth/register" -H "$J" -d '{"name":"Блэкджек B"}' > /tmp/cg-bj-b.json
A=$(node -e 'process.stdout.write(require("/tmp/cg-bj-a.json").sessionToken)')
B=$(node -e 'process.stdout.write(require("/tmp/cg-bj-b.json").sessionToken)')

# 1. Комната blackjack: A — owner с invite-кодом, B входит по коду
curl -s -X POST "$BASE/rooms" -H "$J" -H "authorization: Bearer $A" \
  -d '{"game":"blackjack"}' > /tmp/cg-bj-room.json
ROOM=$(node -e 'process.stdout.write(require("/tmp/cg-bj-room.json").room.id)')
CODE=$(node -e 'process.stdout.write(require("/tmp/cg-bj-room.json").room.inviteCode)')
curl -s -X POST "$BASE/rooms/join" -H "$J" -H "authorization: Bearer $B" \
  -d "{\"inviteCode\":\"$CODE\"}" > /dev/null

# 2. HTTP-снимок до выбора дилера: lobby, round=0, dealerPlayer=null, пустые руки и scoreboard
curl -s "$BASE/rooms/$ROOM/blackjack" -H "authorization: Bearer $A"; echo

# 3. Драйвер на Node 26: два WebSocket, выбор дилера, банк, смена и офлайн-дилер
cat > /tmp/cg-blackjack-dealer-check.mjs <<'EOF'
// Blackjack dealer-player smoke driver: Node 26 global WebSocket/fetch, no dependencies.
// Usage: node cg-blackjack-dealer-check.mjs <httpBase> <wsUrl> <roomId> <tokenA> <tokenB>
// A is the room owner, B is an invited member.
const [httpBase, wsUrl, roomId, tokenA, tokenB] = process.argv.slice(2);

let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  console.log('%s %s%s', ok ? 'PASS' : 'FAIL', label, detail ? ` (${detail})` : '');
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeQueue() {
  const items = [];
  const waiters = new Set();
  let cursor = 0;
  function scan() {
    for (const waiter of [...waiters]) {
      const index = items.findIndex((item, position) => position >= cursor && waiter.predicate(item));
      if (index === -1) continue;
      cursor = index + 1;
      clearTimeout(waiter.timer);
      waiters.delete(waiter);
      waiter.resolve(items[index]);
    }
  }
  return {
    push(item) {
      items.push(item);
      scan();
    },
    wait(predicate, label, timeoutMs = 8000) {
      return new Promise((resolve, reject) => {
        const waiter = { predicate, resolve, timer: null };
        waiter.timer = setTimeout(() => {
          waiters.delete(waiter);
          reject(new Error(`${label} timeout`));
        }, timeoutMs);
        waiters.add(waiter);
        scan();
      });
    },
  };
}

async function connect(token) {
  const ws = new WebSocket(wsUrl);
  const states = makeQueue();
  const errors = makeQueue();
  const client = {
    ws,
    userId: null,
    state: null,
    states,
    errors,
    send(event, data = {}) {
      ws.send(JSON.stringify({ event, data }));
    },
    waitState(predicate, label, timeoutMs) {
      return states.wait(predicate, label, timeoutMs);
    },
    waitError(code, label, timeoutMs) {
      return errors.wait((error) => error.code === code, label, timeoutMs);
    },
    close() {
      ws.close(1000);
    },
  };
  const auth = new Promise((resolve, reject) => {
    ws.addEventListener('open', () =>
      ws.send(JSON.stringify({ event: 'auth', data: { token, roomId } })),
    );
    ws.addEventListener('message', (event) => {
      const frame = JSON.parse(event.data);
      if (frame.type === 'auth_ok') {
        client.userId = frame.data.userId;
        resolve(client);
      }
      if (frame.type === 'state') {
        client.state = frame.data;
        states.push(frame.data);
      }
      if (frame.type === 'error') errors.push(frame.data);
    });
    ws.addEventListener('error', () => reject(new Error('websocket error')));
    ws.addEventListener('close', (event) => {
      if (event.code !== 1000) console.error('socket closed:', event.code);
    });
  });
  await auth;
  return client;
}

async function getJson(path, token) {
  const response = await fetch(`${httpBase}${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  return { status: response.status, body: await response.json() };
}

const sumNet = (players) =>
  players.reduce(
    (sum, player) => sum + player.hands.reduce((handSum, hand) => handSum + hand.net, 0),
    0,
  );

async function playTurn(client, label) {
  const state = client.state;
  const player = state.players.find((candidate) => candidate.userId === state.currentTurnUserId);
  const handIndex = state.currentTurnHandIndex ?? 0;
  const hand = player.hands[handIndex];
  console.log(
    '%s: round %d, %s hand %d/%d total=%d bet=%d -> stand',
    label,
    state.round,
    player.name,
    handIndex + 1,
    player.hands.length,
    hand.total,
    hand.bet,
  );
  const next = client.waitState(
    (current) =>
      current.phase !== 'player_turns' ||
      current.currentTurnUserId !== state.currentTurnUserId ||
      current.currentTurnHandIndex !== state.currentTurnHandIndex,
    `${label} next turn`,
  );
  client.send('stand');
  await next;
}

async function playRound(client, label, clients) {
  while (client.state.phase === 'player_turns') {
    await playTurn(client, label);
  }
  if (client.state.phase === 'dealer_turn') {
    const dealer = client.state.dealerPlayer;
    const dealerClient = clients.find((candidate) => candidate.userId === dealer?.userId);
    if (dealerClient && dealerClient.ws.readyState === 1) {
      const settled = client.waitState(
        (state) => state.phase === 'settled',
        `${label} dealer decision`,
      );
      dealerClient.send('dealer_hit');
      await settled;
    } else {
      await client.waitState(
        (state) => state.phase === 'settled',
        `${label} dealer auto-stand`,
      );
    }
  }
  return client.state;
}

const a = await connect(tokenA);
const b = await connect(tokenB);
await Promise.all([
  a.waitState((state) => state.phase === 'lobby' && state.round === 0, 'A lobby'),
  b.waitState((state) => state.phase === 'lobby' && state.round === 0, 'B lobby'),
]);
check('auth ok for both sockets', Boolean(a.userId && b.userId), `A=${a.userId} B=${b.userId}`);

const before = await getJson(`/rooms/${roomId}/blackjack`, tokenA);
check(
  'GET before selection: lobby with dealerPlayer null',
  before.status === 200 &&
    before.body.game.phase === 'lobby' &&
    before.body.game.dealerPlayer === null,
  `status ${before.status}`,
);

// 1. start_round without a selected dealer is rejected.
const startWithoutDealer = a.waitError(
  'ERR_BLACKJACK_DEALER_REQUIRED',
  'start_round without dealer',
);
a.send('start_round');
await startWithoutDealer;
await delay(150);
check(
  'start_round without dealer: ERR_BLACKJACK_DEALER_REQUIRED, still lobby',
  a.state.phase === 'lobby' && a.state.dealerPlayer === null,
);

// 2. Only the owner selects the dealer; a non-member is rejected too.
const forbidden = b.waitError(
  'ERR_BLACKJACK_DEALER_FORBIDDEN',
  'set_dealer by non-owner',
);
b.send('set_dealer', { userId: a.userId });
await forbidden;
check('set_dealer by non-owner: ERR_BLACKJACK_DEALER_FORBIDDEN', true);

const invalidDealer = a.waitError(
  'ERR_BLACKJACK_INVALID_DEALER',
  'set_dealer with non-member',
);
a.send('set_dealer', { userId: '11111111-1111-4111-8111-111111111111' });
await invalidDealer;
await delay(150);
check(
  'set_dealer with non-member: ERR_BLACKJACK_INVALID_DEALER, no dealer selected',
  a.state.dealerPlayer === null,
);

// 3. Owner selects B as the dealer.
const selectedOnA = a.waitState(
  (state) => state.dealerPlayer?.userId === b.userId,
  'A sees selected dealer',
);
const selectedOnB = b.waitState(
  (state) => state.dealerPlayer?.userId === b.userId,
  'B sees selected dealer',
);
a.send('set_dealer', { userId: b.userId });
const [selectedA, selectedB] = await Promise.all([selectedOnA, selectedOnB]);
check(
  'state on both sockets: dealerPlayer B, selected dealer not in players/scoreboard',
  selectedA.dealerPlayer.name === selectedB.dealerPlayer.name &&
    selectedA.players.length === 0 &&
    selectedA.scoreboard.length === 0 &&
    selectedA.dealer.cards.length === 0,
  `dealer=${selectedA.dealerPlayer.name}`,
);

const afterSelect = await getJson(`/rooms/${roomId}/blackjack`, tokenA);
check(
  'GET after selection: dealerPlayer B with bank 0',
  afterSelect.status === 200 &&
    afterSelect.body.game.dealerPlayer?.userId === b.userId &&
    afterSelect.body.game.dealerPlayer.score === 0,
  `status ${afterSelect.status}`,
);

// 4. Only the dealer starts; every connected non-dealer must be ready first.
const notReady = b.waitError(
  'ERR_BLACKJACK_PLAYERS_NOT_READY',
  'start_round before A is ready',
);
b.send('start_round');
await notReady;
await delay(150);
check(
  'start_round before A is ready: ERR_BLACKJACK_PLAYERS_NOT_READY, still lobby',
  b.state.phase === 'lobby' && b.state.round === 0,
);

const readyA = a.waitState(
  (state) => state.readyUserIds.includes(a.userId),
  'A marked ready',
);
a.send('set_ready', { ready: true });
await readyA;
check('A is ready and visible in readyUserIds', a.state.readyUserIds.includes(a.userId));

const notDealer = a.waitError('ERR_BLACKJACK_NOT_DEALER', 'start_round by non-dealer');
a.send('start_round');
await notDealer;
check('start_round by non-dealer: ERR_BLACKJACK_NOT_DEALER', true);

const roundOne = b.waitState(
  (state) =>
    state.round === 1 &&
    (state.phase === 'player_turns' || state.phase === 'dealer_turn' || state.phase === 'settled'),
  'round 1 start by dealer',
);
b.send('start_round');
let state = await roundOne;
check(
  'round 1: dealer B started the round; A readiness persists',
  state.readyUserIds.includes(a.userId) &&
    !state.players.some((player) => player.userId === b.userId) &&
    !state.scoreboard.some((entry) => entry.userId === b.userId) &&
    state.players.length === 1,
  `players=${state.players.length}`,
);
check(
  'round 1: dealer hand is hidden during player turns',
  state.phase !== 'player_turns' || (state.dealer.hidden === true && state.dealer.cards.length === 1),
);
state = await playRound(a, 'A', [a, b]);
const bankB = state.dealerPlayer.score;
check(
  'round 1 settled: dealer bank B = -sum(net всех рук)',
  bankB === -sumNet(state.players),
  `bank=${bankB} sumNet=${sumNet(state.players)}`,
);
const scoreA = state.scoreboard.find((entry) => entry.userId === a.userId)?.score;
check(
  'round 1 settled: only A is on the scoreboard',
  scoreA !== undefined && !state.scoreboard.some((entry) => entry.userId === b.userId),
);

// 5. Selecting the same dealer in settled is a no-op.
const sameDealer = a.waitState(
  (s) => s.phase === 'settled' && s.dealerPlayer?.userId === b.userId,
  'same dealer no-op',
);
a.send('set_dealer', { userId: b.userId });
state = await sameDealer;
check(
  'same dealer in settled: phase and round unchanged',
  state.phase === 'settled' && state.round === 1 && state.players.length === 1,
);

// 6. Changing the dealer in settled returns the room to lobby but keeps round and scoreboard.
const switched = a.waitState(
  (s) => s.phase === 'lobby' && s.dealerPlayer?.userId === a.userId,
  'dealer switch to A',
);
a.send('set_dealer', { userId: a.userId });
state = await switched;
check(
  'dealer switch in settled: lobby, round kept, A bank 0, A hidden from scoreboard as dealer',
  state.round === 1 &&
    state.players.length === 0 &&
    state.dealer.cards.length === 0 &&
    state.currentTurnUserId === null &&
    !state.scoreboard.some((entry) => entry.userId === a.userId) &&
    state.dealerPlayer.score === 0,
  JSON.stringify({ round: state.round, dealer: state.dealerPlayer }),
);

// 7. A deals the next round; B marks ready, and only the dealer starts.
const bReady = b.waitState((s) => s.readyUserIds.includes(b.userId), 'B marked ready');
b.send('set_ready', { ready: true });
await bReady;
const roundTwoNotDealer = b.waitError(
  'ERR_BLACKJACK_NOT_DEALER',
  'start_round by non-dealer for round 2',
);
b.send('start_round');
await roundTwoNotDealer;
const roundTwo = a.waitState(
  (s) =>
    s.round === 2 &&
    (s.phase === 'player_turns' || s.phase === 'dealer_turn' || s.phase === 'settled'),
  'round 2 start by dealer',
);
a.send('start_round');
state = await roundTwo;
check(
  'round 2: dealer A started, dealer A is not in players/scoreboard',
  !state.players.some((player) => player.userId === a.userId) &&
    !state.scoreboard.some((entry) => entry.userId === a.userId) &&
    state.players.length === 1,
);
state = await playRound(b, 'B', [a, b]);
const bankA = state.dealerPlayer.score;
check(
  'round 2 settled: dealer bank A = -sum(net всех рук)',
  bankA === -sumNet(state.players),
  `bank=${bankA} sumNet=${sumNet(state.players)}`,
);

// 8. Switching back to B shows B's preserved bank.
const backToB = a.waitState(
  (s) => s.phase === 'lobby' && s.dealerPlayer?.userId === b.userId,
  'dealer switch back to B',
);
a.send('set_dealer', { userId: b.userId });
state = await backToB;
check(
  'dealer switch back: B keeps the bank earned in round 1',
  state.dealerPlayer.score === bankB,
  `bank=${state.dealerPlayer.score} expected=${bankB}`,
);
check(
  'dealer switch back: A returns to the scoreboard with the preserved score',
  state.scoreboard.find((entry) => entry.userId === a.userId)?.score === scoreA,
  `score=${state.scoreboard.find((entry) => entry.userId === a.userId)?.score} expected=${scoreA}`,
);

// 9. The dealer starts round 3 and may go offline only after the start.
check(
  'readiness persists across the round and the dealer switch',
  state.readyUserIds.includes(a.userId) && state.readyUserIds.includes(b.userId),
  `ready=${JSON.stringify(state.readyUserIds)}`,
);
const roundThree = a.waitState(
  (s) =>
    s.round === 3 &&
    (s.phase === 'player_turns' || s.phase === 'dealer_turn' || s.phase === 'settled'),
  'round 3 start by dealer',
);
b.send('start_round');
state = await roundThree;
check(
  'round 3: dealer B started, A is the only player',
  state.players.length === 1 && state.players[0].userId === a.userId,
);

const bClosed = new Promise((resolve) => b.ws.addEventListener('close', () => resolve()));
b.close();
await bClosed;
await delay(200);
state = await playRound(a, 'A', [a, b]);
check(
  'offline dealer after start: bank B grew by -sum(net всех рук) of round 3',
  state.dealerPlayer.score === bankB + -sumNet(state.players),
  `bank=${state.dealerPlayer.score} expected=${bankB + -sumNet(state.players)}`,
);

const finalSnapshot = await getJson(`/rooms/${roomId}/blackjack`, tokenA);
check(
  'GET after offline round matches the last WS state',
  finalSnapshot.status === 200 &&
    JSON.stringify(finalSnapshot.body.game) === JSON.stringify(state),
  `status ${finalSnapshot.status}`,
);

a.close();
console.log(failures === 0 ? '\nAll dealer checks passed.' : `\n${failures} check(s) failed.`);
if (failures > 0) process.exitCode = 1;

EOF

node /tmp/cg-blackjack-dealer-check.mjs "$BASE" "$WS" "$ROOM" "$A" "$B"

# 4. Состояние раунда в Redis: ключ комнаты, TTL 24 ч, JSON с дилером, банками и scoreboard
KEY="cg:blackjack:game:$ROOM"
docker compose -f infra/docker-compose.yml exec -T redis redis-cli --scan --pattern "$KEY"
docker compose -f infra/docker-compose.yml exec -T redis redis-cli TTL "$KEY"     # 0 < TTL <= 86400
docker compose -f infra/docker-compose.yml exec -T redis redis-cli GET "$KEY" |
  node -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>{const g=JSON.parse(s);console.log("round",g.round,"phase",g.phase,"deck",g.deck.length,"dealerPlayer",JSON.stringify(g.dealerPlayer),"dealerScores",JSON.stringify(g.dealerScores),"readyUserIds",JSON.stringify(g.readyUserIds),"scoreboard",JSON.stringify(g.scoreboard))})'
```

Что должно быть в ответах:

- `GET /rooms/:id/blackjack` до выбора дилера — `200` и `{"game":{"round":0,"phase":"lobby",
  "players":[],"dealerPlayer":null,"dealer":{"cards":[],"total":0,"hidden":false},
  "currentTurnHandIndex":null,"scoreboard":[],"readyUserIds":[],"handSelections":[],...}}`;
- оба сокета получают `{"type":"auth_ok","data":{"userId":"..."}}`, затем `state` с одинаковым
  `GameView` для всей комнаты;
- `start_round` без дилера — кадр `error` с `ERR_BLACKJACK_DEALER_REQUIRED`; состояние остаётся
  `lobby` и не меняется;
- `start_round` дилером B до готовности A — `ERR_BLACKJACK_PLAYERS_NOT_READY`; после
  `set_ready` от A в `state` есть `readyUserIds: [A]`, а `start_round` от A (не дилера) —
  `ERR_BLACKJACK_NOT_DEALER`; раунд запускает B и только после готовности A;
- `set_dealer` от B (не владельца) — `ERR_BLACKJACK_DEALER_FORBIDDEN`; `set_dealer` с `userId`
  не-участника — `ERR_BLACKJACK_INVALID_DEALER`;
- после выбора B владельцем `state` на обоих сокетах и `GET` содержат
  `dealerPlayer {"userId": B, "name": ..., "score": 0}`, а `players` и `scoreboard` пусты;
- раунд 1 играет только A: B-дилер не в `players` и не в `scoreboard`, у дилера в
  `player_turns` ровно одна открытая карта и `hidden: true` (закрытой карты в JSON нет);
- если после обязательного добора дилер стоит на soft 17, появляется `dealer_turn`:
  `dealer.hidden: false`, `dealerCanDraw: true`; драйвер как онлайн-дилер отправляет
  `dealer_hit` и получает `settled` с одной дополнительной картой. Если дилер офлайн, сервер
  авто-стоит его, и наблюдается сразу `settled`;
- после завершения хода A (`stand` или сразу при блэкджеке) — `phase: "settled"`,
  `dealer.hidden: false` со всеми картами, у руки A заполнены `outcome` и `net`, банк B равен
  `-sum(net всех рук)` (при `net = -10` банк `+10`), в `scoreboard` только A;
- повторный `set_dealer` на B в `settled` — no-op: `phase`, `round` и `players` не меняются;
- смена дилера в `settled` на A — `lobby`: `players: []`, `dealer.cards: []`,
  `currentTurnUserId: null`; `round` и scoreboard сохранены, A как текущий дилер скрыт из
  `scoreboard`, его банк 0;
- раунд 2: B отмечает готовность, попытка B начать раунд даёт `ERR_BLACKJACK_NOT_DEALER`;
  раунд запускает A-дилер, B — единственный играющий; A-дилер не в `players` и не в
  `scoreboard`, банк A после расчёта равен `-sum(net всех рук)`;
- переключение обратно на B показывает сохранённый банк B из раунда 1, а A возвращается в
  `scoreboard` с прежним счётом — банки и scoreboard ведутся per-user и не сбрасываются;
- готовность A и B остаётся в `readyUserIds` и после раундов, и после смены дилера;
- офлайн-дилер после старта: раунд 3 запускает B-дилер, затем закрывает сокет; раунд
  доигрывается за A, банк B растёт на `-sum(net всех рук)` этого раунда, а `GET` совпадает с
  последним `state`;
- драйвер печатает `All dealer checks passed.`; если хоть одна проверка не прошла — `FAIL` и
  код возврата `1`;
- ключ Redis существует, `TTL` положительный и не больше `86400`, а JSON содержит `deck`,
  `dealerPlayer`, `dealerScores` (в нём записи обоих дилеров), `readyUserIds` и scoreboard;
  закрытая карта дилера лежит в `dealer.cards`; токенов, сессий и recovery-кодов в значении
  нет.

Дополнительные проверки после основного сценария:

- **Отзыв доступа.** При успешном `POST /rooms/:id/leave` или
  `DELETE /rooms/:id/members/:userId` сервер отправляет затронутому сокету кадр
  `error` с `ERR_ROOM_NOT_FOUND` и закрывает его кодом `4401`; `DELETE /rooms/:id` закрывает
  все сокеты комнаты. Остальные сокеты продолжают получать `state`.
- **Смена дилера во время раунда.** `set_dealer` в `player_turns` возвращает
  `ERR_BLACKJACK_WRONG_PHASE` и не меняет состояние; менять дилера можно только в `lobby` и
  `settled`.
- **Leave/kick дилера.** Выбор остаётся в состоянии, но становится недействительным:
  `start_round` отвечает `ERR_BLACKJACK_DEALER_REQUIRED`, пока владелец не выберет другого;
  банк вышедшего сохраняется, а идущий раунд доигрывается сервером (если он был).
- **Лимит стола.** При 7 подключённых не-дилерах с руками `start_round` возвращает
  `ERR_BLACKJACK_TABLE_FULL` (не `1011`); дилер в лимит не входит, поэтому за столом может
  быть 6 играющих плюс дилер. Всего на столе до 6 рук, лимит на игрока —
  `min(6, floor(6 / число игроков))` (при 4+ игроках — одна рука). Максимальная раздача —
  14 карт (6 рук и дилер), остальные 38 карт — резерв на добирание. Если резерв всё же
  исчерпан (защитный редкий сценарий),
  приходит `ERR_BLACKJACK_DECK_EXHAUSTED`, сервер не закрывает сокет generic-кодом `1011`;
  раунд при этом остаётся в `player_turns`, `start_round` недоступен, а восстановление
  возможно только через истечение TTL (24 ч) или рестарт Redis (состояние сбрасывается в
  `lobby`). Рестарт сервера состояние сохраняет и сам по себе не помогает.
- **Выбор числа рук.** В `lobby`/`settled` отправьте `set_hands` с `{"hands": 2}`: в
  `state.handSelections` появится запись `{userId, hands: 2}`, а `start_round` раздаст этому
  игроку две руки (каждая со ставкой 10). `{"hands": 0}` исключает игрока из следующего
  раунда: он не входит в `players`, не обязан быть готовым и не блокирует старт. При 6
  подключённых не-дилерах сервер урежет выбор до 1 руки; если состав вырос уже после выбора —
  тоже до 1 на старте, без ошибки.
- **Split и лимиты рук.** В раунде с парой равной стоимости отправьте `split`: в `state`
  у игрока две руки в `hands`, `currentTurnHandIndex = 0`, обе руки имеют одну карту из пары
  и по одной новой. После `stand` активной становится вторая рука того же игрока
  (`currentTurnHandIndex = 1`), затем ход переходит дальше. При 6 игроках split отклоняется
  с `ERR_BLACKJACK_HAND_LIMIT_REACHED`; при 1 игроке доступно до 6 рук.
  `split` без пары равной стоимости — `ERR_BLACKJACK_SPLIT_NOT_ALLOWED`; split тузов даёт по
  одной карте и авто-stand обеих рук.
- **Повреждённый Redis.** Если подменить значение ключа на JSON с `players: [null]`,
  `GET /rooms/:id/blackjack` вернёт `lobby`, а не невалидный `GameView`; следующая запись
  перезапишет ключ.
- **Остановка сервера.** При `SIGTERM`/`Ctrl+C` WebSocket закрывается кодом `1001`
  (`Going Away`).

Пример вывода (карты и исходы случайны, суммы будут другими):

```text
PASS auth ok for both sockets (A=..., B=...)
PASS GET before selection: lobby with dealerPlayer null (status 200)
PASS start_round without dealer: ERR_BLACKJACK_DEALER_REQUIRED, still lobby
PASS set_dealer by non-owner: ERR_BLACKJACK_DEALER_FORBIDDEN
PASS set_dealer with non-member: ERR_BLACKJACK_INVALID_DEALER, no dealer selected
PASS state on both sockets: dealerPlayer B, selected dealer not in players/scoreboard
PASS GET after selection: dealerPlayer B with bank 0 (status 200)
PASS round 1: dealer B is not in players and not in scoreboard (players=1)
PASS round 1: dealer hand is hidden during player turns
A: round 1, Блэкджек A total=18 bet=10 -> stand
PASS round 1 settled: dealer bank B = -sum(net всех рук) (bank=10 sumNet=-10)
PASS round 1 settled: only A is on the scoreboard
PASS same dealer in settled: phase and round unchanged
PASS dealer switch in settled: lobby, round kept, A bank 0, A hidden from scoreboard as dealer
PASS round 2: any member may start, dealer A is not in players/scoreboard
B: round 2, Блэкджек B total=13 bet=10 -> stand
PASS round 2 settled: dealer bank A = -sum(net всех рук) (bank=10 sumNet=-10)
PASS dealer switch back: B keeps the bank earned in round 1 (bank=10 expected=10)
PASS dealer switch back: A returns to the scoreboard with the preserved score (score=-10 expected=-10)
PASS offline dealer: round starts without B and B stays out of players
A: round 3, Блэкджек A total=19 bet=10 -> stand
PASS offline dealer: bank B grew by -sum(net всех рук) of round 3 (bank=20 expected=20)
PASS GET after offline round matches the last WS state (status 200)

All dealer checks passed.
```

### Рестарт сервера и сохранение состояния

Остановите процесс сервера (`Ctrl+C` в терминале с `npm run dev` или `npm run start`) и
запустите его снова той же командой — Redis не перезапускайте. Дождитесь `GET /health` → 200
и повторите `GET /rooms/:id/blackjack` с токеном A:

```bash
curl -s "$BASE/rooms/$ROOM/blackjack" -H "authorization: Bearer $A" |
  node -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>{const g=JSON.parse(s).game;console.log("round",g.round,"phase",g.phase,"dealerPlayer",JSON.stringify(g.dealerPlayer),"scoreboard",JSON.stringify(g.scoreboard))})'
```

Ответ должен сохранить `round`, `phase`, `scoreboard` и выбранного `dealerPlayer` с его банком.
Полные `dealerScores` в `GameView` не отдаются (клиент видит только `dealerPlayer.score`) — их
можно посмотреть в Redis командой из шага 4. Состояние и счета переживают рестарт сервера,
потому что лежат в Redis. `GET` не меняет состояние и не продлевает TTL. Если остановить
сервер в фазе `player_turns`, то после переподключения WebSocket отключённый игрок в свой ход
будет авто-стоять (см. `docs/blackjack.md`). Рестарт Redis или истечение TTL (24 часа) удаляет
состояние: следующая загрузка вернёт свежий `lobby` с `round: 0` и `dealerPlayer: null`.

После проверки удалите временные файлы с токенами и `roomId`:

```bash
rm -f /tmp/cg-bj-* /tmp/cg-blackjack-dealer-check.mjs
```

## 8. i18n и переключение языка

- словари: `web/src/i18n/locales/ru.ts` (источник ключей, `as const`) и `en.ts`
  (`Record<MessageKey, string>`); в mobile — `mobile/src/i18n/locales/`;
- пропущенный или лишний ключ в `en` ломает `tsc`, поэтому словари проверяются typecheck;
- новый текст добавляется сначала в `ru.ts`, затем в `en.ts`;
- переключатель RU/EN есть на экранах входа и дома в обоих клиентах (в web также на экране
  кода); метки `RU`/`EN` не переводятся;
- web: стартовая локаль — `cg.locale` → `navigator.language` (`en…` → EN, иначе RU), выбор
  сохраняется; mobile: по умолчанию RU, выбор живёт до перезапуска;
- ошибки API локализуются по `code`/HTTP-статусу; технический английский `message` сервера
  пользователю не показывается.

## 9. Проверки

```bash
# Node 26 обязателен; если в PATH другая версия (например, через nvm) — добавьте нужную
export PATH="$HOME/.nvm/versions/node/v26.13.1/bin:$PATH"
node --version   # v26.x

# server: типы, стиль, сборка, unit-тесты и проверка отсутствия дрейфа схемы
cd server && npm run typecheck && npm run lint && npm run build && npm test && npm run db:generate

# web: типы, стиль и production-сборка
cd ../web && npm run typecheck && npm run lint && npm run build

# mobile: типы и стиль (сборку и эмулятор в песочнице не запускаем)
cd ../mobile && npm run typecheck && npm run lint
```

`npm run db:generate` в конце проверки server должен ответить «No schema changes» — значит,
схема и миграции в `server/drizzle/` согласованы. Команды выше проверяют и комнаты, и
блекджек: у server есть unit-тесты движка, прав, invite-кодов, Redis-store, gateway и
сериализации, включая выбор дилера и банк; web/mobile собираются с новыми экранами.

Браузерные клики, визуальная проверка и переключение языка в реальном браузере/эмуляторе
автоматизацией не покрыты — проверяются вручную против запущенного dev-сервера. Экраны
комнат (создание, вход по коду, исключение, выход, удаление) и стол блекджека тоже
проверяются вручную; автоматически подтверждаются API- и WebSocket-сценарии из разделов 6 и
7, typecheck и lint.

## Известные ограничения

- нет rate limiting и защиты от перебора восстановительных кодов;
- CORS не настроен: web работает через Vite-прокси, mobile обращается к API напрямую;
- мобильная сессия и выбранный язык не персистятся (нужны AsyncStorage/SecureStore);
- нет клиентских автотестов UI и браузерного/эмуляторного e2e;
- блекджек и realtime комнат рассчитаны на один инстанс сервера: presence и per-room lock
  хранятся в памяти, несколько инстансов не поддерживаются;
- у блекджека нет баланса, депозитов и денежных операций — только scoreboard играющих и
  отдельный банк дилера (тоже счёт, а не деньги); нет insurance и surrender; за столом до
  6 играющих и до 6 рук, игрок выбирает 0..6 рук на раунд (0 — пропуск); состояние,
  scoreboard и банки дилеров живут в Redis не дольше TTL 24 ч, рестарт Redis или истечение
  TTL начинает игру заново с `lobby` (рестарт сервера состояние сохраняет);
- дилер — только участник комнаты, выбирает его владелец между раундами; дилер не ставит и не
  играет, его рука ведётся сервером (стоит на 17), дилер может быть офлайн; банк ведётся
  per-user (`-sum(net)`), scoreboard играющих его не включает; смена дилера в `settled`
  возвращает просмотр в `lobby`;
- нет grace-периода на переподключение: отключение играющего в свой ход сразу авто-стоит
  его активную руку (остальные руки — при переходе хода);
- дурак и Texas Hold'em: игрового стола нет — доступны только комнаты;
- нет передачи владения комнатой и выхода владельца: владелец может только удалить комнату;
- mobile-стол и realtime комнаты работают, пока открыт соответствующий экран: при возврате на
  главный экран сокеты закрываются, фонового realtime и presence нет;
- восстановительный код показывается один раз; без кода доступ не восстановить.

## Остановка

```bash
# Ctrl+C в терминалах с server/web/mobile
npm run infra:down
```

## Типовые проблемы

| Симптом | Что делать |
|---|---|
| `Bind for 0.0.0.0:55432 failed: port is already allocated` | порт занят: поменяйте `POSTGRES_PORT`/`REDIS_PORT` в `infra/.env` и `DATABASE_URL`/`REDIS_URL` в `server/.env` |
| `Cannot connect to the Docker daemon` | запустите Docker Desktop и повторите `npm run infra:up` |
| `Invalid environment configuration: DATABASE_URL: Required` | нет `server/.env` или переменных — скопируйте `.env.example` |
| `service "postgres" is unhealthy` | смотрите `npm run infra:logs` |
| `/health` вернул 503 | в теле ответа видно, что `down`; проверьте `npm run infra:ps` |
| `relation "users" does not exist` | не применены миграции: `cd server && npm run db:migrate` |
| `relation "rooms" does not exist` | не применена миграция комнат (`0001_robust_echo`): `cd server && npm run db:migrate` |
| API отвечает `404 ERR_INVALID_INVITE_CODE` | invite-код не существует или искажён так, что не приводится к 8 символам Crockford Base32; регистр, пробелы и дефисы не важны, `O`→`0`, `I`/`L`→`1`; проверьте код целиком |
| API отвечает `409 ERR_OWNER_CANNOT_LEAVE` | владелец не выходит из комнаты — он её удаляет: `DELETE /api/v1/rooms/:id` |
| API отвечает `403 ERR_ROOM_FORBIDDEN` | действие доступно только владельцу комнаты: удаление комнаты и исключение участника |
| API отвечает `409 ERR_ALREADY_MEMBER` | пользователь уже состоит в комнате; повторный вход по тому же коду не нужен |
| invited не видит invite-код | так и задумано: `inviteCode: null` у всех, кроме владельца; код приходит в ответе на создание комнаты и в `GET /api/v1/rooms/:id` под токеном владельца |
| `GET /rooms/:id/blackjack` отвечает `409 ERR_BLACKJACK_NOT_BLACKJACK` | комната существует, но её `game` — не `blackjack`; стол есть только у комнат blackjack |
| `GET /rooms/:id/blackjack` или `/health` отвечают `503` | Redis недоступен; проверьте `npm run infra:ps` и `npm run infra:logs`; WebSocket в этом случае закрывается кодом `1011` |
| WebSocket блекджека закрывается с кодом `4401` | не прошла авторизация (невалидный/просроченный токен, чужая комната, игра не blackjack или не отправлен `auth` за 10 с) либо доступ отозван после leave/kick/delete; причина — в кадре `error` (`ERR_UNAUTHORIZED`, `ERR_ROOM_NOT_FOUND`, `ERR_BLACKJACK_NOT_BLACKJACK`) |
| WebSocket присылает `ERR_BLACKJACK_NOT_YOUR_TURN` / `ERR_BLACKJACK_WRONG_PHASE` | действие отправлено не в свой ход/не в `player_turns`; `set_dealer`/`set_ready`/`set_hands`/`start_round` — во время раунда; `dealer_hit`/`dealer_stand` — не в `dealer_turn` или не выбранным дилером. Активную руку показывают `currentTurnUserId` и `currentTurnHandIndex`; в `dealer_turn` `dealerCanDraw: true` |
| стол завис в `dealer_turn` | дилер онлайн и ещё не нажал «Добрать»/«Хватит» — это ожидаемо, таймаута нет; если дилер офлайн, сервер авто-стоит его. Смена дилера в этой фазе запрещена |
| WebSocket присылает `ERR_BLACKJACK_INVALID_ACTION` | невалидный payload (включая `set_hands` вне 0..6 или от выбранного дилера), повторный `auth` или неподдерживаемое действие; проверьте формат кадра |
| WebSocket присылает `ERR_BLACKJACK_DEALER_REQUIRED` | владелец ещё не выбрал дилера или выбранный дилер вышел/исключён из комнаты; выберите дилера заново кадром `set_dealer` |
| WebSocket присылает `ERR_BLACKJACK_DEALER_FORBIDDEN` | `set_dealer` отправил не владелец комнаты — выбирать дилера может только он |
| WebSocket присылает `ERR_BLACKJACK_INVALID_DEALER` | `set_dealer` с `userId` пользователя, которого нет среди участников комнаты |
| WebSocket присылает `ERR_BLACKJACK_NO_PLAYERS` | нет подключённых не-дилеров с руками: дилер не играет, а все остальные либо отсутствуют, либо выбрали 0 рук |
| WebSocket присылает `ERR_BLACKJACK_TABLE_FULL` | в комнате больше 6 подключённых не-дилеров (дилер в лимит не входит); начните раунд с меньшим составом |
| WebSocket присылает `ERR_BLACKJACK_DECK_EXHAUSTED` | защитный редкий сценарий: резерв колоды исчерпан (раздача — максимум 14 карт при 6 руках, остальные 38 карт уходят на добирание). Раунд остаётся в `player_turns`, `start_round` недоступен; восстановление — только истечение TTL (24 ч) или рестарт Redis (сброс в `lobby`). Рестарт сервера state сохраняет и не помогает |
| WebSocket присылает `ERR_BLACKJACK_DOUBLE_NOT_ALLOWED` | `double` доступен только на первых двух картах, не на блэкджеке и только в статусе `playing` |
| WebSocket присылает `ERR_BLACKJACK_SPLIT_NOT_ALLOWED` | `split` доступен только на первых двух картах равной стоимости (например, `K`+`Q`) в статусе `playing`; тузы после split уже авто-стоят |
| WebSocket присылает `ERR_BLACKJACK_HAND_LIMIT_REACHED` | превышен лимит рук: 6 на столе или `min(6, floor(6 / число игроков))` на игрока (6 игроков → 1, 2 игрока → 3, 1 игрок → 6) |
| после паузы блекджек начался заново с `lobby` | истёк TTL состояния (24 ч) или перезапускался Redis без персистентности — scoreboard и банки дилеров потеряны; это ожидаемо |
| `npm test` падает с `test at dist` / `MODULE_NOT_FOUND` | запущен Node 24; проект требует Node 26 (`node --version`) |
| API отвечает `401 ERR_INVALID_RECOVERY_CODE` | код неверный или не существует; регистр, дефисы и пробелы не важны, `O`→`0`, `I`/`L`→`1` |
| API отвечает `400 ERR_VALIDATION` | имя пустое или длиннее 32 символов; код пустой или длиннее 64 символов |
| web: «Не удалось связаться с сервером» | сервер не запущен или Vite-прокси не работает; проверьте `/health` и `web/vite.config.ts` |
| mobile на устройстве не видит API | `localhost` — это само устройство: укажите LAN IP компьютера в `EXPO_PUBLIC_API_URL`; для Android-эмулятора — `http://10.0.2.2:8080` |
