"""Slice 8: the local walkthrough seed creates predictable accounts, so it must refuse anywhere but a local stack.
Its full run (every role with scope in the five demo universities) is checked on the local stack by
frontend/scripts/stack-crawl-check.mjs --walkthrough."""

import pytest

from app import cli
from app.core.config import get_settings


@pytest.mark.parametrize(
    ("public_url", "real_data"),
    [
        ("https://eqms.zircomium.com", False),
        ("https://localhost.evil.example", False),
        ("https://eqms.localhost", True),
    ],
)
async def test_walkthrough_seed_refuses_outside_a_local_stack(
    monkeypatch: pytest.MonkeyPatch, public_url: str, real_data: bool
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "public_url", public_url)
    monkeypatch.setattr(settings, "real_data_allowed", real_data)
    with pytest.raises(SystemExit, match="local stack only"):
        await cli.seed_walkthrough()


def test_walkthrough_has_one_account_per_role() -> None:
    from app.core.permissions import Role

    assert sorted(role for _, role, _ in cli.WALKTHROUGH_ROLES) == sorted(role.value for role in Role)
    assert cli.walkthrough_email("qa", "demo-ksa") == "qa@demo-ksa.example.edu"
