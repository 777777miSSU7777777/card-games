# card-games

Внутренняя платформа карточных игр: blackjack, дурак и Texas Hold'em (web + mobile).
Продуктовые, архитектурные и технические решения — в [`docs/`](./docs/00-overview.md).

## Статус

Инициализированы три самостоятельных проекта `server`, `web`, `mobile` — первый шаг P0
по [`docs/04-plan.md`](./docs/04-plan.md). На сервере поднят каркас NestJS + Fastify:
конфиг из env, JSON-логи, `GET /health`, единый формат ошибок `application/problem+json`
и первые тесты на Vitest. Схема БД v0 и миграции Drizzle готовы, но процесс к БД пока не
подключён. Запускаемых web и mobile, Docker Compose и CI пока нет — это следующие шаги
спринта 1.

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
cp .env.example .env   # один раз; проверьте DATABASE_URL
pnpm db:generate       # после правки src/infra/db/schema.ts
pnpm db:migrate        # применить миграции из drizzle/
```

`.env` пока читает только `drizzle-kit`; подключение БД к процессу сервера — следующий шаг.

Установить зависимости сразу во всех проектах:

```bash
for project in server web mobile; do
  (cd "$project" && pnpm install)
done
```

Web и mobile пока без тестов и сборки: они появятся вместе с каркасами Vite и Expo.

## Правила работы

Процесс разработки, требования к коммитам и определение готовности — в [`AGENTS.md`](./AGENTS.md).
