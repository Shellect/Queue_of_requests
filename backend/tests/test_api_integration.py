from httpx import AsyncClient

from tests.conftest import FakeQueue


async def test_create_request_returns_201_queued(
    client: AsyncClient, fake_queue: FakeQueue
) -> None:
    response = await client.post(
        "/api/requests",
        json={"title": "Не приходит письмо", "description": "После сброса пароля"},
    )

    assert response.status_code == 201
    body = response.json()
    assert body["title"] == "Не приходит письмо"
    assert body["status"] == "queued"
    assert body["error_reason"] is None
    assert fake_queue.jobs
    assert str(fake_queue.jobs[0]) == body["id"]


async def test_create_rejects_empty_title_and_too_long_fields(client: AsyncClient) -> None:
    empty = await client.post("/api/requests", json={"title": "   ", "description": "x"})
    long_title = await client.post(
        "/api/requests", json={"title": "a" * 201, "description": "x"}
    )
    extra_status = await client.post(
        "/api/requests",
        json={"title": "ok", "description": "x", "status": "done"},
    )

    assert empty.status_code == 422
    assert long_title.status_code == 422
    assert extra_status.status_code == 422


async def test_list_filter_and_pagination(client: AsyncClient) -> None:
    first = (await client.post("/api/requests", json={"title": "one", "description": ""})).json()
    second = (await client.post("/api/requests", json={"title": "two", "description": ""})).json()
    await client.post("/api/requests", json={"title": "three", "description": ""})

    page = await client.get("/api/requests", params={"limit": 2, "offset": 0})
    assert page.status_code == 200
    payload = page.json()
    assert payload["total"] == 3
    assert payload["limit"] == 2
    assert payload["offset"] == 0
    assert len(payload["items"]) == 2
    assert payload["items"][0]["title"] == "three"

    filtered = await client.get("/api/requests", params={"status": "queued"})
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 3

    empty_done = await client.get("/api/requests", params={"status": "done"})
    assert empty_done.json()["total"] == 0
    assert first["id"] != second["id"]


async def test_get_card_and_404(client: AsyncClient) -> None:
    created = (
        await client.post("/api/requests", json={"title": "card", "description": "text"})
    ).json()

    card = await client.get(f"/api/requests/{created['id']}")
    assert card.status_code == 200
    assert card.json()["id"] == created["id"]
    assert card.json()["description"] == "text"

    missing = await client.get("/api/requests/00000000-0000-0000-0000-000000000001")
    assert missing.status_code == 404


async def test_openapi_contains_request_paths(client: AsyncClient) -> None:
    paths = (await client.get("/openapi.json")).json()["paths"]
    assert "/api/requests" in paths
    assert "/api/requests/{request_id}" in paths
    assert "patch" in paths["/api/requests/{request_id}"]
    assert "/health" in paths


async def test_patch_status_follows_allowed_transitions(client: AsyncClient) -> None:
    created = (
        await client.post("/api/requests", json={"title": "manual", "description": ""})
    ).json()
    request_id = created["id"]

    processing = await client.patch(
        f"/api/requests/{request_id}", json={"status": "processing"}
    )
    assert processing.status_code == 200
    assert processing.json()["status"] == "processing"

    done = await client.patch(f"/api/requests/{request_id}", json={"status": "done"})
    assert done.status_code == 200
    assert done.json()["status"] == "done"
    assert done.json()["error_reason"] is None


async def test_patch_failed_writes_reason(client: AsyncClient) -> None:
    created = (
        await client.post("/api/requests", json={"title": "broken", "description": ""})
    ).json()
    request_id = created["id"]

    await client.patch(f"/api/requests/{request_id}", json={"status": "processing"})
    failed = await client.patch(
        f"/api/requests/{request_id}",
        json={"status": "failed", "error_reason": "Оператор остановил обработку"},
    )

    assert failed.status_code == 200
    body = failed.json()
    assert body["status"] == "failed"
    assert body["error_reason"] == "Оператор остановил обработку"


async def test_patch_forbidden_transition_returns_409(client: AsyncClient) -> None:
    created = (
        await client.post("/api/requests", json={"title": "skip", "description": ""})
    ).json()

    response = await client.patch(
        f"/api/requests/{created['id']}", json={"status": "done"}
    )

    assert response.status_code == 409
    assert "queued" in response.json()["detail"]
    card = await client.get(f"/api/requests/{created['id']}")
    assert card.json()["status"] == "queued"


async def test_patch_missing_request_returns_404(client: AsyncClient) -> None:
    response = await client.patch(
        "/api/requests/00000000-0000-0000-0000-000000000001",
        json={"status": "processing"},
    )
    assert response.status_code == 404
