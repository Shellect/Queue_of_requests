# syntax=docker/dockerfile:1

# Зависимости фиксируются в poetry.lock; requirements.lock получается из него
# командой `poetry export -f requirements.txt --output requirements.lock`
# в одноразовом инструментальном контейнере. Poetry не ставится в образы приложения.
# Инструментальный таргет только для управления зависимостями:
#   docker compose -f docker-compose.poetry.yml run --rm poetry <команда>
# Не наследуется образами приложения и миграций.
FROM python:3.12-slim AS poetry

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DEFAULT_TIMEOUT=120 \
    PIP_RETRIES=10 \
    POETRY_VIRTUALENVS_CREATE=false \
    POETRY_NO_INTERACTION=1

RUN pip install --no-cache-dir "poetry>=2,<3" "poetry-plugin-export>=1.9,<2"

WORKDIR /src

ENTRYPOINT ["poetry"]

FROM python:3.12-slim AS deps

ENV PIP_NO_CACHE_DIR=1 \
    VIRTUAL_ENV=/opt/venv \
    PATH="/opt/venv/bin:$PATH"

RUN python -m venv /opt/venv
COPY requirements.lock /tmp/requirements.lock
RUN pip install --no-cache-dir --require-hashes -r /tmp/requirements.lock

FROM python:3.12-slim AS runtime

ENV VIRTUAL_ENV=/opt/venv \
    PATH="/opt/venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

# Непривилегированный пользователь для запуска сервиса.
RUN groupadd --system app && useradd --system --gid app --create-home app

COPY --from=deps /opt/venv /opt/venv

WORKDIR /app
COPY app ./app

USER app

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

# Отдельный таргет для контейнера миграций (docker-compose.migrations.yml).
FROM runtime AS migrations

USER root
WORKDIR /app
COPY alembic.ini ./alembic.ini
COPY migrations ./migrations
USER app

# Отдельный таргет для загрузки демо-фикстур (docker-compose.fixtures.yml).
FROM runtime AS fixtures

USER root
WORKDIR /app
COPY fixtures ./fixtures
USER app

# Локальный таргет для pytest: runtime + dev-зависимости, тесты и Alembic.
# В production-образ api/worker не входит. Команда прогона:
#   docker compose run --rm api pytest
FROM runtime AS test

USER root
COPY requirements-dev.lock /tmp/requirements-dev.lock
RUN pip install --no-cache-dir --require-hashes -r /tmp/requirements-dev.lock
COPY alembic.ini ./alembic.ini
COPY migrations ./migrations
COPY pytest.ini ./pytest.ini
COPY tests ./tests
USER app
