# card-games

Внутренняя платформа карточных игр: blackjack, дурак и Texas Hold'em (web + mobile).

## Статус

Инициализированы каркасы без игровой реализации: сервер отвечает `/health` с проверкой
PostgreSQL и Redis, web и mobile запускаются с экранами-заглушками. Игровой логики,
авторизации и API пока нет; Drizzle настроен, таблицы появятся вместе с первой сущностью.

## Структура

```
server/   NestJS + Fastify, PostgreSQL (pg + Drizzle), Redis (ioredis), GET /health
web/      React + Vite + Redux Toolkit + Mantine
mobile/   React Native (Expo) + TypeScript
infra/    docker-compose.yml: PostgreSQL 18 + Redis 8
docs/     инструкции (локальный запуск)
```

У каждого проекта свой `package.json`, lockfile и `node_modules`; общего workspace нет.

## Требования

- Node.js 26 LTS;
- pnpm 12 — ставится глобально: `npm install -g pnpm@12.23.0` (в Node 26 Corepack больше
  не поставляется);
- Docker — для PostgreSQL и Redis.

## Быстрый старт

```bash
# PostgreSQL и Redis одной командой
cp infra/.env.example infra/.env
pnpm infra:up

# Сервер (порт 8080)
cd server
cp .env.example .env
pnpm install
pnpm dev

# Web (порт 5173)
cd ../web
pnpm install
pnpm dev

# Mobile (Expo dev server)
cd ../mobile
pnpm install
pnpm start
```

`GET http://localhost:8080/health` возвращает `{"status":"ok","database":"up","redis":"up"}`.
`DATABASE_URL` и `REDIS_URL` в `server/.env` должны совпадать с портами из `infra/.env`.

Подробная инструкция по запуску всех частей — [`docs/run.md`](./docs/run.md).

## Команды

Внутри каждого проекта: `pnpm lint`, `pnpm typecheck`, `pnpm format`.

- server: `pnpm dev` (watch), `pnpm build`, `pnpm start`, `pnpm db:generate`, `pnpm db:migrate`;
- web: `pnpm dev`, `pnpm build`, `pnpm preview`;
- mobile: `pnpm start`, `pnpm android`, `pnpm ios`, `pnpm web`.

Порты: server 8080, web 5173, PostgreSQL 55432, Redis 56379.

Инфраструктура (из корня): `pnpm infra:up`, `pnpm infra:ps`, `pnpm infra:logs`,
`pnpm infra:down`.

Остановить инфраструктуру: `pnpm infra:down` (данные PostgreSQL в томе сохраняются;
`docker compose -f infra/docker-compose.yml down -v` удалит том; Redis без персистентности).

## Правила работы

Процесс разработки, требования к коммитам и определение готовности — в [`AGENTS.md`](./AGENTS.md).
