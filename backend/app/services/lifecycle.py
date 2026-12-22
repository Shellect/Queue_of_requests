from datetime import datetime

from app.domain.models import Request
from app.domain.status import RequestStatus
from app.domain.transitions import ProcessingClaim, change_status, prepare_processing


class RequestLifecycle:
    """Доменный сервис жизненного цикла. HTTP и воркер вызывают только его."""

    def start_processing(
        self, request: Request, *, now: datetime | None = None
    ) -> ProcessingClaim:
        return prepare_processing(request, now=now)

    def mark_done(self, request: Request, *, now: datetime | None = None) -> Request:
        return change_status(request, RequestStatus.DONE, now=now)

    def mark_failed(
        self,
        request: Request,
        error_reason: str,
        *,
        now: datetime | None = None,
    ) -> Request:
        return change_status(
            request,
            RequestStatus.FAILED,
            error_reason=error_reason,
            now=now,
        )

    def transition(
        self,
        request: Request,
        target: RequestStatus,
        *,
        error_reason: str | None = None,
        now: datetime | None = None,
    ) -> Request:
        return change_status(
            request, target, error_reason=error_reason, now=now
        )
