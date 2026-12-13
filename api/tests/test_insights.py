"""Phase 11: dashboard insights (signals worked out from live records, each naming its records) and the AI digest
(an AI suggestion over those signals only, plan feature "ai", rate-limited with the assistant, never stored)."""

import pytest

from app.services import assistant as assistant_service
from app.services import insights as insights_service
from tests.test_assistant import standing_in
from tests.test_outcomes import owner_run, signed_in
from tests.test_quality import FRAMEWORK, ok, upload
from tests.test_risks import RISK
from tests.world import World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]

DIGEST = {"status": "drafted", "text": "Start with R-001.", "sources": [], "dropped": 0, "model": "demo-draft"}


async def test_insights_name_their_records_within_the_plan(world: World) -> None:
    admin, h = await signed_in(world, "a-admin")
    framework = await world.framework(admin, "a", FRAMEWORK)
    first = await ok(await admin.get("/v1/dashboard/insights"))
    assert [i["kind"] for i in first["insights"]] == ["criteriaMissing"]
    assert first["insights"][0]["codes"] == [framework["criteria"][0]["code"]]

    code = await upload(admin, h)
    await owner_run("UPDATE documents SET expires_on = DATE '2020-01-01' WHERE code = :c AND university_id = :u",
                    c=code, u=world.universities["a"])  # fmt: skip
    await ok(await admin.post("/v1/risks", json={**RISK, "ownerName": "QA Office"}, headers=h), 201)
    found = (await ok(await admin.get("/v1/dashboard/insights")))["insights"]
    by_kind = {i["kind"]: i for i in found}
    assert by_kind["evidenceExpired"]["codes"] == [code] and by_kind["evidenceExpired"]["severity"] == "high"
    assert by_kind["highRisks"]["codes"] == ["R-001"] and by_kind["highRisks"]["href"] == "/audits?tab=risks"
    assert [i["severity"] for i in found] == sorted((i["severity"] for i in found), key=["high", "medium", "low"].index)

    # Basic plan: no quality signals. Another university sees none of this.
    await world.set_plan("a", "basic")
    assert "highRisks" not in {i["kind"] for i in (await ok(await admin.get("/v1/dashboard/insights")))["insights"]}
    other, _ = await signed_in(world, "b-admin")
    assert (await ok(await other.get("/v1/dashboard/insights")))["insights"] == []


def test_the_digest_facts_carry_every_number_and_code() -> None:
    from app.schemas.insights import InsightOut

    text = insights_service.facts(
        [InsightOut(kind="highRisks", severity="high", count=2, codes=["R-001", "R-004"], href="/audits")]
    )
    assert text == "Open risks in the critical band (score 15 or more): 2 (R-001, R-004). Severity: high."


async def test_the_digest_is_an_ai_suggestion_over_the_signals(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    admin, h = await signed_in(world, "a-admin")
    other, oh = await signed_in(world, "b-qa")
    assert (await other.post("/v1/dashboard/insights/digest", json={}, headers=oh)).json() == {"error": "no_insights"}
    await ok(await admin.post("/v1/risks", json={**RISK, "ownerName": "QA Office"}, headers=h), 201)
    async with standing_in() as stand_in:
        stand_in.reply = DIGEST
        assert (await admin.post("/v1/dashboard/insights/digest", json={})).status_code == 403  # CSRF
        digest = await ok(await admin.post("/v1/dashboard/insights/digest", json={"locale": "ar"}, headers=h))
        assert (digest["status"], digest["text"], digest["suggestion"]) == ("drafted", "Start with R-001.", True)
        sent = stand_in.seen[-1]
        assert (sent["kind"], sent["locale"], sent["programs"]) == ("digest", "ar", None)
        assert "R-001" in sent["text"]

        # The External Reviewer has no rights: the digest spends model tokens, so it needs Edit like the assistant.
        await owner_run(
            "UPDATE users SET role = 'externalReviewer', access_expires_at = now() + interval '10 days' WHERE id = :id",
            id=world.users["a-faculty"],
        )
        reviewer, rh = await signed_in(world, "a-faculty")
        assert (await reviewer.post("/v1/dashboard/insights/digest", json={}, headers=rh)).status_code == 403
        university_admin, uh = await signed_in(world, "b-admin")  # Administer, not Edit
        assert (await university_admin.post("/v1/dashboard/insights/digest", json={}, headers=uh)).status_code == 403

        stand_in.reply = {**DIGEST, "status": "rejected", "text": ""}
        rejected = await ok(await admin.post("/v1/dashboard/insights/digest", json={}, headers=h))
        assert (rejected["status"], rejected["text"]) == ("rejected", "")

        monkeypatch.setattr(assistant_service, "PER_HOUR", 2)
        limited = await admin.post("/v1/dashboard/insights/digest", json={}, headers=h)
        assert limited.status_code == 429

    await world.set_plan("a", "basic")
    assert (await admin.post("/v1/dashboard/insights/digest", json={}, headers=h)).status_code == 402
