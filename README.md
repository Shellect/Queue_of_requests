# Очередь обращений

Сервис принимает обращения, ставит их в очередь и показывает, как меняется статус обработки. Пользователь создаёт заявку в браузере, API сохраняет её в PostgreSQL и кладёт задачу в Redis, воркер забирает задачу и переводит обращение по цепочке статусов. Интерфейс на русском.

Поток простой:

1. `POST /api/requests` создаёт запись со статусом `queued`. При создании клиент статус не задаёт.
2. API ставит задачу `process_request` с `job_id`, равным id обращения.
3. Воркер ждёт 20 секунд, пока обращение в `queued`, затем переводит его в `processing`, ждёт 30–45 секунд и завершает `done` либо, после последней неудачной попытки, `failed` с причиной. За это время статус можно сменить кнопкой.
4. Страница опрашивает список раз в 2 секунды, пока на экране есть `queued` или `processing`.
5. В интерфейсе статус можно сменить кнопкой: `PATCH /api/requests/{id}` принимает следующий допустимый статус. Недопустимый переход возвращает 409.

Допустимы только переходы `queued → processing → done` и `queued → processing → failed`. Любой другой переход — доменная ошибка и HTTP 409. Повторная доставка той же задачи не создаёт вторую строку и не перезаписывает терминальный статус.

## Архитектура

Стенд состоит из пяти контейнеров. Браузер видит только nginx: статику UI и прокси `/api`. API и воркер собраны из одного образа, отличаются командой запуска.

```mermaid
flowchart LR
    Browser["Браузер :8080"]
    Web["web / nginx"]
    API["api / FastAPI"]
    Worker["worker / ARQ"]
    DB[("PostgreSQL")]
    Redis[("Redis")]

    Browser --> Web
    Web -->|"статика"| Browser
    Web -->|"/api"| API
    API --> DB
    API -->|"enqueue job_id=id"| Redis
    Worker --> Redis
    Worker -->|"FOR UPDATE"| DB
```

Слои бэкенда разделены по ответственности:

| Слой | Где лежит | Роль |
| --- | --- | --- |
| HTTP | `backend/app/api/requests.py` | Создание, список, карточка, смена статуса. На создание статус не принимается. |
| Схемы | `backend/app/schemas.py` | `title` и `description` на вход, карточка и страница списка на выход. |
| Домен | `backend/app/domain/` | Статусы, матрица переходов, `InvalidTransition`. |
| Сервисы | `backend/app/services/` | Создание записи и жизненный цикл статуса. |
| Очередь | `backend/app/queue.py` | Порт `enqueue(request_id)`; HTTP не вызывает ARQ напрямую. |
| Воркер | `backend/app/worker.py` | Захват строки, пауза, `done` / retry / `failed`. |
| Схема БД | `backend/migrations/` | Одна ревизия Alembic. |
| Фикстуры | `backend/fixtures/`, `backend/app/load_fixtures.py` | Статический демо-снимок всех статусов. Загрузка отдельной командой, без постановки в Redis. |

Создание обращения идёт так: сначала commit строки `queued`, затем постановка задачи. Если Redis недоступен, строка удаляется и клиент получает 503. Так в базе не остаётся запись без задачи, а воркер не видит задачу раньше самой строки.

```mermaid
sequenceDiagram
    participant UI
    participant API
    participant DB
    participant Redis
    participant Worker

    UI->>API: POST /api/requests
    API->>DB: INSERT status=queued
    API->>Redis: process_request job_id=id
    API-->>UI: 201
    Worker->>Worker: пауза 20 с, пока queued
    Worker->>DB: SELECT FOR UPDATE
    Worker->>DB: queued → processing
    Worker->>Worker: пауза 30–45 с
    Worker->>DB: processing → done или failed
    UI->>API: GET /api/requests
```

Воркер при доставке задачи:

1. Если статус ещё `queued`, ждёт `QUEUE_DELAY_SECONDS` без блокировки строки.
2. Берёт строку `FOR UPDATE`.
3. `queued` переводит в `processing` и коммитит до паузы.
4. `processing` продолжает ту же строку.
5. `done` и `failed` не трогает.
6. При ошибке до последней попытки поднимает `Retry(defer=2**job_try)` и оставляет `processing`.
7. На последней попытке пишет `failed`, причину и лог с id обращения.

Интерфейс — одна страница: форма, фильтр, карточки, боковая карточка обращения. Список и открытая карточка опрашиваются раз в 2 секунды, пока статус активный.

## Стек и почему он выбран

| Слой | Выбор | Зачем |
| --- | --- | --- |
| API | Python 3.12, FastAPI, Pydantic v2, uvicorn | OpenAPI и `/docs` появляются из тех же схем, что проверяют тело запроса. 422 на кривые поля — штатный ответ фреймворка. |
| Данные | PostgreSQL 16, SQLAlchemy 2, asyncpg, Alembic | Нужны транзакции, `SELECT … FOR UPDATE` и enum статусов. Alembic фиксирует схему отдельно от старта API. |
| Очередь | ARQ + Redis | Для одной задачи достаточно `job_id`, `max_tries` и `Retry(defer=…)`. Celery для этого сценария тяжелее без выигрыша. |
| UI | Vite, React, TypeScript | Одна страница без роутера: форма, фильтр, карточки, polling. TypeScript держит контракт ответа API. |
| Стенд | Docker Compose, nginx | `db`, `redis`, `api`, `worker` и `web` поднимаются вместе. Браузер ходит только на порт 8080: nginx отдаёт сборку и проксирует `/api`. |

Дополнительные решения, которые следуют из этого стека:

- Статус меняется только через одну доменную функцию: воркер и `PATCH /api/requests/{id}`. Перепрыгнуть очередь нельзя: недопустимый переход даёт 409.
- Список фильтруется и сортируется одним индексом `(status, created_at DESC)`.
- Идемпотентность держится на `job_id = id обращения` и блокировке строки в воркере.
- HTTP зависит от порта `enqueue(request_id)`, а не от ARQ напрямую. Если Redis недоступен, сохранение откатывается и клиент получает 503.
- Конфиг читается только из окружения. В репозитории лежит `.env.example`, файл `.env` в git не попадает.

## Запуск

Нужны Docker, Docker Compose и Node.js для сборки фронтенда. Poetry на хост ставить не нужно.

Скопируйте стендовые переменные и соберите интерфейс:

```bash
cp .env.example .env
cd frontend
npm install
npm run build
cd ..
```

Поднимите PostgreSQL, накатите схему и запустите остальные сервисы:

```bash
docker compose up -d db
docker compose -f docker-compose.migrations.yml run --rm migrate
docker compose up --build
```

Демо-обращения загружаются отдельной командой после миграции:

```bash
docker compose -f docker-compose.fixtures.yml run --rm fixtures
```

После старта:

- интерфейс: [http://localhost:8080](http://localhost:8080)
- OpenAPI: [http://localhost:8000/docs](http://localhost:8000/docs)
- API напрямую: `http://localhost:8000/api/requests`
- проверка живости API: `http://localhost:8000/health`

Порты стенда: UI `8080`, API `8000`, PostgreSQL `5432`, Redis `6379`.

`docker compose up` без `-f` подхватывает `docker-compose.override.yml`: код `backend/app` монтируется в контейнер, API работает с `--reload`. Воркер ARQ после правок нужно перезапустить вручную. Образ без исходников и без reload:

```bash
docker compose -f docker-compose.yml up --build -d
```

Тесты идут в том же compose, на отдельной базе `queue_test`:

```bash
docker compose run --rm api pytest
```

На стенде воркер ждёт 20 секунд в `queued` (`QUEUE_DELAY_SECONDS`) и 30–45 секунд в `processing` (`WORK_MIN_SECONDS` / `WORK_MAX_SECONDS`), чтобы статус можно было сменить кнопкой. Чтобы автоматически получить `failed`, временно поставьте в `.env` `WORKER_FORCE_ERROR=true` и пересоздайте воркер:

```bash
docker compose up -d --force-recreate worker
```

Это флаг окружения, не поле API. После проверки верните `WORKER_FORCE_ERROR=false`.

Остановить стенд: `docker compose down`. Данные Postgres и Redis живут в томах, пока их не удалить через `docker compose down -v`.

## Управление зависимостями

Бэкенд и фронтенд ведутся раздельно. Образы приложения Poetry не содержат.

### Бэкенд

Источник правды — `backend/pyproject.toml` и `backend/poetry.lock`. Из lock собираются файлы для `pip`:

- `backend/requirements.lock` — runtime-зависимости API, воркера и миграций, с хешами;
- `backend/requirements-dev.lock` — runtime плюс pytest, pytest-asyncio и httpx.

Poetry запускается только в инструментальном контейнере:

```bash
docker compose -f docker-compose.poetry.yml run --rm poetry lock
docker compose -f docker-compose.poetry.yml run --rm poetry check --lock
docker compose -f docker-compose.poetry.yml run --rm poetry export --format requirements.txt --output requirements.lock --only main
docker compose -f docker-compose.poetry.yml run --rm poetry export --format requirements.txt --output requirements-dev.lock --with dev
docker compose -f docker-compose.poetry.yml run --rm poetry add <пакет>
docker compose -f docker-compose.poetry.yml run --rm poetry update
```

`poetry add`, `poetry lock` и `poetry update` ходят в индекс пакетов, поэтому для них контейнеру нужна сеть. Проверка уже записанного lock (`poetry check --lock`) сети не требует.

После обновления lock пересоберите образы: `docker compose up --build`. Установка в образ идёт через `pip install --require-hashes`, поэтому `requirements.lock` и `requirements-dev.lock` должны совпадать с `poetry.lock`.

Основные runtime-пакеты: FastAPI, uvicorn, SQLAlchemy 2, Alembic, asyncpg, greenlet, pydantic-settings, ARQ, redis.

### Фронтенд

Зависимости фиксируются в `frontend/package.json` и `frontend/package-lock.json`.

```bash
cd frontend
npm install
npm run typecheck
npm run build
```

`npm run build` пишет статику в `frontend/dist`. Сервис `web` монтирует этот каталог и `frontend/nginx.conf`. Отдельного Dockerfile для nginx нет: используется `nginx:alpine`. После правок UI сборку нужно повторить, иначе контейнер продолжит отдавать старый `dist`.

Для локальной вёрстки без Docker можно запустить `npm run dev`: Vite проксирует `/api` на `http://localhost:8000`.

## Миграции

Схема живёт в одной ревизии Alembic: `backend/migrations/versions/0001_create_requests.py`. Других ревизий нет. API при старте таблицы не создаёт: без миграции `POST /api/requests` не к чему писать.

Ревизия создаёт:

- enum `request_status`: `queued`, `processing`, `done`, `failed`;
- таблицу `requests` с UUID, `title`, `description`, статусом, `error_reason`, `created_at` и `updated_at` (`timestamptz`, default `now()`);
- индекс `(status, created_at DESC)`.

Alembic читает `DATABASE_URL` из настроек приложения, а не из `alembic.ini`. Миграции запускаются отдельным compose-файлом, в своей сети основного стенда:

```bash
docker compose up -d db
docker compose -f docker-compose.migrations.yml run --rm migrate
```

Контейнер `migrate` собирается из таргета `migrations`, ждёт PostgreSQL и выполняет `alembic upgrade head`. Повторный запуск безопасен: если ревизия уже применена, схема не меняется. Сеть `queue_net` должна уже существовать, поэтому сначала поднимается `db` из основного `docker-compose.yml`.

Тесты не используют рабочую базу `queue`. Фикстура создаёт `queue_test` в том же PostgreSQL и накатывает ту же ревизию Alembic.

Новую ревизию имеет смысл добавлять только если меняется схема. Для текущего задания схема закрыта одной миграцией.

## Фикстуры

Демо-набор лежит в `backend/fixtures/requests.json`: восемь русскоязычных обращений с фиксированными UUID, по два на каждый статус `queued`, `processing`, `done` и `failed`. У `failed` заполнен `error_reason`, у остальных статусов причина пустая. Это статический снимок для интерфейса: загрузчик пишет строки в PostgreSQL и не ставит задачи в Redis. Иначе воркер сразу перевёл бы `queued` и `processing` в терминальный статус.

Загрузка идёт отдельным compose-файлом, по тому же принципу, что и миграции. Фикстуры не входят в `docker-compose.yml` и не стартуют вместе с API:

```bash
docker compose up -d db
docker compose -f docker-compose.migrations.yml run --rm migrate
docker compose -f docker-compose.fixtures.yml run --rm fixtures
```

Контейнер `fixtures` собирается из таргета `fixtures` (`runtime` плюс каталог `fixtures`), ждёт PostgreSQL и выполняет `python -m app.load_fixtures`. Сначала проверяется, что таблица `requests` уже есть. Затем строки вставляются через `INSERT ... ON CONFLICT (id) DO UPDATE`. Повторный запуск обновляет только эти восемь демо-строк и не трогает обращения, созданные через API. Сеть `queue_net` должна уже существовать, поэтому сначала поднимается `db` из основного `docker-compose.yml`.

## Решения и компромиссы

- **ARQ вместо Celery.** В сервисе одна задача `process_request`. ARQ даёт Redis-очередь, `max_tries` и `Retry(defer=2**job_try)` без отдельного брокера Celery, beat и лишней конфигурации.
- **Polling вместо websocket.** Статус меняется за несколько секунд, страница и так открыта у оператора. Опрос раз в 2 секунды проще сопровождать, чем канал событий, и его достаточно, чтобы увидеть `queued`, `processing` и терминальный статус.
- **Статус меняется через домен.** `POST /api/requests` всегда создаёт `queued`. Дальше статус двигает воркер или кнопка в интерфейсе через `PATCH /api/requests/{id}`. Переходы собраны в `change_status()`: разрешены только три шага, остальное — `InvalidTransition` и HTTP 409. Перепрыгнуть очередь нельзя.
- **Одна точка смены статуса.** HTTP, воркер и тесты переходов вызывают один доменный сервис. Повторный вход в `processing` считается продолжением той же строки, а не новым переходом.
- **Идемпотентность очереди и строки.** `job_id` равен id обращения, поэтому повторный enqueue не ставит вторую задачу. Воркер блокирует строку `FOR UPDATE`; терминальные `done` и `failed` не перезаписываются.
- **Компенсирующий откат при недоступном Redis.** Сначала сохраняется строка, потом задача. Если брокер недоступен, строка удаляется и API отвечает 503. Запись без задачи на стенде не остаётся.
- **Порт очереди вместо прямой зависимости от ARQ.** HTTP знает только `enqueue(request_id)`. В тестах порт подменяется, поэтому интеграционные проверки API не зависят от брокера.
- **Один составной индекс** `(status, created_at DESC)` закрывает фильтр списка и сортировку. Отдельные индексы на каждое поле не нужны.
- **Миграция отдельно от `docker compose up`.** Схему можно накатить и проверить до старта API и воркера. `create_all` при старте приложения не используется.
- **Фикстуры отдельно от старта стенда.** Демо-обращения нужны для UI, но не должны появляться при каждом `docker compose up`. Отдельный контейнер пишет статический снимок всех статусов и не ставит задачи в Redis, поэтому воркер не сдвигает `queued` и `processing`.
- **Один образ для API и воркера.** Общий код и зависимости, разные команды: `uvicorn` и `arq`. Poetry остаётся только в инструментальном таргете и в runtime-образ не попадает.
- **nginx как единая точка входа.** Браузеру не нужен отдельный URL бэкенда и CORS. `/api` проксируется на контейнер `api`, имя резолвится заново после recreate.
- **Конфиг только из окружения.** Пароли и URL не зашиты в код. Стендовые значения лежат в `.env.example`.

## Скриншоты

Снимки сделаны на локальном стенде: интерфейс на [http://localhost:8080](http://localhost:8080), схема API на [http://localhost:8000/docs](http://localhost:8000/docs).

Главный экран: форма создания, фильтр по статусу и лента обращений. У карточки `failed` видна причина ошибки.

![Главный экран очереди обращений](docs/screenshots/ui-main.png)

Пока воркер обрабатывает заявку, карточка показывает статус «В обработке», список обновляется сам.

![Обращение в статусе «В обработке»](docs/screenshots/ui-processing.png)

OpenAPI описывает предметные ручки `/api/requests`, включая `PATCH` смены статуса, и служебный `GET /health`.

![Документация API /docs](docs/screenshots/api-docs.png)

## Что не вошло и почему

- **Аутентификация.** В задании нет пользователей и ролей; для проверки потока статусов вход не нужен.
- **Websocket.** Выбран polling: меньше движущихся частей при том же наблюдаемом результате.
- **Метрики.** Достаточно логов воркера, `/health` и `/docs`.
- **Выкладка вне localhost.** Compose рассчитан на локальный стенд: пароли из `.env.example`, порты наружу, без TLS.

## Что сделано с ИИ и как проверено

Реализация выполнена в Cursor по `docs/PLAN.md`: этапы, решения и проверки фиксировались в плане и в git.

Проверено так:

- `docker compose run --rm api pytest` — переходы статусов, ошибка воркера, интеграция API.
- `docker compose up --build` после отдельной миграции — UI, API, PostgreSQL, Redis и воркер.
- `docker compose -f docker-compose.fixtures.yml run --rm fixtures` — демо-строки всех статусов в `GET /api/requests`; повторный запуск не увеличивает `total`.
- Ручной сценарий в браузере: создать обращение и дождаться `done`; отдельно получить `failed` через `WORKER_FORCE_ERROR`; проверить пустой список, ошибку API и фильтр по статусу.
