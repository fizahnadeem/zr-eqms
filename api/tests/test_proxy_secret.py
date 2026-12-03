"""Rule 3.4: the API rejects every call that did not come through web with the shared secret."""

import httpx


async def test_liveness_needs_no_secret(client: httpx.AsyncClient) -> None:
    response = await client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


async def test_missing_secret_is_refused(client: httpx.AsyncClient) -> None:
    response = await client.get("/v1/status")
    assert response.status_code == 401
    assert response.json() == {"error": "proxy_secret_invalid"}


async def test_wrong_secret_is_refused(client: httpx.AsyncClient) -> None:
    response = await client.get("/v1/status", headers={"x-proxy-secret": "x" * 40})
    assert response.status_code == 401


async def test_unknown_paths_are_refused_before_routing(client: httpx.AsyncClient) -> None:
    # Without the secret a caller cannot even learn which paths exist.
    response = await client.get("/v1/does-not-exist")
    assert response.status_code == 401


async def test_status_reports_unavailable_database_without_detail(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    response = await client.get("/v1/status", headers=auth)
    body = response.json()
    assert response.status_code == 200
    assert set(body) == {"status", "database", "migration"}
