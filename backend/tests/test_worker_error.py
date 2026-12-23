import asyncio
from uuid import UUID

import pytest
from sqlalchemy import func, select

from app.db import get_session_factory
from app.domain.status import RequestStatus
from app.orm import RequestRow
import app.worker as worker


async def _insert_request(status: RequestStatus = RequestStatus.QUEUED) -> UUID:
    factory = get_session_factory()
    async with factory() as session:
        row = RequestRow(title="worker", description="case", status=status)
        session.add(row)
        await session.commit()
        await session.refresh(row)
        return row.id


async def _count_requests() -> int:
    factory = get_session_factory()
    async with factory() as session:
        return int(await session.scalar(select(func.count()).select_from(RequestRow)) or 0)


async def _get(request_id: UUID) -> RequestRow:
    factory = get_session_factory()
    async with factory() as session:
        row = await session.get(RequestRow, request_id)
        assert row is not None
        session.expunge(row)
        return row


@pytest.fixture(autouse=True)
def disable_sleep(monkeypatch: pytest.MonkeyPatch) -> None:
    async def _no_sleep() -> None:
        return None

    monkeypatch.setattr(worker, "sleep_before_work", _no_sleep)
    monkeypatch.setattr(worker, "sleep_before_claim", _no_sleep)


async def test_last_attempt_marks_failed_with_reason(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    request_id = await _insert_request()

    async def boom(_: UUID) -> None:
        raise RuntimeError("simulated worker failure")

    monkeypatch.setattr(worker, "perform_work", boom)
    await worker.process_request({"job_try": 3}, str(request_id))

    row = await _get(request_id)
    assert row.status == RequestStatus.FAILED
    assert row.error_reason
    assert "simulated worker failure" in row.error_reason


async def test_retry_keeps_processing(monkeypatch: pytest.MonkeyPatch) -> None:
    request_id = await _insert_request()

    async def boom(_: UUID) -> None:
        raise RuntimeError("temporary")

    monkeypatch.setattr(worker, "perform_work", boom)

    with pytest.raises(Exception) as raised:
        await worker.process_request({"job_try": 1}, str(request_id))

    assert raised.value.__class__.__name__ == "Retry"
    row = await _get(request_id)
    assert row.status == RequestStatus.PROCESSING
    assert row.error_reason is None


async def test_rerun_does_not_create_second_row_or_change_terminal(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    request_id = await _insert_request()

    async def boom(_: UUID) -> None:
        raise RuntimeError("final")

    monkeypatch.setattr(worker, "perform_work", boom)
    await worker.process_request({"job_try": 3}, str(request_id))

    count_after_fail = await _count_requests()
    failed = await _get(request_id)

    async def succeed(_: UUID) -> None:
        return None

    monkeypatch.setattr(worker, "perform_work", succeed)
    await worker.process_request({"job_try": 1}, str(request_id))

    rerun = await _get(request_id)
    assert await _count_requests() == count_after_fail == 1
    assert rerun.status == RequestStatus.FAILED
    assert rerun.error_reason == failed.error_reason
    assert rerun.updated_at == failed.updated_at


async def test_success_marks_done(monkeypatch: pytest.MonkeyPatch) -> None:
    request_id = await _insert_request()

    async def succeed(_: UUID) -> None:
        await asyncio.sleep(0)

    monkeypatch.setattr(worker, "perform_work", succeed)
    await worker.process_request({"job_try": 1}, str(request_id))

    row = await _get(request_id)
    assert row.status == RequestStatus.DONE
    assert row.error_reason is None
