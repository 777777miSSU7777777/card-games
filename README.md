# card-games

Внутренняя платформа карточных игр: blackjack, дурак и Texas Hold'em (web + mobile).
Продуктовые, архитектурные и технические решения — в [`docs/`](./docs/00-overview.md).

## Статус

Инициализированы три самостоятельных проекта `server`, `web`, `mobile` — первый шаг P0
по [`docs/04-plan.md`](./docs/04-plan.md). На сервере: NestJS + Fastify, конфиг из env через
Zod, JSON-логи, `GET /health`, единый формат ошибок `application/problem+json`; схема БД v0
с миграциями Drizzle и аутентификация по инвайтам (Argon2id, JWT ES256 в `httpOnly` cookie):
регистрация, вход, выход, `GET /me`, создание инвайтов админом. Стенд `app + PostgreSQL`
поднимается через Docker Compose. Запускаемых web и mobile и WebSocket пока нет — это
следующие шаги спринта 1.

## Требования

- Node.js 26 LTS — версия зафиксирована в `.nvmrc` (`nvm install 26`);
- pnpm 12 — ставится глобально: `npm install -g pnpm@12.23.0` (в Node 26 Corepack больше
  не поставляется).

## Структура

```
server/          NestJS: REST + WebSocket + игры + таймеры
web/             React + Vite SPA
mobile/          Expo + React Native
docs/            источник истины по продукту и архитектуре
```

Проекты независимы: нет pnpm workspace и Turborepo, исходники проектов не импортируются друг
в друга. Общий код (движки правил, протокол, клиентский слой, i18n) живёт внутри проекта,
которому он нужен, копируется или выносится в версионируемые пакеты через приватный registry.
Отдельных библиотек-проектов нет. У каждого проекта свой `node_modules` и `pnpm-lock.yaml`.

## Команды

Выполняются внутри каталога нужного проекта:

```bash
cd server            # или web, mobile
pnpm install
pnpm lint
pnpm typecheck
```

Сервер дополнительно: `pnpm test`, `pnpm build`, `pnpm start` и `pnpm start:dev` —
последний запускает watch-режим: `tsc-watch` пересобирает `dist/` при изменениях и
перезапускает процесс. Приложение слушает порт 8080 по умолчанию (переопределяется через
`PORT`). `GET /health` доступен без версии API, остальные маршруты — под `/api/v1`.

Миграции БД (PostgreSQL 18):

```bash
cd server
cp .env.example .env   # один раз; проверьте DATABASE_URL и пути к ключам
pnpm db:generate       # после правки src/infra/db/schema.ts
pnpm db:migrate        # применить миграции из drizzle/
```

`.env` читают и сервер (`pnpm start`), и `drizzle-kit`. Для JWT нужна пара ES256-ключей
(инструкция также в `.env.example`):

```bash
cd server
mkdir -p keys
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out keys/jwt-private.pem
openssl pkey -in keys/jwt-private.pem -pubout -out keys/jwt-public.pem
```

Первый админ создаётся идемпотентным seed-скриптом (нужен собранный `dist/`):

```bash
cd server
pnpm build
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='change-me-123' pnpm db:seed:admin
```

Дальше админ входит (`POST /api/v1/auth/login`) и создаёт инвайты
(`POST /api/v1/admin/invites`), игрок регистрируется (`POST /api/v1/auth/register`).

## Стенд в Docker

PostgreSQL 18 и сервер поднимаются одной командой. Нужны JWT-ключи (см. выше) и `infra/.env`:

```bash
cp infra/.env.example infra/.env   # вписать POSTGRES_PASSWORD
cd infra
docker compose up -d --build
curl http://localhost:8080/health
```

Миграции применяются при старте контейнера `app`. Первый админ создаётся внутри контейнера:

```bash
docker compose exec -e ADMIN_EMAIL=admin@example.com -e ADMIN_PASSWORD='change-me-123' \
  app node dist/infra/db/seed-admin.js
```

Логи — `docker compose logs -f app`; остановка — `docker compose down` (`-v` удалит том БД).
`postgres` наружу не публикуется, порт приложения — `${APP_PORT:-8080}`.

## Разработка с локальным watch

Для правок кода образ пересобирать не нужно: PostgreSQL живёт в Docker, сервер запускается
локально с hot-reload.

```bash
cp infra/.env.example infra/.env   # один раз, сюда же POSTGRES_PASSWORD
cd infra
docker compose -f docker-compose.dev.yml up -d postgres

cd ../server
cp .env.example .env               # DATABASE_URL должен совпадать с infra/.env
pnpm db:migrate
pnpm start:dev
```

`pnpm start:dev` пересобирает `dist/` и перезапускает процесс при изменениях в `src/`.
При изменении схемы — `pnpm db:generate`, затем `pnpm db:migrate`. Остановить БД:
`docker compose -f docker-compose.dev.yml down` (`-v` удалит dev-том).

По умолчанию postgres публикуется на порту 55432 (меняется через `POSTGRES_PORT` в
`infra/.env`); `DATABASE_URL` в `server/.env` должен указывать на тот же порт.

Установить зависимости сразу во всех проектах:

```bash
for project in server web mobile; do
  (cd "$project" && pnpm install)
done
```

Web и mobile пока без тестов и сборки: они появятся вместе с каркасами Vite и Expo.

## Правила работы

Процесс разработки, требования к коммитам и определение готовности — в [`AGENTS.md`](./AGENTS.md).
