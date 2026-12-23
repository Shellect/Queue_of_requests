from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, StringConstraints

from app.domain.status import RequestStatus

TITLE_MAX_LENGTH = 200
DESCRIPTION_MAX_LENGTH = 5000

TitleStr = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=TITLE_MAX_LENGTH
    ),
]
DescriptionStr = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=DESCRIPTION_MAX_LENGTH),
]


class RequestCreate(BaseModel):
    """На создание принимаются только title и description. Статус клиент не задаёт."""

    model_config = ConfigDict(extra="forbid")

    title: TitleStr
    description: DescriptionStr = ""


class RequestStatusUpdate(BaseModel):
    """Смена статуса с клиента. Допустимость перехода проверяет домен."""

    model_config = ConfigDict(extra="forbid")

    status: RequestStatus
    error_reason: DescriptionStr | None = None


class RequestRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    description: str
    status: RequestStatus
    error_reason: str | None
    created_at: datetime
    updated_at: datetime


class RequestListResponse(BaseModel):
    items: list[RequestRead]
    total: int
    limit: int
    offset: int
