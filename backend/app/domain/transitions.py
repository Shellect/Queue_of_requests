from datetime import datetime, timezone
from typing import Literal

from app.domain.exceptions import InvalidTransition
from app.domain.models import Request
from app.domain.status import RequestStatus

ALLOWED_TRANSITIONS: frozenset[tuple[RequestStatus, RequestStatus]] = frozenset(
    {
        (RequestStatus.QUEUED, RequestStatus.PROCESSING),
        (RequestStatus.PROCESSING, RequestStatus.DONE),
        (RequestStatus.PROCESSING, RequestStatus.FAILED),
    }
)

TERMINAL_STATUSES: frozenset[RequestStatus] = frozenset(
    {RequestStatus.DONE, RequestStatus.FAILED}
)

ProcessingClaim = Literal["started", "continued", "skipped"]


def change_status(
    request: Request,
    target: RequestStatus,
    *,
    error_reason: str | None = None,
    now: datetime | None = None,
) -> Request:
    """Единственная точка смены статуса.

    Повторный вход в processing при уже processing — продолжение той же строки,
    а не новый переход. Терминальные done и failed не меняются: любой переход
    из них завершается InvalidTransition.
    """

    if request.status == RequestStatus.PROCESSING and target == RequestStatus.PROCESSING:
        return request

    if (request.status, target) not in ALLOWED_TRANSITIONS:
        raise InvalidTransition(request.status, target)

    request.status = target
    request.updated_at = now or datetime.now(timezone.utc)

    if target == RequestStatus.FAILED:
        request.error_reason = error_reason
    else:
        request.error_reason = None

    return request


def prepare_processing(request: Request, *, now: datetime | None = None) -> ProcessingClaim:
    """Готовит строку к обработке при доставке задачи воркеру.

    queued → processing (started), processing → продолжение (continued),
    done/failed → выход без изменения строки (skipped).
    """

    if request.status in TERMINAL_STATUSES:
        return "skipped"

    if request.status == RequestStatus.PROCESSING:
        return "continued"

    change_status(request, RequestStatus.PROCESSING, now=now)
    return "started"
