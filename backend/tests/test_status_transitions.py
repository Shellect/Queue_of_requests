from datetime import datetime, timezone

import pytest
from httpx import ASGITransport, AsyncClient

from app.domain.exceptions import InvalidTransition
from app.domain.models import Request
from app.domain.status import RequestStatus
from app.main import app
from app.services.lifecycle import RequestLifecycle

ALLOWED = [
    (RequestStatus.QUEUED, RequestStatus.PROCESSING),
    (RequestStatus.PROCESSING, RequestStatus.DONE),
    (RequestStatus.PROCESSING, RequestStatus.FAILED),
]

FORBIDDEN = [
    (RequestStatus.QUEUED, RequestStatus.QUEUED),
    (RequestStatus.QUEUED, RequestStatus.DONE),
    (RequestStatus.QUEUED, RequestStatus.FAILED),
    (RequestStatus.PROCESSING, RequestStatus.QUEUED),
    (RequestStatus.DONE, RequestStatus.QUEUED),
    (RequestStatus.DONE, RequestStatus.PROCESSING),
    (RequestStatus.DONE, RequestStatus.DONE),
    (RequestStatus.DONE, RequestStatus.FAILED),
    (RequestStatus.FAILED, RequestStatus.QUEUED),
    (RequestStatus.FAILED, RequestStatus.PROCESSING),
    (RequestStatus.FAILED, RequestStatus.DONE),
    (RequestStatus.FAILED, RequestStatus.FAILED),
]


@pytest.mark.parametrize(("current", "target"), ALLOWED)
def test_allowed_transitions(current: RequestStatus, target: RequestStatus) -> None:
    request = Request(title="t", description="d", status=current)
    now = datetime(2026, 12, 23, tzinfo=timezone.utc)
    lifecycle = RequestLifecycle()

    updated = lifecycle.transition(
        request,
        target,
        error_reason="boom" if target == RequestStatus.FAILED else None,
        now=now,
    )

    assert updated.status == target
    assert updated.updated_at == now
    if target == RequestStatus.FAILED:
        assert updated.error_reason == "boom"


@pytest.mark.parametrize(("current", "target"), FORBIDDEN)
def test_forbidden_transitions_raise(current: RequestStatus, target: RequestStatus) -> None:
    request = Request(
        title="t",
        description="d",
        status=current,
        error_reason="old" if current == RequestStatus.FAILED else None,
    )
    snapshot = (request.status, request.error_reason, request.updated_at)

    with pytest.raises(InvalidTransition):
        RequestLifecycle().transition(request, target)

    assert (request.status, request.error_reason, request.updated_at) == snapshot


def test_processing_redelivery_continues_same_row() -> None:
    request = Request(title="t", description="d", status=RequestStatus.PROCESSING)
    updated_at = request.updated_at

    claim = RequestLifecycle().start_processing(request)

    assert claim == "continued"
    assert request.status == RequestStatus.PROCESSING
    assert request.updated_at == updated_at


@pytest.mark.parametrize("status", [RequestStatus.DONE, RequestStatus.FAILED])
def test_terminal_status_is_not_changed(status: RequestStatus) -> None:
    request = Request(title="t", description="d", status=status, error_reason="keep")
    snapshot = (request.status, request.error_reason, request.updated_at)

    claim = RequestLifecycle().start_processing(request)

    assert claim == "skipped"
    assert (request.status, request.error_reason, request.updated_at) == snapshot


async def test_invalid_transition_handler_returns_409() -> None:
    async def boom() -> None:
        raise InvalidTransition(RequestStatus.QUEUED, RequestStatus.DONE)

    path = "/__test_invalid_transition"
    app.add_api_route(path, boom, methods=["GET"])
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            response = await client.get(path)
        assert response.status_code == 409
        assert "queued" in response.json()["detail"]
    finally:
        app.router.routes = [
            route for route in app.router.routes if getattr(route, "path", None) != path
        ]
