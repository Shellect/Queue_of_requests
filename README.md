# Очередь обращений

Сервис принимает обращения, ставит их в очередь и показывает статус обработки. Стек: FastAPI, PostgreSQL, ARQ/Redis, React. Интерфейс на русском.

## Запуск

Нужны Docker, Docker Compose и Node.js для сборки фронтенда.

```bash
cp .env.example .env
cd frontend
npm install
npm run build
cd ..
docker compose up -d db
docker compose -f docker-compose.migrations.yml run --rm migrate
docker compose up --build
```

После старта:

- интерфейс: [http://localhost:8080](http://localhost:8080)
- OpenAPI: [http://localhost:8000/docs](http://localhost:8000/docs)
- API напрямую: `http://localhost:8000/api/requests`

Миграция вынесена в отдельный `docker-compose.migrations.yml`: она использует сеть `queue_net` и настройки БД из общего `.env`. Повторный `upgrade head` безопасен.

Тесты:

```bash
docker compose run --rm api pytest
```

Локальный `docker compose` подхватывает `docker-compose.override.yml`: код `backend/app` монтируется в контейнер, API перезапускается через `--reload`, образ `api` собирается с pytest. Production-запуск без override:

```bash
docker compose -f docker-compose.yml up --build -d
```

Пауза воркера на стенде — 2–5 секунд (`WORK_MIN_SECONDS` / `WORK_MAX_SECONDS`).

Чтобы вручную получить статус `failed`, временно включите стендовый флаг и пересоздайте воркер:

```bash
# в .env: WORKER_FORCE_ERROR=true
docker compose up -d --force-recreate worker
```

Это не поле API: клиент по-прежнему не задаёт статус. После проверки верните `WORKER_FORCE_ERROR=false`.

## Решения и компромиссы

- **ARQ вместо Celery.** Для одной задачи `process_request` достаточно Redis-очереди с `max_tries` и `Retry(defer=...)`. Celery потребовал бы больше обвязки без выигрыша для этого сценария.
- **Polling вместо websocket.** Список и открытая карточка опрашиваются раз в 2 секунды, пока есть `queued` или `processing`. Для стенда этого достаточно, отдельный канал событий не нужен.
- **Статус меняет только воркер.** `POST /api/requests` всегда создаёт `queued`. Переходы идут через одну доменную функцию; недопустимый переход — `InvalidTransition` и HTTP 409. Клиент не может перепрыгнуть очередь.
- **Один составной индекс** `(status, created_at DESC)` закрывает фильтр списка и сортировку.
- **Идемпотентность.** `job_id` равен id обращения, поэтому повторный enqueue не плодит вторую задачу. Воркер берёт строку `SELECT … FOR UPDATE`; повторная доставка при `processing` продолжает ту же запись; `done` и `failed` не перезаписываются.
- **Очередь через порт.** HTTP зависит от `enqueue(request_id)`, а не от ARQ напрямую. Если Redis недоступен, сохранение откатывается и клиент получает 503.
- **Одна миграция Alembic.** Схема не создаётся через `create_all` при старте API.

## Что не успели и почему

- **Аутентификация.** Задание описывает очередь обращений без пользователей и ролей; вход не нужен для проверки потока статусов.
- **Websocket.** Для стенда выбран polling: меньше движущихся частей при том же наблюдаемом результате.
- **Метрики.** Нет Prometheus/OpenTelemetry: достаточно логов воркера, `/health` и `/docs`.
- **Выкладка не на localhost.** Compose рассчитан на локальный стенд: пароли из `.env.example`, порты наружу, без TLS и внешнего reverse proxy.

## Что сделано с ИИ и как проверено

Реализация выполнена в Cursor по `docs/PLAN.md`: этапы, решения и проверки фиксировались в плане и в git.

Проверено так:

- `docker compose run --rm api pytest` — переходы статусов, ошибка воркера, интеграция API.
- `docker compose up --build` после отдельной миграции — UI, API, PostgreSQL, Redis и воркер.
- Ручной сценарий: создать обращение и дождаться `done`; отдельно получить `failed` через `WORKER_FORCE_ERROR`; проверить пустой список, ошибку API и фильтр по статусу. Интерфейс открывался в Edge на `http://localhost:8080`.
