"""Phase 10, GOV-1: committees and members, meetings with minutes and actions, the policy register, the decision
log, vendors and the public transparency page, with permissions, plan gate, tenant isolation, audit contents and
deletion of names. The test clock is 2026-12-03."""

from typing import Any

import httpx

from tests.test_academics import ok, owner_exec
from tests.test_outcomes import owner_rows, signed_in
from tests.test_quality import upload
from tests.world import World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]

G = "/v1/governance"
COMMITTEE = {"name": "Quality Council", "purpose": "Oversees quality.", "cadence": "quarterly", "chairTitle": "Rector"}
MINUTES = "Present: the council. The council reviewed the survey results and agreed two actions."


async def committee(client: httpx.AsyncClient, headers: dict[str, str], **fields: Any) -> dict[str, Any]:
    result: dict[str, Any] = await ok(
        await client.post(f"{G}/committees", json={**COMMITTEE, **fields}, headers=headers), 201
    )
    return result


async def meeting(client: httpx.AsyncClient, headers: dict[str, str], committee_id: str) -> dict[str, Any]:
    body = {"committeeId": committee_id, "heldOn": "2026-11-10", "attendees": 7, "minutes": MINUTES}
    result: dict[str, Any] = await ok(await client.post(f"{G}/meetings", json=body, headers=headers), 201)
    return result


async def make_reviewer(world: World, key: str) -> None:
    await owner_exec(
        "UPDATE users SET role = 'externalReviewer', access_expires_at = now() + interval '10 days' WHERE id = :id",
        id=world.users[key],
    )


async def test_committees_and_members(world: World) -> None:
    coordinator, coord_h = await signed_in(world, "a-coordinator")  # Edit, not Approve
    admin, admin_h = await signed_in(world, "a-admin")  # QA Director: Edit and Approve
    created = await committee(coordinator, coord_h)
    assert created["published"] is False and created["members"] == [] and created["meetings"] == 0
    duplicate = await coordinator.post(
        f"{G}/committees", json={**COMMITTEE, "name": " quality council "}, headers=coord_h
    )
    assert duplicate.status_code == 409 and duplicate.json() == {"error": "committee_exists"}
    path = f"{G}/committees/{created['id']}"
    edited = await ok(await coordinator.put(path, json={**COMMITTEE, "cadence": "monthly"}, headers=coord_h))
    assert edited["cadence"] == "monthly"

    people = await ok(await coordinator.get(f"{G}/people"))
    faculty = next(p for p in people if p["name"] == "a-faculty")
    with_account = await ok(
        await coordinator.post(
            f"{path}/members",
            json={"userId": faculty["id"], "memberRole": "secretary", "name": "ignored"},
            headers=coord_h,
        ),
        201,
    )
    assert [(m["name"], m["memberRole"], m["hasAccount"]) for m in with_account["members"]] == [
        ("a-faculty", "secretary", True)
    ]
    again = await coordinator.post(
        f"{path}/members", json={"userId": faculty["id"], "memberRole": "member"}, headers=coord_h
    )
    assert again.status_code == 409
    named = await ok(
        await coordinator.post(
            f"{path}/members", json={"name": "External member", "memberRole": "observer"}, headers=coord_h
        ),
        201,
    )
    assert [m["name"] for m in named["members"]] == ["a-faculty", "External member"]
    other_university = str(world.users["b-admin"])
    stranger = await coordinator.post(
        f"{path}/members", json={"userId": other_university, "memberRole": "member"}, headers=coord_h
    )
    assert stranger.status_code == 422 and stranger.json() == {"error": "user_not_found"}
    removed = await ok(await coordinator.delete(f"{path}/members/{named['members'][1]['id']}", headers=coord_h))
    assert len(removed["members"]) == 1

    assert (await coordinator.post(f"{path}/publish", headers=coord_h)).status_code == 403
    published = await ok(await admin.post(f"{path}/publish", headers=admin_h))
    assert published["published"] and published["publishedBy"] == "a-admin"

    await meeting(coordinator, coord_h, created["id"])
    assert (await coordinator.delete(path, headers=coord_h)).status_code == 403  # deleting needs Approve
    refused = await admin.delete(path, headers=admin_h)
    assert refused.status_code == 409 and refused.json() == {"error": "committee_has_meetings"}
    empty = await committee(coordinator, coord_h, name="Ethics Board")
    await ok(await admin.delete(f"{G}/committees/{empty['id']}", headers=admin_h), 204)

    other, other_h = await signed_in(world, "b-qa")
    assert await ok(await other.get(f"{G}/committees")) == []
    hidden = await other.put(path, json=COMMITTEE, headers=other_h)
    assert hidden.status_code == 404 and hidden.json() == {"error": "committee_not_found"}
    for client in (coordinator, admin, other):
        await client.aclose()


async def test_minutes_are_final_once_approved_and_actions_are_tracked(world: World) -> None:
    coordinator, coord_h = await signed_in(world, "a-coordinator")
    admin, admin_h = await signed_in(world, "a-admin")
    council = await committee(coordinator, coord_h)
    held = await meeting(coordinator, coord_h, council["id"])
    path = f"{G}/meetings/{held['id']}"
    assert held["minutesStatus"] == "draft" and held["committeeName"] == "Quality Council"

    people = await ok(await coordinator.get(f"{G}/people"))
    faculty_id = next(p["id"] for p in people if p["name"] == "a-faculty")
    late = await ok(
        await coordinator.post(
            f"{path}/actions",
            json={"description": "Publish the survey report", "ownerId": faculty_id, "dueOn": "2026-11-20"},
            headers=coord_h,
        ),
        201,
    )
    await ok(
        await coordinator.post(
            f"{path}/actions",
            json={"description": "Plan the spring survey", "ownerName": "QA Office", "dueOn": "2027-01-15"},
            headers=coord_h,
        ),
        201,
    )
    overdue_action = next(a for a in late["actions"] if a["description"] == "Publish the survey report")
    assert overdue_action["overdue"] and overdue_action["ownerName"] == "a-faculty"
    await ok(
        await coordinator.put(
            path, json={"heldOn": "2026-11-10", "attendees": 8, "minutes": MINUTES + " More."}, headers=coord_h
        )
    )

    assert (await coordinator.post(f"{path}/approve", headers=coord_h)).status_code == 403
    approved = await ok(await admin.post(f"{path}/approve", headers=admin_h))
    assert approved["minutesStatus"] == "approved" and approved["approvedBy"] == "a-admin"
    final = await coordinator.put(
        path, json={"heldOn": "2026-11-10", "attendees": 8, "minutes": "Changed."}, headers=coord_h
    )
    assert final.status_code == 409 and final.json() == {"error": "minutes_approved"}
    for refused in (
        await coordinator.post(
            f"{path}/actions", json={"description": "x", "ownerName": "y", "dueOn": "2027-01-01"}, headers=coord_h
        ),
        await coordinator.patch(f"{G}/actions/{overdue_action['id']}", json={"dueOn": "2027-02-01"}, headers=coord_h),
        await coordinator.delete(path, headers=coord_h),
    ):
        assert refused.status_code == 409 and refused.json() == {"error": "minutes_approved"}

    # The overdue list feeds the dashboard and the bell.
    overdue = await ok(await admin.get(f"{G}/actions?overdue=true"))
    assert [(a["description"], a["committeeName"]) for a in overdue] == [
        ("Publish the survey report", "Quality Council")
    ]
    bell = await ok(await admin.get("/v1/notifications"))
    assert any(i["kind"] == "meetingActionOverdue" and i["code"] == "Quality Council" for i in bell)

    # The linked owner marks it done, without the Edit right; others without it may not.
    await make_reviewer(world, "a-faculty")
    owner, owner_h = await signed_in(world, "a-faculty")
    mine = next(a for a in await ok(await owner.get(f"{G}/actions")) if a["mine"])
    assert mine["id"] == overdue_action["id"]
    assert (
        await owner.patch(f"{G}/actions/{mine['id']}", json={"dueOn": "2027-01-01"}, headers=owner_h)
    ).status_code == 403
    done = await ok(await owner.patch(f"{G}/actions/{mine['id']}", json={"status": "done"}, headers=owner_h))
    assert next(a for a in done["actions"] if a["id"] == mine["id"])["doneBy"] == "a-faculty"
    assert await ok(await admin.get(f"{G}/actions?overdue=true")) == []

    # External Reviewers see approved minutes only.
    draft = await meeting(coordinator, coord_h, council["id"])
    seen = [m["id"] for m in await ok(await owner.get(f"{G}/meetings"))]
    assert held["id"] in seen and draft["id"] not in seen
    assert len(await ok(await admin.get(f"{G}/meetings?committeeId={council['id']}"))) == 2
    await ok(await coordinator.delete(f"{G}/meetings/{draft['id']}", headers=coord_h), 204)

    # Minutes never reach the audit log.
    rows = await owner_rows("SELECT action, details::text FROM audit_log WHERE target_id = :id", id=held["id"])
    assert {action for action, _ in rows} >= {"meetingCreated", "minutesSaved", "minutesApproved", "meetingActionDone"}
    assert not any("survey" in (details or "").lower() for _, details in rows)
    for client in (coordinator, admin, owner):
        await client.aclose()


async def test_policy_versions_reviews_and_evidence(world: World) -> None:
    coordinator, coord_h = await signed_in(world, "a-coordinator")
    admin, admin_h = await signed_in(world, "a-admin")
    first = {"version": "1.0", "summary": "Sets the review cycle.", "reviewDue": "2027-01-15"}
    policy = {
        "title": "Quality Assurance Policy",
        "ownerName": "QA Office",
        "category": "Quality",
        "firstVersion": first,
    }

    missing = await coordinator.post(
        f"{G}/policies", json={**policy, "firstVersion": {**first, "evidenceCode": "EV-404"}}, headers=coord_h
    )
    assert missing.status_code == 404 and missing.json() == {"error": "evidence_not_found"}
    code = await upload(coordinator, coord_h)
    created = await ok(
        await coordinator.post(
            f"{G}/policies", json={**policy, "firstVersion": {**first, "evidenceCode": code}}, headers=coord_h
        ),
        201,
    )
    assert created["code"] == "POL-001" and created["reviewState"] == "draft" and created["current"] is None
    assert created["draft"]["evidenceCode"] == code
    path = f"{G}/policies/{created['id']}"

    early = await admin.post(f"{path}/publish", headers=admin_h)
    assert early.status_code == 409 and early.json() == {"error": "policy_not_approved"}
    assert (
        await coordinator.post(f"{G}/policy-versions/{created['draft']['id']}/approve", headers=coord_h)
    ).status_code == 403
    approved = await ok(await admin.post(f"{G}/policy-versions/{created['draft']['id']}/approve", headers=admin_h))
    # Review due 2027-01-15 is within 60 days of 2026-12-03.
    assert approved["reviewState"] == "reviewDue" and approved["current"]["approvedBy"] == "a-admin"
    bell = await ok(await coordinator.get("/v1/notifications"))
    assert any(i["kind"] == "policyReviewDue" and i["code"] == "POL-001" for i in bell)

    second = {"version": "2.0", "summary": "Adds an annual cycle.", "reviewDue": "2028-12-01"}
    drafted = await ok(await coordinator.post(f"{path}/versions", json=second, headers=coord_h), 201)
    assert drafted["draft"]["version"] == "2.0" and drafted["current"]["version"] == "1.0"
    twice = await coordinator.post(f"{path}/versions", json={**second, "version": "3.0"}, headers=coord_h)
    assert twice.status_code == 409 and twice.json() == {"error": "draft_exists"}
    same = await coordinator.put(
        f"{G}/policy-versions/{drafted['draft']['id']}", json={**second, "version": "1.0"}, headers=coord_h
    )
    assert same.status_code == 409 and same.json() == {"error": "version_exists"}
    newer = await ok(await admin.post(f"{G}/policy-versions/{drafted['draft']['id']}/approve", headers=admin_h))
    assert newer["reviewState"] == "current" and newer["current"]["version"] == "2.0"
    assert [(v["version"], v["status"]) for v in newer["versions"]] == [("2.0", "approved"), ("1.0", "superseded")]
    refused = await coordinator.delete(path, headers=coord_h)
    assert refused.status_code == 409 and refused.json() == {"error": "policy_approved"}

    # A policy never approved may be deleted; the next policy takes the next free code.
    scrap = await ok(
        await coordinator.post(f"{G}/policies", json={**policy, "title": "Draft only"}, headers=coord_h), 201
    )
    assert scrap["code"] == "POL-002"
    await ok(await coordinator.delete(f"{G}/policies/{scrap['id']}", headers=coord_h), 204)
    third = await ok(await coordinator.post(f"{G}/policies", json={**policy, "title": "Third"}, headers=coord_h), 201)
    assert third["code"] == "POL-002"  # the highest code in use is POL-001 again

    # Overdue once the review date passes.
    world.clock.advance(days=800)
    await admin.aclose()
    admin, admin_h = await signed_in(world, "a-admin")  # the earlier session has expired
    late = next(p for p in await ok(await admin.get(f"{G}/policies")) if p["code"] == "POL-001")
    assert late["reviewState"] == "overdue"
    rows = await owner_rows("SELECT details::text FROM audit_log WHERE target_id = 'POL-001'")
    assert rows and not any("cycle" in (details or "") for (details,) in rows)
    for client in (coordinator, admin):
        await client.aclose()


async def test_decisions_belong_to_a_committee_and_its_meetings(world: World) -> None:
    coordinator, coord_h = await signed_in(world, "a-coordinator")
    council = await committee(coordinator, coord_h)
    board = await committee(coordinator, coord_h, name="Academic Board")
    held = await meeting(coordinator, coord_h, council["id"])
    body = {
        "committeeId": council["id"],
        "meetingId": held["id"],
        "decidedOn": "2026-11-10",
        "summary": "Adopt the plan.",
        "rationale": "Survey results.",
    }
    first = await ok(await coordinator.post(f"{G}/decisions", json=body, headers=coord_h), 201)
    assert first["code"] == "D-001" and first["meetingDate"] == "2026-11-10" and first["recordedBy"] == "a-coordinator"
    wrong = await coordinator.post(f"{G}/decisions", json={**body, "committeeId": board["id"]}, headers=coord_h)
    assert wrong.status_code == 422 and wrong.json() == {"error": "meeting_not_in_committee"}
    second = await ok(await coordinator.post(f"{G}/decisions", json={**body, "meetingId": None}, headers=coord_h), 201)
    assert second["code"] == "D-002" and second["meetingId"] is None
    edited = await ok(
        await coordinator.put(f"{G}/decisions/{first['id']}", json={**body, "summary": "Adopt it."}, headers=coord_h)
    )
    assert edited["summary"] == "Adopt it."

    # Deleting a draft meeting keeps its decisions, without the link.
    await ok(await coordinator.delete(f"{G}/meetings/{held['id']}", headers=coord_h), 204)
    kept = await ok(await coordinator.get(f"{G}/decisions"))
    assert {d["code"] for d in kept} == {"D-001", "D-002"} and all(d["meetingId"] is None for d in kept)
    await make_reviewer(world, "a-faculty")
    reviewer, reviewer_h = await signed_in(world, "a-faculty")
    assert (await reviewer.post(f"{G}/decisions", json=body, headers=reviewer_h)).status_code == 403
    assert len(await ok(await reviewer.get(f"{G}/decisions"))) == 2
    for client in (coordinator, reviewer):
        await client.aclose()


async def test_vendors_with_computed_states(world: World) -> None:
    coordinator, coord_h = await signed_in(world, "a-coordinator")
    admin, admin_h = await signed_in(world, "a-admin")
    vendor = {
        "name": "Cloud LMS",
        "service": "Learning platform",
        "ownerName": "IT Office",
        "risk": "high",
        "dueDiligence": "complete",
        "dueDiligenceOn": "2025-11-01",
        "contractEnd": "2027-02-01",
        "nextReview": "2026-11-30",
    }
    undated = await coordinator.post(f"{G}/vendors", json={**vendor, "dueDiligenceOn": None}, headers=coord_h)
    assert undated.status_code == 422
    added = await ok(await coordinator.post(f"{G}/vendors", json=vendor, headers=coord_h), 201)
    # Completed 2025-11-01, valid 12 months: expired on 2026-12-03. Contract ends within 90 days. Review passed.
    assert added["dueDiligence"] == "expired" and added["dueDiligenceExpiresOn"] == "2026-11-01"
    assert added["contractState"] == "ending" and added["reviewOverdue"] is True
    renewed = await ok(
        await coordinator.put(
            f"{G}/vendors/{added['id']}",
            json={**vendor, "dueDiligenceOn": "2026-10-01", "contractEnd": None, "nextReview": "2027-06-01"},
            headers=coord_h,
        )
    )
    assert renewed["dueDiligence"] == "complete" and renewed["contractState"] == "none" and not renewed["reviewOverdue"]
    pending = await ok(
        await coordinator.post(
            f"{G}/vendors", json={**vendor, "name": "Printing", "dueDiligence": "pending"}, headers=coord_h
        ),
        201,
    )
    assert pending["dueDiligence"] == "pending" and pending["dueDiligenceOn"] is None
    duplicate = await coordinator.post(f"{G}/vendors", json={**vendor, "name": "cloud lms"}, headers=coord_h)
    assert duplicate.status_code == 409 and duplicate.json() == {"error": "vendor_exists"}
    assert (await coordinator.delete(f"{G}/vendors/{pending['id']}", headers=coord_h)).status_code == 403
    await ok(await admin.delete(f"{G}/vendors/{pending['id']}", headers=admin_h), 204)
    assert [v["name"] for v in await ok(await admin.get(f"{G}/vendors"))] == ["Cloud LMS"]
    for client in (coordinator, admin):
        await client.aclose()


async def test_the_public_page_shows_only_what_people_approved(world: World) -> None:
    admin, admin_h = await signed_in(world, "a-admin")
    coordinator, coord_h = await signed_in(world, "a-coordinator")
    slug = f"a-{world.suffix}"
    public = world.client()
    unknown = await public.get("/v1/public/transparency/no-such-university")
    switched_off = await public.get(f"/v1/public/transparency/{slug}")
    assert unknown.status_code == switched_off.status_code == 404
    assert unknown.json() == switched_off.json() == {"error": "transparency_unavailable"}

    settings = await ok(await admin.get(f"{G}/transparency"))
    assert settings == {"enabled": False, "contact": None, "slug": slug, "updatedBy": None, "updatedAt": None}
    assert (
        await coordinator.put(f"{G}/transparency", json={"enabled": True, "contact": "qa@example.edu"}, headers=coord_h)
    ).status_code == 403
    assert (await admin.put(f"{G}/transparency", json={"enabled": True}, headers=admin_h)).status_code == 422
    await ok(await admin.put(f"{G}/transparency", json={"enabled": True, "contact": "qa@example.edu"}, headers=admin_h))

    council = await committee(coordinator, coord_h)
    await committee(coordinator, coord_h, name="Hidden Board")
    await ok(
        await coordinator.post(
            f"{G}/committees/{council['id']}/members",
            json={"name": "Dr Person", "memberRole": "chair"},
            headers=coord_h,
        ),
        201,
    )
    first = {"version": "1.0", "summary": "Text.", "reviewDue": "2027-06-01"}
    shown = await ok(
        await coordinator.post(
            f"{G}/policies",
            json={"title": "Admissions Policy", "ownerName": "Registrar", "firstVersion": first},
            headers=coord_h,
        ),
        201,
    )
    await ok(
        await coordinator.post(
            f"{G}/policies",
            json={"title": "Draft Policy", "ownerName": "Registrar", "firstVersion": first},
            headers=coord_h,
        ),
        201,
    )
    page = await ok(await public.get(f"/v1/public/transparency/{slug}"))
    assert page == {"university": "University A", "contact": "qa@example.edu", "policies": [], "committees": []}

    await ok(await admin.post(f"{G}/policy-versions/{shown['draft']['id']}/approve", headers=admin_h))
    await ok(await admin.post(f"{G}/policies/{shown['id']}/publish", headers=admin_h))
    await ok(await admin.post(f"{G}/committees/{council['id']}/publish", headers=admin_h))
    page = await ok(await public.get(f"/v1/public/transparency/{slug}"))
    assert [(p["code"], p["title"], p["version"], p["approvedOn"]) for p in page["policies"]] == [
        ("POL-001", "Admissions Policy", "1.0", "2026-12-03")
    ]
    assert page["committees"] == [
        {"name": "Quality Council", "purpose": "Oversees quality.", "cadence": "quarterly", "chairTitle": "Rector"}
    ]
    text = str(page)
    assert "Dr Person" not in text and "a-admin" not in text and "Registrar" not in text

    # Unpublished, switched off, or a plan without governance: gone again, with the same answer.
    await ok(await admin.post(f"{G}/committees/{council['id']}/unpublish", headers=admin_h))
    assert (await ok(await public.get(f"/v1/public/transparency/{slug}")))["committees"] == []
    await world.set_plan("a", "basic")
    assert (await public.get(f"/v1/public/transparency/{slug}")).json() == {"error": "transparency_unavailable"}
    for path in (f"{G}/committees", f"{G}/vendors", f"{G}/transparency", f"{G}/actions"):
        response = await admin.get(path)
        assert response.status_code == 402 and response.json() == {"error": "plan_required"}, path
    await world.set_plan("a", "pro")
    await ok(
        await admin.put(f"{G}/transparency", json={"enabled": False, "contact": "qa@example.edu"}, headers=admin_h)
    )
    assert (await public.get(f"/v1/public/transparency/{slug}")).status_code == 404
    rows = await owner_rows("SELECT details::text FROM audit_log WHERE action = 'transparencyChanged'")
    assert rows and not any("example.edu" in (details or "") for (details,) in rows)
    for client in (admin, coordinator, public):
        await client.aclose()


async def test_the_public_page_leaks_nothing_beyond_its_fixed_shape(world: World) -> None:
    """Every field the public page does not show carries a marker; no marker may appear in any public answer, and a
    switched-off page answers exactly like an unknown slug, whatever is published behind it."""
    admin, admin_h = await signed_in(world, "a-admin")
    coordinator, coord_h = await signed_in(world, "a-coordinator")
    slug = f"a-{world.suffix}"
    public = world.client()
    url = f"/v1/public/transparency/{slug}"
    unknown = await public.get("/v1/public/transparency/no-such-university")
    evidence = await upload(coordinator, coord_h)
    await ok(await admin.put(f"{G}/transparency", json={"enabled": True, "contact": "qa@example.edu"}, headers=admin_h))

    # A published committee whose members, meetings, minutes, actions and decisions are all private.
    council = await committee(coordinator, coord_h, name="Open Council", chairTitle="Rector")
    await committee(coordinator, coord_h, name="SECRET-unpublished-committee")
    await ok(
        await coordinator.post(
            f"{G}/committees/{council['id']}/members",
            json={"name": "SECRET-member", "memberRole": "chair"},
            headers=coord_h,
        ),
        201,
    )
    body = {"committeeId": council["id"], "heldOn": "2026-11-10", "attendees": 7, "minutes": "SECRET-draft-minutes"}
    draft_meeting = await ok(await coordinator.post(f"{G}/meetings", json=body, headers=coord_h), 201)
    approved = await ok(
        await coordinator.post(f"{G}/meetings", json={**body, "minutes": "SECRET-approved-minutes"}, headers=coord_h),
        201,
    )
    await ok(
        await coordinator.post(
            f"{G}/meetings/{approved['id']}/actions",
            json={"description": "SECRET-action", "ownerName": "SECRET-action-owner", "dueOn": "2026-11-20"},
            headers=coord_h,
        ),
        201,
    )
    await ok(await admin.post(f"{G}/meetings/{approved['id']}/approve", headers=admin_h))
    await ok(
        await coordinator.post(
            f"{G}/decisions",
            json={
                "committeeId": council["id"],
                "meetingId": draft_meeting["id"],
                "decidedOn": "2026-11-10",
                "summary": "SECRET-decision",
                "rationale": "SECRET-rationale",
            },
            headers=coord_h,
        ),
        201,
    )
    await ok(
        await coordinator.post(
            f"{G}/vendors",
            json={
                "name": "SECRET-vendor",
                "service": "SECRET-service",
                "ownerName": "SECRET-vendor-owner",
                "risk": "high",
                "dueDiligence": "pending",
                "nextReview": "2027-01-01",
            },
            headers=coord_h,
        ),
        201,
    )
    await ok(await admin.post(f"{G}/committees/{council['id']}/publish", headers=admin_h))

    # Policies: one approved and published (with a newer draft), one approved but unpublished, one draft only.
    def first(marker: str) -> dict[str, Any]:
        return {
            "version": "1.0",
            "summary": f"SECRET-{marker}-summary",
            "evidenceCode": evidence,
            "reviewDue": "2027-06-01",
        }

    shown = await ok(
        await coordinator.post(
            f"{G}/policies",
            json={
                "title": "Open Policy",
                "ownerName": "SECRET-policy-owner",
                "category": "SECRET-category",
                "firstVersion": first("shown"),
            },
            headers=coord_h,
        ),
        201,
    )
    hidden = await ok(
        await coordinator.post(
            f"{G}/policies",
            json={"title": "SECRET-unpublished-policy", "ownerName": "Registrar", "firstVersion": first("hidden")},
            headers=coord_h,
        ),
        201,
    )
    drafted = await ok(
        await coordinator.post(
            f"{G}/policies",
            json={"title": "SECRET-draft-policy", "ownerName": "Registrar", "firstVersion": first("draft")},
            headers=coord_h,
        ),
        201,
    )
    for policy in (shown, hidden):
        await ok(await admin.post(f"{G}/policy-versions/{policy['draft']['id']}/approve", headers=admin_h))
    await ok(await admin.post(f"{G}/policies/{shown['id']}/publish", headers=admin_h))
    refused = await admin.post(f"{G}/policies/{drafted['id']}/publish", headers=admin_h)
    assert refused.status_code == 409 and refused.json() == {"error": "policy_not_approved"}
    await ok(
        await coordinator.post(
            f"{G}/policies/{shown['id']}/versions",
            json={"version": "SECRET-2.0", "summary": "SECRET-new-draft", "reviewDue": "2028-01-01"},
            headers=coord_h,
        ),
        201,
    )

    def assert_clean(response: httpx.Response) -> dict[str, Any]:
        assert response.status_code == 200, response.text
        assert "SECRET" not in response.text and evidence not in response.text
        for marker in ("a-admin", "a-coordinator", "Registrar"):
            assert marker not in response.text, marker
        page: dict[str, Any] = response.json()
        assert set(page) == {"university", "contact", "policies", "committees"}
        assert all(set(p) == {"code", "title", "version", "approvedOn"} for p in page["policies"])
        assert all(set(c) == {"name", "purpose", "cadence", "chairTitle"} for c in page["committees"])
        return page

    page = assert_clean(await public.get(url))
    assert [(p["title"], p["version"]) for p in page["policies"]] == [("Open Policy", "1.0")]
    assert [c["name"] for c in page["committees"]] == ["Open Council"]

    # Approving the new draft replaces the version shown; the superseded one is gone.
    current = await ok(await coordinator.get(f"{G}/policies"))
    newer = next(p for p in current if p["id"] == shown["id"])["draft"]
    await ok(
        await coordinator.put(
            f"{G}/policy-versions/{newer['id']}",
            json={"version": "2.0", "summary": "SECRET-new-draft", "reviewDue": "2028-01-01"},
            headers=coord_h,
        )
    )
    await ok(await admin.post(f"{G}/policy-versions/{newer['id']}/approve", headers=admin_h))
    page = assert_clean(await public.get(url))
    assert [(p["title"], p["version"]) for p in page["policies"]] == [("Open Policy", "2.0")]

    # Switched off, or the university suspended, with everything still published: byte for byte the unknown answer.
    async def assert_unknown() -> None:
        response = await public.get(url)
        assert response.status_code == unknown.status_code == 404
        assert response.content == unknown.content
        assert response.headers.get("content-type") == unknown.headers.get("content-type")

    await ok(
        await admin.put(f"{G}/transparency", json={"enabled": False, "contact": "qa@example.edu"}, headers=admin_h)
    )
    await assert_unknown()
    await ok(await admin.put(f"{G}/transparency", json={"enabled": True, "contact": "qa@example.edu"}, headers=admin_h))
    assert_clean(await public.get(url))
    await owner_exec("UPDATE universities SET status = 'suspended' WHERE id = :id", id=world.universities["a"])
    try:
        await assert_unknown()
    finally:
        await owner_exec("UPDATE universities SET status = 'active' WHERE id = :id", id=world.universities["a"])
    for client in (admin, coordinator, public):
        await client.aclose()


async def test_delete_my_data_replaces_governance_names(world: World) -> None:
    admin, admin_h = await signed_in(world, "a-admin")
    coordinator, coord_h = await signed_in(world, "a-coordinator")
    council = await committee(admin, admin_h)
    held = await meeting(admin, admin_h, council["id"])
    coordinator_id = str(world.users["a-coordinator"])
    await ok(
        await admin.post(
            f"{G}/committees/{council['id']}/members",
            json={"userId": coordinator_id, "memberRole": "member"},
            headers=admin_h,
        ),
        201,
    )
    await ok(
        await admin.post(
            f"{G}/meetings/{held['id']}/actions",
            json={"description": "Report back", "ownerId": coordinator_id, "dueOn": "2027-01-01"},
            headers=admin_h,
        ),
        201,
    )
    policy = await ok(
        await coordinator.post(
            f"{G}/policies",
            json={
                "title": "Policy",
                "ownerId": coordinator_id,
                "firstVersion": {"version": "1", "reviewDue": "2027-06-01"},
            },
            headers=coord_h,
        ),
        201,
    )
    await ok(await coordinator.post("/v1/me/deletion", headers=coord_h))

    committees = await ok(await admin.get(f"{G}/committees"))
    assert [(m["name"], m["hasAccount"]) for m in committees[0]["members"]] == [("Deleted user", False)]
    action = (await ok(await admin.get(f"{G}/actions")))[0]
    assert action["ownerName"] == "Deleted user"
    found = next(p for p in await ok(await admin.get(f"{G}/policies")) if p["id"] == policy["id"])
    assert found["ownerName"] == "Deleted user" and found["draft"]["draftedBy"] == "Deleted user"
    assert await owner_rows("SELECT 1 FROM meeting_actions WHERE owner_id = :id", id=world.users["a-coordinator"]) == []
    for client in (admin, coordinator):
        await client.aclose()
