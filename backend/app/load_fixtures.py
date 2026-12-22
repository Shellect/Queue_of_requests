"""Идемпотентная загрузка демо-обращений.

Фикстуры пишутся напрямую в PostgreSQL и не ставятся в Redis:
иначе воркер сразу сменит queued/processing на терминальный статус.
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime
from pathlib import Path
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert

from app.config import get_settings
from app.db import dispose_engine, get_session_factory
from app.domain.status import RequestStatus
from app.orm import RequestRow

FIXTURES_PATH = Path(__file__).resolve().parent.parent / "fixtures" / "requests.json"


def _parse_dt(value: str) -> datetime:
    return datetime.fromisoformat(value)


def load_fixture_rows(path: Path = FIXTURES_PATH) -> list[dict]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, list) or not payload:
        raise ValueError(f"Файл фикстур пуст или имеет неверный формат: {path}")

    rows: list[dict] = []
    for item in payload:
        status = RequestStatus(item["status"])
        error_reason = item.get("error_reason")
        if status == RequestStatus.FAILED and not error_reason:
            raise ValueError(f"Для failed нужна причина ошибки: {item['id']}")
        if status != RequestStatus.FAILED:
            error_reason = None
        rows.append(
            {
                "id": UUID(item["id"]),
                "title": item["title"],
                "description": item["description"],
                "status": status,
                "error_reason": error_reason,
                "created_at": _parse_dt(item["created_at"]),
                "updated_at": _parse_dt(item["updated_at"]),
            }
        )
    return rows


async def ensure_requests_table() -> None:
    factory = get_session_factory()
    async with factory() as session:
        exists = await session.scalar(text("SELECT to_regclass('public.requests')"))
        if exists is None:
            raise RuntimeError(
                "Таблица requests не найдена. Сначала выполните миграцию: "
                "docker compose -f docker-compose.migrations.yml run --rm migrate"
            )


async def upsert_fixtures(rows: list[dict]) -> int:
    factory = get_session_factory()
    async with factory() as session:
        stmt = insert(RequestRow).values(rows)
        stmt = stmt.on_conflict_do_update(
            index_elements=[RequestRow.id],
            set_={
                "title": stmt.excluded.title,
                "description": stmt.excluded.description,
                "status": stmt.excluded.status,
                "error_reason": stmt.excluded.error_reason,
                "created_at": stmt.excluded.created_at,
                "updated_at": stmt.excluded.updated_at,
            },
        )
        await session.execute(stmt)
        await session.commit()
    return len(rows)


async def load_fixtures() -> int:
    get_settings()
    rows = load_fixture_rows()
    await ensure_requests_table()
    loaded = await upsert_fixtures(rows)
    await dispose_engine()
    return loaded


def main() -> None:
    loaded = asyncio.run(load_fixtures())
    print(f"Загружено фикстур: {loaded}")


if __name__ == "__main__":
    main()
