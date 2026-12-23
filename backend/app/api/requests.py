from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.domain.status import RequestStatus
from app.queue import QueuePort, QueueUnavailable
from app.schemas import RequestCreate, RequestListResponse, RequestRead, RequestStatusUpdate
from app.services.requests import RequestService

router = APIRouter(prefix="/api/requests", tags=["requests"])

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def get_queue(request: Request) -> QueuePort:
    return request.app.state.queue


QueueDep = Annotated[QueuePort, Depends(get_queue)]


@router.post("", response_model=RequestRead, status_code=status.HTTP_201_CREATED)
async def create_request(
    payload: RequestCreate, session: SessionDep, queue: QueueDep
) -> RequestRead:
    service = RequestService(session)
    created = await service.create(payload)
    try:
        await queue.enqueue(created.id)
    except QueueUnavailable:
        # Компенсирующий откат: запись без задачи оставлять нельзя.
        await service.delete(created)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Сервис временно недоступен",
        )
    return RequestRead.model_validate(created)


@router.get("", response_model=RequestListResponse)
async def list_requests(
    session: SessionDep,
    status_filter: Annotated[RequestStatus | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> RequestListResponse:
    items, total = await RequestService(session).list(
        status=status_filter, limit=limit, offset=offset
    )
    return RequestListResponse(
        items=[RequestRead.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{request_id}", response_model=RequestRead)
async def get_request(request_id: UUID, session: SessionDep) -> RequestRead:
    row = await RequestService(session).get(request_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Обращение не найдено")
    return RequestRead.model_validate(row)


@router.patch("/{request_id}", response_model=RequestRead)
async def update_request_status(
    request_id: UUID, payload: RequestStatusUpdate, session: SessionDep
) -> RequestRead:
    row = await RequestService(session).change_status(request_id, payload)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Обращение не найдено")
    return RequestRead.model_validate(row)
