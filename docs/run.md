# Локальный запуск

## Требования

- Node.js 26 LTS и pnpm 12 (в Node 26 нет Corepack: `npm install -g pnpm@12.23.0`);
- Docker Desktop для PostgreSQL и Redis.

Команды выполняются из корня репозитория, если не указано иное.

## 1. База и Redis

```bash
cp infra/.env.example infra/.env   # один раз
pnpm infra:up
```

`pnpm infra:up` — это `docker compose -f infra/docker-compose.yml up -d --wait`:
команда возвращается, когда PostgreSQL и Redis прошли healthcheck. Пароль и порты
задаются в `infra/.env`.

| Команда | Что делает |
|---|---|
| `pnpm infra:ps` | статус контейнеров |
| `pnpm infra:logs` | логи в реальном времени (`Ctrl+C` для выхода) |
| `pnpm infra:down` | остановить контейнеры (данные PostgreSQL в томе сохраняются) |

Удалить данные PostgreSQL: `docker compose -f infra/docker-compose.yml down -v`.
Redis без персистентности — данные теряются при рестарте.

Порты по умолчанию: **PostgreSQL 55432**, **Redis 56379**. Меняются через
`POSTGRES_PORT` и `REDIS_PORT` в `infra/.env` — после этого поправьте `server/.env`.

## 2. Backend

```bash
cd server
cp .env.example .env      # один раз, при необходимости поправьте порты
pnpm install
pnpm dev
```

- `pnpm dev` — watch-режим: пересборка `dist/` и перезапуск при изменениях;
- `pnpm build && pnpm start` — сборка и запуск без watch;
- проверка: `GET http://localhost:8080/health` → `{"status":"ok","database":"up","redis":"up"}`;
- если что-то недоступно, `/health` вернёт 503 с пометкой `database`/`redis: down`;
- `DATABASE_URL` и `REDIS_URL` в `server/.env` должны смотреть на порты из `infra/.env`;
- другие команды: `pnpm lint`, `pnpm typecheck`, `pnpm db:generate`, `pnpm db:migrate`.

Сервер не поднимется без `DATABASE_URL` и `REDIS_URL` — конфиг валидируется при старте.

## 3. Web

```bash
cd web
pnpm install
pnpm dev     # http://localhost:5173
pnpm build   # typecheck + сборка в dist/
```

## 4. Mobile

```bash
cd mobile
pnpm install
pnpm start   # Expo dev server: QR-код для Expo Go
pnpm android # или pnpm ios — запуск на эмуляторе/симуляторе
```

Нужен Expo Go на устройстве либо эмулятор Android / симулятор iOS. Сборки в сторы
не настроены.

## Остановка

```bash
# Ctrl+C в терминалах с server/web/mobile
pnpm infra:down
```

## Типовые проблемы

| Симптом | Что делать |
|---|---|
| `Bind for 0.0.0.0:55432 failed: port is already allocated` | порт занят: поменяйте `POSTGRES_PORT`/`REDIS_PORT` в `infra/.env` и `DATABASE_URL`/`REDIS_URL` в `server/.env` |
| `Cannot connect to the Docker daemon` | запустите Docker Desktop и повторите `pnpm infra:up` |
| `Invalid environment configuration: DATABASE_URL: Required` | нет `server/.env` или переменных — скопируйте `.env.example` |
| `service "postgres" is unhealthy` | смотрите `pnpm infra:logs` |
| `/health` вернул 503 | в теле ответа видно, что `down`; проверьте `pnpm infra:ps` |
