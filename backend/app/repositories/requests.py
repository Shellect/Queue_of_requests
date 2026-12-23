from uuid import UUID

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.status import RequestStatus
from app.orm import RequestRow


class RequestRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, row: RequestRow) -> RequestRow:
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def get(self, request_id: UUID) -> RequestRow | None:
        return await self._session.get(RequestRow, request_id)

    async def get_for_update(self, request_id: UUID) -> RequestRow | None:
        stmt = select(RequestRow).where(RequestRow.id == request_id).with_for_update()
        return await self._session.scalar(stmt)

    async def delete(self, row: RequestRow) -> None:
        await self._session.delete(row)
        await self._session.flush()

    async def list(
        self,
        *,
        status: RequestStatus | None,
        limit: int,
        offset: int,
    ) -> tuple[list[RequestRow], int]:
        filters = []
        if status is not None:
            filters.append(RequestRow.status == status)

        count_stmt = select(func.count()).select_from(RequestRow)
        list_stmt: Select[tuple[RequestRow]] = select(RequestRow)
        if filters:
            count_stmt = count_stmt.where(*filters)
            list_stmt = list_stmt.where(*filters)

        total = int(await self._session.scalar(count_stmt) or 0)
        rows = (
            await self._session.scalars(
                list_stmt.order_by(RequestRow.created_at.desc()).limit(limit).offset(offset)
            )
        ).all()
        return list(rows), total
