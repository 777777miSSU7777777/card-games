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

У каждого проекта свой `package.json`, `package-lock.json` и `node_modules`; общего workspace нет.

## Требования

- Node.js 26 LTS (npm входит в поставку);
- Docker — для PostgreSQL и Redis.

## Быстрый старт

```bash
# PostgreSQL и Redis одной командой
cp infra/.env.example infra/.env
npm run infra:up

# Сервер (порт 8080)
cd server
cp .env.example .env
npm install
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

`GET http://localhost:8080/health` возвращает `{"status":"ok","database":"up","redis":"up"}`.
`DATABASE_URL` и `REDIS_URL` в `server/.env` должны совпадать с портами из `infra/.env`.

Подробная инструкция по запуску всех частей — [`docs/run.md`](./docs/run.md).

## Команды

Внутри каждого проекта: `npm run lint`, `npm run typecheck`, `npm run format`.

- server: `npm run dev` (watch), `npm run build`, `npm run start`, `npm run db:generate`,
  `npm run db:migrate`;
- web: `npm run dev`, `npm run build`, `npm run preview`;
- mobile: `npm run start`, `npm run android`, `npm run ios`, `npm run web`.

Порты: server 8080, web 5173, PostgreSQL 55432, Redis 56379.

Инфраструктура (из корня): `npm run infra:up`, `npm run infra:ps`, `npm run infra:logs`,
`npm run infra:down`.

Остановить инфраструктуру: `npm run infra:down` (данные PostgreSQL в томе сохраняются;
`docker compose -f infra/docker-compose.yml down -v` удалит том; Redis без персистентности).

## Правила работы

Процесс разработки, требования к коммитам и определение готовности — в [`AGENTS.md`](./AGENTS.md).
