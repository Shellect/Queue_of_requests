import asyncio
import logging
import random
from uuid import UUID

from arq.connections import RedisSettings
from arq.worker import Retry
from sqlalchemy import select

from app.config import get_settings
from app.db import dispose_engine, get_session_factory
from app.domain.models import Request
from app.domain.status import RequestStatus
from app.orm import RequestRow
from app.services.lifecycle import RequestLifecycle

logger = logging.getLogger(__name__)
lifecycle = RequestLifecycle()


def _to_domain(row: RequestRow) -> Request:
    return Request(
        id=row.id,
        title=row.title,
        description=row.description,
        status=row.status,
        error_reason=row.error_reason,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _apply_domain(row: RequestRow, request: Request) -> None:
    row.status = request.status
    row.error_reason = request.error_reason
    row.updated_at = request.updated_at


async def perform_work(request_id: UUID) -> None:
    """Полезная работа задачи. В тестах подменяется, чтобы сымитировать падение."""

    if get_settings().WORKER_FORCE_ERROR:
        raise RuntimeError("Принудительная ошибка воркера (WORKER_FORCE_ERROR)")
    return None


async def sleep_before_claim() -> None:
    """Ждёт перед автозахватом queued, чтобы статус можно было сменить кнопкой.

    Строку на это время не блокируем: иначе PATCH не сможет записаться.
    """

    delay = get_settings().QUEUE_DELAY_SECONDS
    if delay > 0:
        await asyncio.sleep(delay)


async def sleep_before_work() -> None:
    settings = get_settings()
    low = min(settings.WORK_MIN_SECONDS, settings.WORK_MAX_SECONDS)
    high = max(settings.WORK_MIN_SECONDS, settings.WORK_MAX_SECONDS)
    delay = random.uniform(low, high)
    if delay > 0:
        await asyncio.sleep(delay)


async def _lock_request(session, request_id: UUID) -> RequestRow | None:
    stmt = select(RequestRow).where(RequestRow.id == request_id).with_for_update()
    return await session.scalar(stmt)


async def process_request(ctx: dict, request_id: str) -> None:
    settings = get_settings()
    job_try = int(ctx.get("job_try", 1))
    request_uuid = UUID(request_id)
    session_factory = get_session_factory()

    async with session_factory() as session:
        row = await _lock_request(session, request_uuid)
        if row is None:
            logger.warning("Обращение %s не найдено, задача пропущена", request_id)
            await session.rollback()
            return

        waiting_in_queue = row.status == RequestStatus.QUEUED
        await session.rollback()

    if waiting_in_queue:
        await sleep_before_claim()

    async with session_factory() as session:
        row = await _lock_request(session, request_uuid)
        if row is None:
            logger.warning("Обращение %s не найдено, задача пропущена", request_id)
            await session.rollback()
            return

        domain = _to_domain(row)
        claim = lifecycle.start_processing(domain)
        if claim == "skipped":
            await session.rollback()
            return

        if claim == "started":
            _apply_domain(row, domain)
            await session.commit()
        else:
            # continued: строка уже processing, повторная доставка не создаёт новую запись
            await session.commit()

    await sleep_before_work()

    try:
        await perform_work(request_uuid)
    except Exception as exc:
        if job_try < settings.MAX_TRIES:
            raise Retry(defer=2**job_try) from exc

        async with session_factory() as session:
            row = await _lock_request(session, request_uuid)
            if row is None:
                await session.rollback()
                logger.exception("Обращение %s исчезло после ошибки обработки", request_id)
                return

            domain = _to_domain(row)
            if domain.status in {RequestStatus.DONE, RequestStatus.FAILED}:
                await session.rollback()
                return

            lifecycle.mark_failed(domain, str(exc) or exc.__class__.__name__)
            _apply_domain(row, domain)
            await session.commit()

        logger.exception("Обращение %s завершилось ошибкой", request_id)
        return

    async with session_factory() as session:
        row = await _lock_request(session, request_uuid)
        if row is None:
            await session.rollback()
            logger.warning("Обращение %s не найдено при завершении", request_id)
            return

        domain = _to_domain(row)
        if domain.status in {RequestStatus.DONE, RequestStatus.FAILED}:
            await session.rollback()
            return

        lifecycle.mark_done(domain)
        _apply_domain(row, domain)
        await session.commit()


async def on_startup(ctx: dict) -> None:
    get_settings()
    get_session_factory()
    logger.info("Воркер запущен")


async def on_shutdown(ctx: dict) -> None:
    await dispose_engine()
    logger.info("Воркер остановлен")


class WorkerSettings:
    functions = [process_request]
    redis_settings = RedisSettings.from_dsn(get_settings().REDIS_URL)
    max_tries = get_settings().MAX_TRIES
    on_startup = on_startup
    on_shutdown = on_shutdown
