import asyncio
import os
import subprocess
from collections.abc import AsyncIterator
from urllib.parse import urlsplit, urlunsplit
from uuid import UUID

import asyncpg
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

# Сон воркера в тестах выключен через env, как требует план.
os.environ["QUEUE_DELAY_SECONDS"] = "0"
os.environ["WORK_MIN_SECONDS"] = "0"
os.environ["WORK_MAX_SECONDS"] = "0"
os.environ["TESTING"] = "1"

TEST_DB_NAME = "queue_test"


def _replace_database(url: str, database: str) -> str:
    parts = urlsplit(url)
    return urlunsplit((parts.scheme, parts.netloc, f"/{database}", parts.query, parts.fragment))


def _asyncpg_dsn(url: str) -> str:
    return url.replace("postgresql+asyncpg://", "postgresql://", 1)


async def _ensure_test_database(admin_url: str) -> None:
    connection = await asyncpg.connect(_asyncpg_dsn(admin_url))
    try:
        exists = await connection.fetchval(
            "SELECT 1 FROM pg_database WHERE datname = $1", TEST_DB_NAME
        )
        if not exists:
            await connection.execute(f'CREATE DATABASE "{TEST_DB_NAME}"')
    finally:
        await connection.close()


def _prepare_database() -> None:
    source_url = os.environ["DATABASE_URL"]
    admin_url = _replace_database(source_url, "postgres")
    asyncio.run(_ensure_test_database(admin_url))

    test_url = _replace_database(source_url, TEST_DB_NAME)
    os.environ["DATABASE_URL"] = test_url

    from app.config import get_settings

    get_settings.cache_clear()

    subprocess.run(["alembic", "upgrade", "head"], check=True)


_prepare_database()

from app.db import dispose_engine, get_session_factory  # noqa: E402
from app.main import app  # noqa: E402


class FakeQueue:
    def __init__(self) -> None:
        self.jobs: list[UUID] = []

    async def enqueue(self, request_id: UUID) -> None:
        self.jobs.append(request_id)


@pytest.fixture(autouse=True)
async def clean_requests() -> AsyncIterator[None]:
    factory = get_session_factory()
    async with factory() as session:
        await session.execute(text("TRUNCATE requests"))
        await session.commit()
    yield
    async with factory() as session:
        await session.execute(text("TRUNCATE requests"))
        await session.commit()


@pytest.fixture
def fake_queue() -> FakeQueue:
    return FakeQueue()


@pytest.fixture
async def client(fake_queue: FakeQueue) -> AsyncIterator[AsyncClient]:
    from app.api.requests import get_queue

    app.dependency_overrides[get_queue] = lambda: fake_queue
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as async_client:
        yield async_client
    app.dependency_overrides.clear()


@pytest.fixture(scope="session", autouse=True)
async def _dispose_engine_after_session() -> AsyncIterator[None]:
    yield
    await dispose_engine()
