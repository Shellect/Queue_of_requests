from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.status import RequestStatus
from app.orm import RequestRow
from app.repositories.requests import RequestRepository
from app.schemas import RequestCreate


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

    async def list(
        self,
        *,
        status: RequestStatus | None,
        limit: int,
        offset: int,
    ) -> tuple[list[RequestRow], int]:
        return await self._repo.list(status=status, limit=limit, offset=offset)
