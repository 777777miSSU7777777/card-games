# Локальный запуск

## Требования

- Node.js 26 LTS (npm входит в поставку);
- Docker Desktop для PostgreSQL и Redis.

Команды выполняются из корня репозитория, если не указано иное.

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
npm run dev
```

- `npm run dev` — watch-режим: пересборка `dist/` и перезапуск при изменениях;
- `npm run build && npm run start` — сборка и запуск без watch;
- проверка: `GET http://localhost:8080/health` → `{"status":"ok","database":"up","redis":"up"}`;
- если что-то недоступно, `/health` вернёт 503 с пометкой `database`/`redis: down`;
- `DATABASE_URL` и `REDIS_URL` в `server/.env` должны смотреть на порты из `infra/.env`;
- другие команды: `npm run lint`, `npm run typecheck`, `npm run db:generate`,
  `npm run db:migrate`.

Сервер не поднимется без `DATABASE_URL` и `REDIS_URL` — конфиг валидируется при старте.

## 3. Web

```bash
cd web
npm install
npm run dev     # http://localhost:5173
npm run build   # typecheck + сборка в dist/
```

## 4. Mobile

```bash
cd mobile
npm install
npm run start   # Expo dev server: QR-код для Expo Go
npm run android # или npm run ios — запуск на эмуляторе/симуляторе
```

Нужен Expo Go на устройстве либо эмулятор Android / симулятор iOS. Сборки в сторы
не настроены.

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
