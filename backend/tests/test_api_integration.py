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
    assert "/health" in paths
