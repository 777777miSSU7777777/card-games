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
  нужен, а WebSocket блекджека идёт через тот же прокси;
- базовый URL API — `import.meta.env.VITE_API_URL ?? '/api/v1'`; CORS на сервере не настроен;
- сессия: токен в `localStorage` (`cg.session-token`), восстановительный код не персистится;
- язык: RU/EN на экранах входа, кода и дома; по умолчанию `cg.locale`, иначе
  `navigator.language` (`en…` → EN, остальные → RU); выбор сохраняется в `cg.locale`;
- стол блекджека появляется в открытой комнате с `game: "blackjack"`; он сам открывает
  WebSocket, переподключается с задержкой 1–30 с и закрывает соединение при выходе из
  комнаты. Ошибки локализованы (RU/EN) по коду из кадра `error`.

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
комнаты, **B** — приглашённый. Сценарий печатает токены, `roomId` и карты в терминал: не
копируйте их в issues, чаты и публичные логи. Временные файлы `/tmp/cg-bj-*` и
`/tmp/cg-blackjack-check.mjs` удалите после проверки (команда в конце раздела).

Драйвер использует глобальные `WebSocket` и `fetch` Node 26 — новые зависимости не нужны.
Он подключает два сокета, авторизуется, начинает раунды и отправляет доступные действия
(`hit`/`stand`/`double`), пока все три не будут проверены; карты случайны, поэтому точные
суммы и порядок действий в выводе могут отличаться.

```bash
BASE=http://localhost:8080/api/v1
WS=ws://localhost:8080/api/v1/blackjack/ws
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

# 2. HTTP-снимок до раунда: lobby, round=0, пустые руки и scoreboard
curl -s "$BASE/rooms/$ROOM/blackjack" -H "authorization: Bearer $A"; echo

# 3. Драйвер на Node 26: два WebSocket, auth, start_round, hit/stand/double и сверка с GET
cat > /tmp/cg-blackjack-check.mjs <<'EOF'
// Minimal blackjack smoke driver: uses Node 26 global WebSocket and fetch, no dependencies.
const [httpBase, wsUrl, roomId, tokenA, tokenB] = process.argv.slice(2);

function connect(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const client = {
      ws,
      userId: null,
      state: null,
      states: [],
      cursor: 0,
      waiters: [],
      send(event) {
        ws.send(JSON.stringify({ event, data: {} }));
      },
      waitState(predicate, timeoutMs = 8000) {
        return new Promise((res, rej) => {
          const check = () => {
            while (client.cursor < client.states.length) {
              const state = client.states[client.cursor++];
              if (predicate(state)) {
                cleanup();
                res(state);
                return;
              }
            }
          };
          const cleanup = () => {
            clearTimeout(timer);
            client.waiters = client.waiters.filter((waiter) => waiter !== check);
          };
          const timer = setTimeout(() => {
            cleanup();
            rej(new Error('state timeout'));
          }, timeoutMs);
          client.waiters.push(check);
          check();
        });
      },
      close() {
        ws.close(1000);
      },
    };
    ws.addEventListener('open', () =>
      ws.send(JSON.stringify({ event: 'auth', data: { token, roomId } })),
    );
    ws.addEventListener('message', (event) => {
      const frame = JSON.parse(event.data);
      if (frame.type === 'auth_ok') client.userId = frame.data.userId;
      if (frame.type === 'state') {
        client.state = frame.data;
        client.states.push(frame.data);
        for (const waiter of [...client.waiters]) waiter();
      }
      if (frame.type === 'error') console.error('error frame:', frame.data.code, frame.data.message);
    });
    ws.addEventListener('error', () => reject(new Error('websocket error')));
    ws.addEventListener('close', (event) => {
      if (event.code !== 1000) console.error('socket closed:', event.code);
    });
    resolve(client);
  });
}

const waitLobby = (client) => client.waitState((state) => state.phase === 'lobby' && state.round === 0);
const a = await connect(tokenA);
const b = await connect(tokenB);
await Promise.all([waitLobby(a), waitLobby(b)]);
console.log('auth ok: A=%s B=%s; both see lobby, round=0', a.userId, b.userId);

const byUser = new Map([
  [a.userId, a],
  [b.userId, b],
]);
const used = new Set();

function chooseAction(player) {
  if (!used.has('hit') && player.cards.length === 2 && player.total <= 11) return 'hit';
  if (!used.has('double') && player.cards.length === 2 && player.total < 21) return 'double';
  return 'stand';
}

async function playRound() {
  while (a.state.phase === 'player_turns') {
    const state = a.state;
    const player = state.players.find((candidate) => candidate.userId === state.currentTurnUserId);
    const action = chooseAction(player);
    used.add(action);
    console.log(
      'round %d: %s total=%d bet=%d -> %s',
      state.round,
      player.name,
      player.total,
      player.bet,
      action,
    );
    const next = a.waitState(
      (current) =>
        current.phase !== 'player_turns' ||
        current.currentTurnUserId !== player.userId ||
        current.players.find((candidate) => candidate.userId === player.userId)?.cards.length !==
          player.cards.length,
    );
    byUser.get(player.userId).send(action);
    await next;
  }
}

for (let attempt = 0; attempt < 5 && used.size < 3; attempt += 1) {
  const { phase } = a.state;
  if (phase === 'lobby' || phase === 'settled') {
    const started = a.waitState(
      (state) => state.phase === 'player_turns' || state.phase === 'settled',
    );
    a.send('start_round');
    await started;
  }
  await playRound();
}

const finalState = a.state;
console.log(
  'final: round=%d phase=%s dealer.hidden=%s dealer.total=%d',
  finalState.round,
  finalState.phase,
  finalState.dealer.hidden,
  finalState.dealer.total,
);
console.log('actions used:', [...used].join(','));
for (const player of finalState.players) {
  console.log('player %s outcome=%s net=%d', player.name, player.outcome, player.net);
}
console.log(
  'scoreboard:',
  finalState.scoreboard.map((entry) => `${entry.name}=${entry.score}`).join(', '),
);

const response = await fetch(`${httpBase}/rooms/${roomId}/blackjack`, {
  headers: { authorization: `Bearer ${tokenA}` },
});
const snapshot = await response.json();
console.log(
  'GET /rooms/:id/blackjack -> %d, snapshot matches last WS state: %s',
  response.status,
  JSON.stringify(snapshot.game) === JSON.stringify(finalState),
);
if (used.size < 3) process.exitCode = 1;

a.close();
b.close();
EOF

node /tmp/cg-blackjack-check.mjs "$BASE" "$WS" "$ROOM" "$A" "$B"

# 4. Состояние раунда в Redis: ключ комнаты, TTL 24 ч, JSON с колодой и scoreboard
KEY="cg:blackjack:game:$ROOM"
docker compose -f infra/docker-compose.yml exec -T redis redis-cli --scan --pattern "$KEY"
docker compose -f infra/docker-compose.yml exec -T redis redis-cli TTL "$KEY"     # 0 < TTL <= 86400
docker compose -f infra/docker-compose.yml exec -T redis redis-cli GET "$KEY" |
  node -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>{const g=JSON.parse(s);console.log("round",g.round,"phase",g.phase,"deck",g.deck.length,"scoreboard",JSON.stringify(g.scoreboard))})'
```

Что должно быть в ответах:

- `GET /rooms/:id/blackjack` до старта — `200` и `{"game":{"round":0,"phase":"lobby",
  "players":[],"dealer":{"cards":[],"total":0,"hidden":false},"scoreboard":[],...}}`;
- оба сокета получают `{"type":"auth_ok","data":{"userId":"..."}}`, затем `state` с одинаковым
  `GameView` для всей комнаты;
- после `start_round` — `phase: "player_turns"`, у каждого игрока две карты, в
  `dealer.cards` ровно одна открытая карта и `dealer.hidden: true` (закрытой карты в JSON нет);
- `hit`/`stand`/`double` принимаются только в свой ход; `double` увеличивает `bet` до 20,
  даёт одну карту и сразу завершает ход; на 21 и переборе ход завершается автоматически;
- после последнего действия — `phase: "settled"`, `dealer.hidden: false` со всеми картами,
  у игроков заполнены `outcome` и `net`, scoreboard содержит суммы (может быть отрицательной);
- последний `state` по WebSocket совпадает с `GET /rooms/:id/blackjack` — драйвер печатает
  `snapshot matches last WS state: true`;
- драйвер печатает `actions used:` со всеми тремя действиями (порядок зависит от карт; если
  оба игрока получили блэкджек, раунд завершается без действий, и драйвер начинает следующий);
- ключ Redis существует, `TTL` положительный и не больше `86400`, а JSON содержит `deck` и
  закрытую карту дилера; токенов, сессий и recovery-кодов в значении нет.

Дополнительные проверки после основного сценария:

- **Отзыв доступа.** При успешном `POST /rooms/:id/leave` или
  `DELETE /rooms/:id/members/:userId` сервер отправляет затронутому сокету кадр
  `error` с `ERR_ROOM_NOT_FOUND` и закрывает его кодом `4401`; `DELETE /rooms/:id` закрывает
  все сокеты комнаты. Остальные сокеты продолжают получать `state`.
- **Лимит стола.** При 13 подключённых участниках `start_round` возвращает
  `ERR_BLACKJACK_TABLE_FULL` (не `1011`); 12 игроков раздаются, 26 карт остаются резервом.
  При 12 игроках добор дилера обычно укладывается в этот резерв. Если резерв всё же исчерпан
  (защитный редкий сценарий), приходит `ERR_BLACKJACK_DECK_EXHAUSTED`, сервер не закрывает
  сокет generic-кодом `1011`; раунд при этом остаётся в `player_turns`, `start_round`
  недоступен, а восстановление возможно только через истечение TTL (24 ч) или рестарт Redis
  (состояние сбрасывается в `lobby`). Рестарт сервера состояние сохраняет и сам по себе не
  помогает.
- **Повреждённый Redis.** Если подменить значение ключа на JSON с `players: [null]`,
  `GET /rooms/:id/blackjack` вернёт `lobby`, а не невалидный `GameView`; следующая запись
  перезапишет ключ.
- **Остановка сервера.** При `SIGTERM`/`Ctrl+C` WebSocket закрывается кодом `1001`
  (`Going Away`).

Пример вывода (карты и исходы случайны, суммы будут другими):

```text
round 1: Блэкджек A total=18 bet=10 -> double
round 1: Блэкджек B total=19 bet=10 -> stand
round 2: Блэкджек A total=9 bet=10 -> hit
round 2: Блэкджек A total=13 bet=10 -> stand
final: round=2 phase=settled dealer.hidden=false dealer.total=20
actions used: double,stand,hit
player Блэкджек A outcome=win net=20
player Блэкджек B outcome=lose net=-10
scoreboard: Блэкджек A=20, Блэкджек B=-10
GET /rooms/:id/blackjack -> 200, snapshot matches last WS state: true
```

### Рестарт сервера и сохранение состояния

Остановите процесс сервера (`Ctrl+C` в терминале с `npm run dev` или `npm run start`) и
запустите его снова той же командой — Redis не перезапускайте. Дождитесь `GET /health` → 200
и повторите `GET /rooms/:id/blackjack` с токеном A:

```bash
curl -s "$BASE/rooms/$ROOM/blackjack" -H "authorization: Bearer $A" |
  node -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>{const g=JSON.parse(s).game;console.log("round",g.round,"phase",g.phase,"scoreboard",JSON.stringify(g.scoreboard))})'
```

Ответ должен сохранить `round`, `phase` и `scoreboard` — состояние и счёт переживают рестарт
сервера, потому что лежат в Redis. `GET` не меняет состояние и не продлевает TTL. Если
остановить сервер в фазе `player_turns`, то после переподключения WebSocket отключённый игрок
в свой ход будет авто-стоять (см. `docs/blackjack.md`). Рестарт Redis или истечение TTL
(24 часа) удаляет состояние: следующая загрузка вернёт свежий `lobby` с `round: 0`.

После проверки удалите временные файлы с токенами и `roomId`:

```bash
rm -f /tmp/cg-bj-* /tmp/cg-blackjack-check.mjs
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
блекджек: у server есть unit-тесты движка, прав, invite-кодов, Redis-store и сериализации,
web/mobile собираются с новыми экранами.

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
- блекджек рассчитан на один инстанс сервера: presence и per-room lock хранятся в памяти,
  несколько инстансов не поддерживаются; mobile вне scope — стол есть только в web;
- у блекджека нет баланса, депозитов и денежных операций — только scoreboard; нет split,
  insurance и surrender; состояние и scoreboard живут в Redis не дольше TTL 24 ч, рестарт
  Redis или истечение TTL начинает игру заново с `lobby` (рестарт сервера состояние сохраняет);
- нет grace-периода на переподключение: отключение в свой ход сразу авто-стоит игрока;
- дурак и Texas Hold'em: игрового стола нет — доступны только комнаты;
- нет передачи владения комнатой и выхода владельца: владелец может только удалить комнату;
- состав комнаты обновляется не realtime: после leave/kick сокеты отозваны, но остальные
  участники видят новый состав после перезапроса; realtime есть только у стола блекджека;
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
| WebSocket присылает `ERR_BLACKJACK_NOT_YOUR_TURN` / `ERR_BLACKJACK_WRONG_PHASE` | действие отправлено не в свой ход или не в `player_turns`; ход показывает `currentTurnUserId` в `GameView` |
| WebSocket присылает `ERR_BLACKJACK_TABLE_FULL` | в комнате больше 12 подключённых игроков; начните раунд с меньшим составом |
| WebSocket присылает `ERR_BLACKJACK_DECK_EXHAUSTED` | защитный редкий сценарий: резерв колоды исчерпан (до 26 карт при полном столе из 12 игроков). Раунд остаётся в `player_turns`, `start_round` недоступен; восстановление — только истечение TTL (24 ч) или рестарт Redis (сброс в `lobby`). Рестарт сервера state сохраняет и не помогает |
| WebSocket присылает `ERR_BLACKJACK_DOUBLE_NOT_ALLOWED` | `double` доступен только на первых двух картах, не на блэкджеке и только в статусе `playing` |
| после паузы блекджек начался заново с `lobby` | истёк TTL состояния (24 ч) или перезапускался Redis без персистентности — scoreboard потерян; это ожидаемо |
| `npm test` падает с `test at dist` / `MODULE_NOT_FOUND` | запущен Node 24; проект требует Node 26 (`node --version`) |
| API отвечает `401 ERR_INVALID_RECOVERY_CODE` | код неверный или не существует; регистр, дефисы и пробелы не важны, `O`→`0`, `I`/`L`→`1` |
| API отвечает `400 ERR_VALIDATION` | имя пустое или длиннее 32 символов; код пустой или длиннее 64 символов |
| web: «Не удалось связаться с сервером» | сервер не запущен или Vite-прокси не работает; проверьте `/health` и `web/vite.config.ts` |
| mobile на устройстве не видит API | `localhost` — это само устройство: укажите LAN IP компьютера в `EXPO_PUBLIC_API_URL`; для Android-эмулятора — `http://10.0.2.2:8080` |
