from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.models import Request
from app.domain.status import RequestStatus
from app.orm import RequestRow
from app.repositories.requests import RequestRepository
from app.schemas import RequestCreate, RequestStatusUpdate
from app.services.lifecycle import RequestLifecycle

MANUAL_FAILURE_REASON = "Отмечено вручную"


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


class RequestService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = RequestRepository(session)

    async def create(self, payload: RequestCreate) -> RequestRow:
        row = RequestRow(
            title=payload.title,
            description=payload.description,
            status=RequestStatus.QUEUED,
        )
        created = await self._repo.add(row)
        await self._session.commit()
        await self._session.refresh(created)
        return created

    async def delete(self, row: RequestRow) -> None:
        await self._repo.delete(row)
        await self._session.commit()

    async def get(self, request_id: UUID) -> RequestRow | None:
        return await self._repo.get(request_id)

    async def change_status(
        self, request_id: UUID, payload: RequestStatusUpdate
    ) -> RequestRow | None:
        row = await self._repo.get_for_update(request_id)
        if row is None:
            return None

        domain = _to_domain(row)
        lifecycle = RequestLifecycle()
        if payload.status == RequestStatus.FAILED:
            reason = (payload.error_reason or "").strip() or MANUAL_FAILURE_REASON
            lifecycle.mark_failed(domain, reason)
        else:
            lifecycle.transition(domain, payload.status)

        _apply_domain(row, domain)
        await self._session.commit()
        await self._session.refresh(row)
        return row

    async def list(
        self,
        *,
        status: RequestStatus | None,
        limit: int,
        offset: int,
    ) -> tuple[list[RequestRow], int]:
        return await self._repo.list(status=status, limit=limit, offset=offset)
