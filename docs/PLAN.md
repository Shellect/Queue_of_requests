# Очередь обращений

Сервис с нуля: FastAPI + PostgreSQL + ARQ/Redis + React. Один `docker compose up` поднимает API, БД, Redis, воркер и интерфейс; миграции запускаются отдельным `docker-compose.migrations.yml`, демо-фикстуры — отдельным `docker-compose.fixtures.yml`.

Стек выбран так, чтобы OpenAPI, ретраи и один `docker compose up` получились без лишней обвязки:

- API: Python 3.12, FastAPI, SQLAlchemy 2, Alembic, Pydantic v2
- Очередь: ARQ + Redis (ретрай через `Retry(defer=...)`, `job_id` = id обращения)
- БД: PostgreSQL 16
- UI: Vite, React, TypeScript, русский интерфейс
- Конфиг только из окружения, в репозитории лежит `.env.example`, не `.env`

## Поток

```mermaid
sequenceDiagram
    participant UI
    participant API
    participant DB
    participant Redis
    participant Worker
    UI->>API: POST /api/requests
    API->>DB: insert status=queued
    API->>Redis: enqueue job_id=request_id
    API-->>UI: 201
    Worker->>DB: queued to processing FOR UPDATE
    Worker->>Worker: sleep 2-5s
    Worker->>DB: processing to done or failed
    UI->>API: GET /api/requests poll
```

Допустимые переходы: `queued → processing → done` и `queued → processing → failed`. Любой другой переход — исключение домена, HTTP **409**. Кривые поля тела — **422** (штатный ответ FastAPI). Повторная доставка задачи при уже `processing` продолжает ту же строку и не создаёт вторую. Терминальные `done` и `failed` задача не трогает.

## API

Ресурс `/api/requests`, схема на `/docs` и `/openapi.json`.

- `POST /api/requests` — `{ "title", "description" }`, статус всегда `queued`, ответ 201. Пустой title или слишком длинные поля — 422.
- `GET /api/requests?status=&limit=&offset=` — фильтр по статусу, сортировка `created_at DESC`, тело `{ items, total, limit, offset }`. `limit` по умолчанию 20, максимум 100.
- `GET /api/requests/{id}` — карточка, 404 если нет.
- `GET /health` — для healthcheck, не часть предметного API.

Клиент не выставляет статус сам: смена статуса только у воркера через доменный сервис. Так нельзя перепрыгнуть очередь. Тест переходов вызывает тот же сервис и проверяет, что обработчик приложения отдаёт 409.

## Данные

Одна миграция Alembic: таблица `requests`.

- `id` UUID PK
- `title` varchar(200), `description` text
- `status` enum `queued | processing | done | failed`
- `error_reason` text, nullable
- `created_at`, `updated_at` timestamptz, default `now()`
- индекс `(status, created_at DESC)` под фильтр и сортировку списка

`updated_at` обновляется в сервисе при каждой смене статуса. Миграция запускается отдельно (`docker compose -f docker-compose.migrations.yml run --rm migrate`), затем стартует API (`uvicorn`). Отдельных ручных миграций нет.

Демо-данные живут отдельно от схемы: `backend/fixtures/requests.json` и загрузчик `python -m app.load_fixtures`. Это статический снимок для UI, не Alembic-ревизия.

## Очередь и воркер

При создании API кладёт задачу `process_request(request_id)` с `job_id=str(id)`, поэтому повторный enqueue того же id не плодит вторую задачу.

Воркер:

1. `SELECT … FOR UPDATE`. Если `done` или `failed` — выход. Если `queued` — переход в `processing` и commit. Если уже `processing` — та же строка, без insert.
2. Пауза 2–5 с (`WORK_MIN_SECONDS` / `WORK_MAX_SECONDS`, в тестах 0).
3. Успех — `done`. Исключение: пока попытка не последняя, `raise Retry(defer=2**job_try)` (backoff, статус остаётся `processing`). На последней попытке — `failed`, `error_reason` = текст ошибки, `logger.exception` с id.

`max_tries` по умолчанию 3. Идемпотентность: одна строка на обращение, терминальный статус не перезаписывается.

В тесте ошибки сон и «поломка» подменяются: задача падает на финальной попытке, в БД `failed` и непустая причина. Отдельного секретного поля в API для этого нет.

## Frontend

Одна страница:

- форма создания (title, description) и сообщение об ошибке валидации
- фильтр по статусу
- список карточек; клик открывает карточку с причиной ошибки для `failed`
- polling раз в 2 с, пока на экране есть `queued` или `processing`
- отдельные состояния: загрузка, пустой список, ошибка сети

Nginx в контейнере `web` раздаёт сборку и проксирует `/api` на API, поэтому браузеру не нужен отдельный URL бэкенда.

## Запуск

`docker-compose.yml`: сервисы `db`, `redis`, `api`, `worker`, `web`.

- Образ API общий для `api` и `worker`, команда воркера другая.
- Пароль БД и URL только из переменных, значения для локального стенда — в `.env.example` (`postgres` / `postgres` как стендовые, не боевые секреты). `.env` в `.gitignore`.
- `docker compose up --build` поднимает сервисы; миграция выполняется отдельным `docker-compose.migrations.yml` до старта API, воркер ждёт Redis и БД.
- Демо-обращения загружаются отдельно: `docker compose -f docker-compose.fixtures.yml run --rm fixtures`. В основной `up` они не входят.

Порты: UI `8080`, API `8000`, Postgres `5432`, Redis `6379`.

### Docker: принятые решения

- Единственный Dockerfile — `backend/Dockerfile` (контекст сборки `./backend`), таргеты `poetry`, `deps`, `runtime`, `migrations`, `fixtures`, `test`. Корневой `Dockerfile` удалён как дубликат и не использовался compose-файлами.
- `runtime` работает от непривилегированного пользователя `app` и содержит `HEALTHCHECK` на `GET /health`; в `docker-compose.yml` healthcheck не дублируется. Таргеты `migrations` и `fixtures` наследуют `runtime`. Для копирования файлов они временно переключаются на `root`.
- `docker-compose.yml` — production-вариант: код зашивается в образ через `COPY app ./app`, исходники в `api` и `worker` не монтируются.
- `docker-compose.override.yml` — локальная разработка, подхватывается автоматически при `docker compose up`: монтируется только `./backend/app:/app/app:ro`, поэтому `Dockerfile`, `pyproject.toml`, `poetry.lock` и `requirements.lock` не попадают в `/app`, а `/opt/venv` не перекрывается. Для `api` включается `uvicorn --reload`; воркер ARQ после правок перезапускается вручную. Production-запуск — явно с `-f`: `docker compose -f docker-compose.yml up --build -d`.
- Отдельного Dockerfile для nginx нет: сервис `web` использует `nginx:alpine` и монтирует `frontend/nginx.conf` и собранный `frontend/dist` (read-only). Сборка фронтенда выполняется на хосте до запуска.

## Тесты

Pytest в `backend/tests`. Прогон: `docker compose run --rm api pytest` (БД и Redis из compose). Сон воркера в тестах отключён через env.

- `backend/tests/test_status_transitions.py` — матрица разрешённых и запрещённых переходов; запрещённый даёт 409.
- `backend/tests/test_worker_error.py` — падение задачи переводит строку в `failed`, пишет причину; повторный запуск не создаёт вторую строку; терминальный статус не меняется.
- `backend/tests/test_api_integration.py` — create, 422, список с фильтром и пагинацией, карточка, 404. Постановка в очередь подменяется портом, чтобы тест проверял API и БД, а не брокер.

Схема в фикстуре поднимается той же миграцией Alembic на отдельной тестовой БД `queue_test`, которую фикстура создаёт в Postgres из `DATABASE_URL`.

## README

`README.md` на русском. Кроме четырёх блоков из задания в нём есть архитектура, стек, зависимости, миграции, фикстуры и скриншоты:

- запуск (`docker compose up --build`, отдельная миграция, отдельная загрузка фикстур, тесты, `/docs`)
- решения: ARQ вместо Celery, polling вместо websocket, статус меняет только воркер, один составной индекс, идемпотентность через `job_id` и `FOR UPDATE`, фикстуры отдельно от старта стенда
- не вошло и почему: аутентификация, websocket, метрики, выкладка не на localhost
- что сделано с ИИ (реализация в Cursor) и как проверено: pytest, `docker compose up`, загрузка фикстур, ручной сценарий в браузере (создать обращение, дождаться `done`, отдельно убедиться в `failed`)

## Этапы

Каждый этап заканчивается проверяемым результатом. Задачи внутри этапа идут по порядку.

### Этап 1. Каркас бэкенда ✅ выполнено

Результат: приложение стартует локально в контейнере и отвечает на `GET /health`. Секретов в репозитории нет.

1. Создать каталоги `backend/app`, `backend/tests`, `frontend`.
2. Зафиксировать зависимости: FastAPI, uvicorn, SQLAlchemy 2, Alembic, asyncpg, pydantic-settings, ARQ, redis, httpx, pytest, pytest-asyncio.
3. Описать настройки из окружения: `DATABASE_URL`, `REDIS_URL`, `WORK_MIN_SECONDS`, `WORK_MAX_SECONDS`, `MAX_TRIES`.
4. Добавить `.env.example` со стендовыми значениями и `.gitignore` для `.env`, `__pycache__`, `node_modules`, `dist`.
5. Собрать приложение FastAPI с `GET /health` (CORS не нужен: nginx проксирует `/api` на API).

Фактическая реализация и решения:
- Зависимости ведутся через Poetry 2 (`backend/pyproject.toml` в формате PEP 621 + `backend/poetry.lock`); для сборки образов из lock экспортируется `backend/requirements.lock` (`poetry export --only main`, с `--require-hashes`).
- Poetry не ставится на хост и не попадает в образы приложения: он живёт только в таргете `poetry` multistage `backend/Dockerfile`. Управление зависимостями — через `docker-compose.poetry.yml` (`poetry lock`, `poetry check --lock`, `poetry export`, `poetry add`, `poetry update`).
- В `backend/Dockerfile` заложены таргеты `poetry`, `deps`, `runtime`, `migrations`; для миграций заранее создан самостоятельный `docker-compose.migrations.yml` (внешняя сеть `queue_net`, общий `.env`, ожидание PostgreSQL).
- `backend/app/config.py`: настройки читаются строго из окружения (`env_file=None`), `DATABASE_URL` и `REDIS_URL` обязательны; `backend/app/main.py`: `lifespan` проверяет конфиг без подключения к БД/Redis, отдаёт `GET /health`.
- Проверка: `poetry check --lock`, `poetry export` совпадает с `requirements.lock`, сборка таргетов `runtime` и `migrations`, `GET /health` → `200 {"status": "ok"}` без CORS-заголовков, ошибка валидации при отсутствии `DATABASE_URL`, Poetry отсутствует в образах `runtime`/`migrations`.

### Этап 2. Домен обращений ✅ выполнено

Результат: смена статуса идёт через одну функцию, недопустимый переход нельзя выполнить.

1. Ввести статусы `queued`, `processing`, `done`, `failed`.
2. Описать модель `Request`: `id` (UUID), `title`, `description`, `status`, `error_reason`, `created_at`, `updated_at`.
3. Реализовать матрицу переходов: `queued → processing`, `processing → done`, `processing → failed`.
4. Любой другой переход завершать доменной ошибкой `InvalidTransition`.
5. Повторную доставку при статусе `processing` считать продолжением той же строки, а не новым переходом и не второй записью.
6. Для `done` и `failed` не менять строку.

Фактическая реализация и решения:
- Статусы — `enum.StrEnum` в `backend/app/domain/status.py`: значения совпадают со строками API и будущего PostgreSQL enum.
- Модель на этом этапе — dataclass `backend/app/domain/models.py`, без SQLAlchemy: хранение появится на этапе 4, а правила переходов проверяются без БД.
- Единственная функция смены статуса — `change_status()` в `backend/app/domain/transitions.py`. Матрица `ALLOWED_TRANSITIONS` содержит только `queued → processing`, `processing → done`, `processing → failed`. Любая другая пара, включая переход в тот же статус кроме `processing → processing`, поднимает `InvalidTransition`. При успехе обновляется `updated_at`; для `failed` пишется `error_reason`, для остальных целевых статусов причина очищается.
- Повторная доставка: `processing → processing` в `change_status()` — no-op без смены `updated_at`. Воркерский вход `prepare_processing()` возвращает `started` / `continued` / `skipped`. Для `done` и `failed` возвращается `skipped`, поля строки не меняются.
- HTTP и воркер будут вызывать `RequestLifecycle` (`backend/app/services/lifecycle.py`), а не матрицу напрямую.
- Проверка: в контейнере `queue-api:dev` прогнаны разрешённые переходы, продолжение `processing`, пропуск терминальных статусов и матрица запрещённых пар; запрещённый переход не меняет строку.

### Этап 3. HTTP API ✅ выполнено

Результат: три ручки из задания отвечают нужными кодами, схема видна на `/docs`.

1. Схемы создания и ответа. На создание принимаются только `title` и `description`.
2. `POST /api/requests`: сохранить обращение со статусом `queued`, вернуть 201.
3. Пустой заголовок и слишком длинные поля — 422.
4. `GET /api/requests`: фильтр `status`, `limit` (по умолчанию 20, максимум 100), `offset`, сортировка `created_at DESC`, тело `{ items, total, limit, offset }`.
5. `GET /api/requests/{id}`: карточка или 404.
6. Подключить обработчик `InvalidTransition` → 409.
7. Проверить, что пути есть в `/openapi.json`.

Фактическая реализация и решения:
- Схемы в `backend/app/schemas.py`: на создание принимаются только `title` (1–200 после trim) и `description` (до 5000, по умолчанию пустая строка). Лишние поля, включая `status`, дают 422 (`extra="forbid"`). Описание необязательно: в плане пустым считается только заголовок.
- Маршруты `/api/requests` в `backend/app/api/requests.py`. Список фильтруется по `status`, `limit` по умолчанию 20 и не больше 100, сортировка `created_at DESC`.
- Для async SQLAlchemy добавлен `greenlet` в Poetry/`requirements.lock`: без него `create_async_engine` не работает.
- До Alembic схема временно поднималась через `Base.metadata.create_all` в lifespan; на этапе 4 это будет снято.
- Обработчик `InvalidTransition` возвращает 409. Публичной ручки смены статуса нет: клиент не может перепрыгнуть очередь.
- Проверка на стенде: `POST` → 201 и `queued`; пустой/длинный title и лишнее поле → 422; список, фильтр `queued`/`done`, карточка, 404; `limit=101` → 422; пути есть в `/openapi.json`; обработчик отдаёт 409.

### Этап 4. Миграция PostgreSQL ✅ выполнено

Результат: `alembic upgrade head` на пустой базе создаёт таблицу и индекс. Других ревизий нет.

1. Подключить Alembic к настройкам приложения.
2. Одной ревизией создать таблицу `requests`, enum статусов и `timestamptz` с `now()` для `created_at` и `updated_at`.
3. Добавить индекс `(status, created_at DESC)`.
4. Обновлять `updated_at` в сервисе при каждой смене статуса.
5. Прогнать миграцию на чистой базе и убедиться, что повторный запуск ничего не меняет.

Фактическая реализация и решения:
- Alembic читает `DATABASE_URL` из настроек приложения (`backend/migrations/env.py`), а не из `alembic.ini`. Используется async engine + asyncpg, отдельный sync-драйвер не добавлялся.
- Одна ревизия `0001_create_requests`: enum `request_status`, таблица `requests`, `timestamptz` с `now()`, индекс `ix_requests_status_created_at (status, created_at DESC)`.
- `create_all` убран из lifespan API: схема появляется только после `docker compose -f docker-compose.migrations.yml run --rm migrate`.
- `updated_at` меняется в `change_status()` при каждом разрешённом переходе; повторный `processing → processing` поле не трогает.
- Таргет `migrations` в `backend/Dockerfile` копирует `alembic.ini` и `migrations`.
- Проверка: на пустом томе Postgres миграция создала таблицу, enum и индекс; повторный `upgrade head` оставил одну строку в `alembic_version`; `POST /api/requests` после миграции вернул 201. Других ревизий нет.

### Этап 5. Постановка в очередь ✅ выполнено

Результат: создание обращения ставит одну задачу с `job_id`, равным id обращения.

1. Выделить порт `enqueue(request_id)`, чтобы API не зависел от ARQ напрямую.
2. Реализовать порт на ARQ: задача `process_request`, `job_id = str(request_id)`.
3. Вызывать порт после успешного сохранения в `POST /api/requests`.
4. Если Redis недоступен, откатывать сохранение и возвращать 503, чтобы не оставалась запись без задачи.
5. Повторная постановка того же id не создаёт вторую задачу.

Фактическая реализация и решения:
- Порт `QueuePort.enqueue(request_id)` в `backend/app/queue.py`. HTTP зависит от порта, не от ARQ. Реализация `ArqQueue` ставит `process_request` с `_job_id=str(request_id)`.
- Сохранение и постановка разделены: сначала commit строки `queued`, затем enqueue. Если Redis недоступен, строка удаляется компенсирующим откатом и клиент получает 503. Так воркер не увидит задачу раньше, чем строка станет видимой в БД.
- Повторный `enqueue_job` с тем же `_job_id` не создаёт второй ключ `arq:job:{id}`: ARQ возвращает `None`, порт считает это успехом.
- Пул ARQ создаётся в lifespan API и закрывается через `aclose()`.
- Проверка: после `POST` в Redis есть `arq:job:{id}` и очередь `arq:queue`; повторный enqueue того же id оставляет одну задачу; при остановленном Redis `POST` → 503, число строк в списке не растёт.

### Этап 6. Воркер ✅ выполнено

Результат: задача 2–5 секунд переводит обращение в `done` или, после последней попытки, в `failed` с причиной в базе и в логе.

1. Настроить воркер ARQ: Redis, `max_tries` из окружения (по умолчанию 3), команда `arq app.worker.WorkerSettings`.
2. В задаче брать строку `SELECT … FOR UPDATE`.
3. Из `queued` переходить в `processing` и фиксировать это отдельным commit до паузы.
4. Если статус уже `processing`, продолжать ту же строку. Если `done` или `failed` — выходить.
5. Ждать случайное время от `WORK_MIN_SECONDS` до `WORK_MAX_SECONDS`.
6. Успех завершать переходом в `done`.
7. При ошибке, пока попытка не последняя, поднимать `Retry(defer=2**job_try)` и оставлять `processing`.
8. На последней попытке писать `failed`, текст ошибки в `error_reason` и `logger.exception` с id обращения.

Фактическая реализация и решения:
- Воркер — `backend/app/worker.py`, команда compose уже была `arq app.worker.WorkerSettings`. `max_tries` и Redis URL читаются из окружения.
- Задача блокирует строку `FOR UPDATE`, вызывает `RequestLifecycle.start_processing()`, при первом захвате коммитит `processing` до паузы. Повторная доставка при `processing` продолжает ту же строку. `done`/`failed` — выход без изменений.
- Пауза — `random.uniform(WORK_MIN_SECONDS, WORK_MAX_SECONDS)`. Полезная работа вынесена в `perform_work()`, чтобы тесты могли подменить сон и падение без секретного поля API.
- Ошибка до последней попытки: `Retry(defer=2**job_try)`, статус остаётся `processing`. На последней: `failed`, `error_reason` = текст исключения, `logger.exception` с id.
- У образа runtime есть HEALTHCHECK на `:8000`, воркер HTTP не слушает, поэтому в compose для `worker` healthcheck отключён.
- Проверка: новое обращение через API стало `done` за паузу 2–5 с; последняя попытка с подменённым `perform_work` дала `failed` и причину; повторный запуск не создал вторую строку и не сменил терминальный статус; `job_try=1` поднял `Retry defer 2.00s` и оставил `processing`.

### Этап 7. Интерфейс ✅ выполнено

Результат: на одной русской странице можно создать обращение и видеть, как меняется его статус.

1. Поднять Vite + React + TypeScript.
2. Сделать клиент к `/api/requests` (создание, список, карточка).
3. Форма заголовка и описания; ошибку 422 показывать у формы.
4. Фильтр по статусу и список карточек.
5. Клик по карточке открывает её полностью, для `failed` видна причина.
6. Опрос списка раз в 2 секунды, пока среди видимых есть `queued` или `processing`.
7. Отдельно отрисовать загрузку, пустой список и ошибку сети.

Фактическая реализация и решения:
- Стек: Vite, React 19, TypeScript. Клиент ходит на `/api` того же origin: в production это делает nginx, в dev — proxy Vite на `localhost:8000`. Отдельный URL бэкенда в браузере не нужен.
- Форма проверяет поля на клиенте и показывает 422 у соответствующих полей. Описание необязательное, как в API.
- Список: фильтр по статусу, карточки, пагинация по 20. Клик открывает карточку через `GET /api/requests/{id}`; для `failed` видна `error_reason`.
- Polling списка и открытой карточки — раз в 2 с, пока статус `queued` или `processing`. Повторный запрос планируется после завершения предыдущего.
- Отдельные состояния: скелетон загрузки, пустой список (в том числе для фильтра), ошибка сети с повтором.
- Проверка: `npm run typecheck` и `npm run build` проходят. Живой сценарий в браузере — на этапе 10 после подъёма `web`.

### Этап 8. Запуск одной командой ✅ выполнено

Результат: `docker compose up --build` поднимает UI, API, PostgreSQL, Redis и воркер без ручных шагов; миграция запускается отдельным `docker-compose.migrations.yml` (сеть `queue_net`, настройки БД из общего `.env`).

1. Образ API на Python 3.12 (таргет `runtime`), старт: uvicorn. Миграция — таргет `migrations`, `alembic upgrade head`.
2. Воркер из того же образа, другая команда.
3. Сервис `web`: `nginx:alpine` (без собственного Dockerfile), раздача `frontend/dist` и прокси `/api` на API.
4. Compose-сервисы `db`, `redis`, `api`, `worker`, `web` с ожиданием готовности зависимостей.
5. Порты: UI `8080`, API `8000`, PostgreSQL `5432`, Redis `6379`.
6. Пароль и URL только из переменных, значения стенда — в `.env.example`.

Фактическая реализация и решения:
- Основной `docker-compose.yml` и override были заложены на этапе 1; на этом этапе стенд доведён до рабочего состояния: схема уже накатывается отдельной миграцией, фронтенд собирается на хосте в `frontend/dist`.
- Порядок запуска с нуля: скопировать `.env.example` → `.env`, `npm run build` в `frontend`, поднять `db`, выполнить `docker compose -f docker-compose.migrations.yml run --rm migrate`, затем `docker compose up --build`. Миграция намеренно не встроена в `up`, как требует план.
- `web` ждёт healthy API, раздаёт SPA и проксирует `/api` на `api:8000`. Браузер открывает только `http://localhost:8080`.
- Проверка: все пять сервисов подняты; `GET http://localhost:8080/` → 200; статика `/assets/...` → 200; `POST/GET` через nginx → 201 и затем `done`; `/docs` на порту 8000 → 200.

### Этап 9. Тесты ✅ выполнено

Результат: три обязательных теста проходят командой `docker compose run --rm api pytest`. Сон воркера в тестах выключен через env.

1. Фикстура создаёт базу `queue_test` и накатывает ту же миграцию Alembic.
2. `test_status_transitions.py`: разрешённые переходы проходят, запрещённый даёт 409.
3. `test_worker_error.py`: падение на последней попытке ставит `failed` и непустую причину; повторный запуск не создаёт вторую строку; терминальный статус не меняется.
4. `test_api_integration.py`: создание, 422, список с фильтром и пагинацией, карточка, 404. Порт очереди подменён, брокер не участвует.
5. Убедиться, что в репозитории по-прежнему одна миграция.

Фактическая реализация и решения:
- Фикстура в `backend/tests/conftest.py` создаёт БД `queue_test` в том же Postgres, переключает `DATABASE_URL` и вызывает `alembic upgrade head`. Сон обнуляется через `WORK_MIN_SECONDS=0` и `WORK_MAX_SECONDS=0`.
- Чтобы `docker compose run --rm api pytest` работал буквально, локальный override собирает `api` таргетом `test`: runtime + `requirements-dev.lock` (pytest, pytest-asyncio, httpx) + тесты и Alembic. Production-образ остаётся таргетом `runtime` без pytest.
- HTTP-тесты ходят через `httpx.AsyncClient`, порт очереди подменён `FakeQueue`. Для 409 тест поднимает временный маршрут, который бросает `InvalidTransition`: публичной ручки смены статуса нет.
- В тестах engine работает с `NullPool` (`TESTING=1`), иначе asyncpg-соединения переживают смену цикла событий.
- Проверка: `docker compose run --rm api pytest -q` → `28 passed`. В `backend/migrations/versions` одна ревизия `0001_create_requests`.

### Этап 10. README и приёмка ✅ выполнено

Результат: по README стенд поднимается с нуля, а обязательный сценарий проверен в браузере.

1. Раздел «Запуск»: `docker compose up --build`, тесты, ссылка на `/docs`.
2. Раздел «Решения и компромиссы»: ARQ, polling, статус меняет только воркер, один составной индекс, идемпотентность через `job_id` и `FOR UPDATE`.
3. Раздел «Что не успели и почему»: аутентификация, websocket, метрики, выкладка вне localhost.
4. Раздел «Что сделано с ИИ и как проверено»: реализация в Cursor; проверка — pytest, compose и ручной сценарий.
5. В браузере: создать обращение и дождаться `done`; отдельно получить `failed`; проверить пустой список, ошибку API и фильтр. На стенде пауза воркера остаётся 2–5 с.

Фактическая реализация и решения:
- Добавлен `README.md` с четырьмя разделами из плана. Порядок запуска с нуля включает копирование `.env`, сборку фронтенда, отдельную миграцию и `docker compose up --build`.
- Для ручной проверки `failed` добавлен стендовый флаг `WORKER_FORCE_ERROR` (по умолчанию `false`). Это переменная окружения воркера, не поле API.
- В `frontend/nginx.conf` имя `api` резолвится через Docker DNS при каждом запросе: после recreate контейнера API nginx больше не держит старый IP.
- Проверка: `docker compose run --rm api pytest -q` → 28 passed. Через nginx создано обращение, за ~8 с оно стало `done`. С `WORKER_FORCE_ERROR=true` обращение после ретраев стало `failed` с причиной. Headless Edge открыл `http://localhost:8080`: форма, фильтры, карточки `done`/`failed` с причиной. При остановленном API UI показал «Не удалось загрузить обращения». Фильтры `queued`/`processing` на стенде дали пустую выборку (`total=0`). Пауза воркера на стенде оставалась 2–5 с.
- Позже README дополнен архитектурой, обоснованием стека, зависимостями, миграциями и скриншотами `docs/screenshots/`.

### Фикстуры и отдельное развёртывание ✅ выполнено

Результат: после миграции отдельная команда загружает демо-обращения всех статусов. Повторный запуск обновляет те же строки и не увеличивает `total`. Новое обращение через API создаётся отдельно.

1. Добавить `backend/fixtures/requests.json` со статическими обращениями всех статусов и фиксированными UUID.
2. Реализовать идемпотентный upsert-загрузчик `python -m app.load_fixtures` без постановки в Redis.
3. Добавить таргет `fixtures` в Dockerfile и `docker-compose.fixtures.yml` для отдельного запуска.
4. Описать фикстуры в README и проверить загрузку и повторный запуск на стенде.

Фактическая реализация и решения:
- Seed в проекте не было. Для UI нужен снимок всех статусов, включая `queued` и `processing`. Если ставить эти строки в Redis, воркер сразу переведёт их в `done` или `failed`, и снимок пропадёт. Поэтому загрузчик пишет только в PostgreSQL и не вызывает `enqueue`.
- Набор: восемь русскоязычных обращений, по два на каждый статус, UUID `11111111-1111-4111-8111-111111111101` … `108`. У `failed` непустой `error_reason`, у остальных статусов причина пустая. Даты фиксированы на 2026-12-22.
- Повторный запуск идемпотентный: `INSERT ... ON CONFLICT (id) DO UPDATE` обновляет только фикстурные строки по фиксированному `id` и не трогает обращения, созданные через API.
- Загрузчик читает `DATABASE_URL` через настройки приложения, проверяет, что таблица `requests` уже есть, и завершается ошибкой, если миграция ещё не выполнена. Схема по-прежнему накатывается одной ревизией Alembic: фикстуры не стали data-миграцией.
- Развёртывание по образцу миграций: таргет `fixtures` = `runtime` + `COPY fixtures`, файл `docker-compose.fixtures.yml`, внешняя сеть `queue_net`, общий `.env`, ожидание PostgreSQL. Фикстуры не входят в `docker-compose.yml` и не стартуют вместе с API.
- Проверка на стенде: после migrate и fixtures `GET /api/requests` вернул демо-строки всех статусов, `total` вырос с 12 до 20. Повторный `run --rm fixtures` оставил `total=20`. `POST /api/requests` создал отдельную заявку, она стала `done`, `total=21`. Демо-строки `queued` и `processing` после этого не сдвинулись. Headless Edge на `http://localhost:8080` показал демо-карточки, включая `failed` с причиной ошибки.
