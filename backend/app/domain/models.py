from dataclasses import dataclass, field
from datetime import datetime, timezone
from uuid import UUID, uuid4

from app.domain.status import RequestStatus


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


@dataclass
class Request:
    """Доменная модель обращения. Хранение появится на этапе 4."""

    title: str
    description: str
    id: UUID = field(default_factory=uuid4)
    status: RequestStatus = RequestStatus.QUEUED
    error_reason: str | None = None
    created_at: datetime = field(default_factory=utc_now)
    updated_at: datetime = field(default_factory=utc_now)
