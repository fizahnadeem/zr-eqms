"""Rule 3.4: one error format, matching docs/API_CONTRACT.md. Internal details never leak."""

import httpx
from fastapi import FastAPI
from pydantic import BaseModel, Field

from app.core.errors import ApiError, install_error_handlers
from tests.conftest import TEST_SECRET


class Payload(BaseModel):
    title: str = Field(min_length=1)
    size_kb: int = Field(gt=0)


def build_app() -> FastAPI:
    app = FastAPI()
    install_error_handlers(app)

    @app.post("/items")
    async def create(payload: Payload) -> dict[str, str]:
        return {"title": payload.title}

    @app.get("/conflict")
    async def conflict() -> None:
        raise ApiError(409, "evidence_version_conflict")

    @app.get("/boom")
    async def boom() -> None:
        raise RuntimeError("secret document text must not leak")

    return app


async def request(method: str, path: str, **kwargs: object) -> httpx.Response:
    transport = httpx.ASGITransport(app=build_app(), raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://api") as http:
        return await http.request(method, path, headers={"x-proxy-secret": TEST_SECRET}, **kwargs)  # type: ignore[arg-type]


async def test_validation_errors_list_fields_without_values() -> None:
    response = await request("POST", "/items", json={"title": "", "size_kb": -1})
    assert response.status_code == 422
    assert response.json() == {"error": "invalid_request", "fields": ["size_kb", "title"]}


async def test_api_errors_use_their_code() -> None:
    response = await request("GET", "/conflict")
    assert response.status_code == 409
    assert response.json() == {"error": "evidence_version_conflict"}


async def test_not_found_uses_the_same_shape() -> None:
    response = await request("GET", "/missing")
    assert response.status_code == 404
    assert response.json() == {"error": "not_found"}


async def test_unexpected_errors_hide_details() -> None:
    response = await request("GET", "/boom")
    assert response.status_code == 500
    assert response.json() == {"error": "internal_error"}
    assert "secret" not in response.text
