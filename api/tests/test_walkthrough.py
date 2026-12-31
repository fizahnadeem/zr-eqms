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


def test_walkthrough_has_enough_approvers_for_a_curriculum_chain() -> None:
    """QA review: a curriculum version needs three approvers who are not its author, one step each. Each demo
    university gets two more QA Directors, so the default three-step chain can be approved whoever drafts it
    (QA Director, Dean or Programme Coordinator)."""
    from app.core.permissions import RIGHTS, Right

    accounts = cli.WALKTHROUGH_ROLES + cli.WALKTHROUGH_APPROVERS
    approvers = [key for key, role, _ in accounts if role in RIGHTS[Right.APPROVE]]
    assert len(approvers) >= 4 and len(set(approvers)) == len(approvers)
    assert {key for key, _, _ in cli.WALKTHROUGH_APPROVERS} == {"qa2", "qa3"}
    assert cli.walkthrough_email("qa2", "demo") == "qa2@demo.example.edu"
