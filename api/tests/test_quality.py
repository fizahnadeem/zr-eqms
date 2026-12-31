"""Phase 8 through the HTTP API: self-study (ACC-3), surveys and the public link (SUR-1), KPIs (KPI-1), and the
closing-the-loop cycle of findings and actions (AUD-1, the phase 8 exit test), with permissions, tenant isolation
and deletion of names (rule 3.4, 3.6)."""

from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.services.surveys import analyse, validate_answers
from tests.world import OWNER_URL, World, needs_database, world

pytestmark = needs_database
__all__ = ["world"]

PDF = b"%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n"
FRAMEWORK = {
    "code": "ss-fw",
    "name": "Self-study framework",
    "body": "Test body",
    "version": "1.0",
    "criteria": [{"code": "S-1", "standard": "Governance", "title": "Mission approved"}],
}
SURVEY: dict[str, Any] = {
    "title": {"en": "Course survey", "ar": "استبيان", "ur": "سروے"},
    "audience": "students",
    "questions": [
        {"id": "q1", "type": "rating", "prompt": {"en": "Satisfied?"}, "required": True},
        {
            "id": "q2",
            "type": "single",
            "prompt": {"en": "Recommend?"},
            "required": True,
            "options": [{"value": "yes", "label": {"en": "Yes"}}, {"value": "no", "label": {"en": "No"}}],
        },
        {"id": "q3", "type": "text", "prompt": {"en": "One change?"}},
    ],
}
AUDITED = "SELECT action FROM audit_log WHERE target_id = :target AND university_id = :university ORDER BY created_at"
KPI = {"code": "kpi-sat", "name": "Course satisfaction", "category": "teaching", "unit": "number", "target": 4}


async def owner_rows(sql: str, **params: Any) -> list[Any]:
    engine = create_async_engine(OWNER_URL)
    async with engine.connect() as conn:
        rows = list((await conn.execute(text(sql), params)).all())
    await engine.dispose()
    return rows


async def signed_in(world: World, key: str) -> tuple[httpx.AsyncClient, dict[str, str]]:
    client = world.client()
    csrf = await world.sign_in(client, key)
    return client, {"x-csrf-token": csrf}


async def upload(client: httpx.AsyncClient, headers: dict[str, str]) -> str:
    form = {"title": "Tutoring schedule", "type": "minutes", "program": "BSCS", "owner": "QA Office"}
    response = await client.post("/v1/evidence", data=form, files={"file": ("plan.pdf", PDF)}, headers=headers)
    assert response.status_code == 201, response.text
    code: str = response.json()["id"]
    return code


async def ok(response: httpx.Response, status: int = 200) -> Any:
    assert response.status_code == status, response.text
    return response.json()


# --- Self-study ---


async def test_self_study_cites_evidence_and_needs_an_approver(world: World) -> None:
    admin, headers = await signed_in(world, "a-admin")
    framework = await world.framework(admin, "a", FRAMEWORK)
    criterion = framework["criteria"][0]["id"]
    url = f"/v1/criteria/{criterion}/self-study"
    assert (await ok(await admin.get(url)))["status"] == "empty"

    code = await upload(admin, headers)
    draft = await ok(
        await admin.put(url, json={"content": f"Mission approved, see {code} and EV-999."}, headers=headers)
    )
    assert draft["status"] == "draft" and draft["citations"] == [code, "EV-999"]
    assert draft["missingCitations"] == ["EV-999"]
    refused = await admin.post(f"{url}/approve", headers=headers)
    assert refused.status_code == 409 and refused.json() == {"error": "citation_missing", "fields": ["citation:EV-999"]}

    await ok(await admin.put(url, json={"content": f"Mission approved by the board, see {code}."}, headers=headers))
    coordinator, coordinator_headers = await signed_in(world, "a-coordinator")
    assert (await coordinator.post(f"{url}/approve", headers=coordinator_headers)).status_code == 403
    approved = await ok(await admin.post(f"{url}/approve", headers=headers))
    assert approved["status"] == "approved" and approved["approvedBy"] == "a-admin"

    # Changing approved text returns it to draft: an approved section is always the text that was approved.
    edited = await ok(
        await coordinator.put(url, json={"content": f"Revised, see {code}."}, headers=coordinator_headers)
    )
    assert edited["status"] == "draft" and edited["approvedBy"] is None
    listing = await ok(await admin.get(f"/v1/frameworks/{framework['id']}/self-study"))
    assert listing == [
        {"criterionId": criterion, "status": "draft", "citations": 1, "updatedAt": listing[0]["updatedAt"]}
    ]

    other, _ = await signed_in(world, "b-admin")
    assert (await other.get(url)).status_code == 404
    actions = [row[0] for row in await owner_rows(AUDITED, target="S-1", university=world.universities["a"])]
    assert actions == ["sectionSaved", "sectionSaved", "sectionApproved", "sectionSaved"]


# --- Surveys ---


async def test_survey_link_takes_anonymous_answers_in_three_languages(world: World) -> None:
    admin, headers = await signed_in(world, "a-admin")
    survey = await ok(await admin.post("/v1/surveys", json=SURVEY, headers=headers), 201)
    token, survey_id = survey["token"], survey["id"]
    async with world.client() as public:
        assert (await public.get(f"/v1/public/surveys/{token}")).status_code == 404  # a draft is not public
        await ok(await admin.post(f"/v1/surveys/{survey_id}/status", json={"status": "open"}, headers=headers))
        shown = await ok(await public.get(f"/v1/public/surveys/{token}"))
        assert shown["status"] == "open" and "id" not in shown and "responses" not in shown
        answers = [
            ("en", {"q1": 5, "q2": "yes", "q3": "More examples"}),
            ("ar", {"q1": 4, "q2": "yes"}),
            ("ur", {"q1": 2, "q2": "no", "q3": "  "}),
        ]
        for language, body in answers:
            sent = await public.post(
                f"/v1/public/surveys/{token}/responses", json={"language": language, "answers": body}
            )
            assert sent.status_code == 201, sent.text
        bad = await public.post(
            f"/v1/public/surveys/{token}/responses", json={"answers": {"q1": 9, "q2": "maybe", "qx": 1}}
        )
        assert bad.status_code == 422 and bad.json() == {"error": "invalid_answers", "fields": ["q1", "q2", "qx"]}

        # Questions are fixed once answers can arrive.
        assert (await admin.put(f"/v1/surveys/{survey_id}", json=SURVEY, headers=headers)).json() == {
            "error": "survey_not_draft"
        }
        await ok(await admin.post(f"/v1/surveys/{survey_id}/status", json={"status": "closed"}, headers=headers))
        late = await public.post(f"/v1/public/surveys/{token}/responses", json={"answers": {"q1": 3, "q2": "yes"}})
        assert (
            late.status_code == 404 and (await public.get(f"/v1/public/surveys/{token}")).json()["status"] == "closed"
        )

    results = await ok(await admin.get(f"/v1/surveys/{survey_id}/results"))
    assert results["responses"] == 3 and results["byLanguage"] == {"en": 1, "ar": 1, "ur": 1}
    q1, q2, q3 = results["questions"]
    assert q1["mean"] == 3.7 and q1["counts"] == {"1": 0, "2": 1, "3": 0, "4": 1, "5": 1}
    assert q2["counts"] == {"yes": 2, "no": 1} and q3["texts"] == ["More examples"] and q3["answered"] == 1
    # Nothing about who answered is stored.
    columns = {
        row[0]
        for row in await owner_rows(
            "SELECT column_name FROM information_schema.columns WHERE table_name = 'survey_responses'"
        )
    }
    assert columns == {"id", "university_id", "survey_id", "language", "answers", "submitted_at"}

    other, _ = await signed_in(world, "b-admin")
    assert (await other.get(f"/v1/surveys/{survey_id}/results")).status_code == 404
    assert (await other.get("/v1/surveys")).json() == []


def test_answer_rules_and_analysis_without_a_database() -> None:
    questions = [
        {**question, "options": question.get("options", []), "required": question.get("required", False)}
        for question in SURVEY["questions"]
    ]
    assert validate_answers(questions, {"q1": 3, "q2": "no", "q3": " ok "}) == {"q1": 3, "q2": "no", "q3": "ok"}
    for bad in (
        {"q1": True, "q2": "no"},
        {"q1": "3", "q2": "no"},
        {"q2": "no"},
        {"q1": 3, "q2": "no", "q3": "x" * 2001},
    ):
        try:
            validate_answers(questions, bad)  # type: ignore[arg-type]
        except Exception as error:
            assert getattr(error, "code", "") == "invalid_answers"
        else:
            raise AssertionError(f"accepted {bad}")
    results = analyse(questions, [("en", {"q1": 4}), ("en", {"q1": 5}), ("en", {"q1": 4})])
    assert results[0].mean == 4.3  # 13 / 3 = 4.333, one decimal half up


# --- KPIs ---


async def test_kpis_are_defined_by_administrators_and_measured_by_editors(world: World) -> None:
    admin, headers = await signed_in(world, "a-admin")
    faculty, faculty_headers = await signed_in(world, "a-faculty")
    assert (await faculty.post("/v1/kpis", json=KPI, headers=faculty_headers)).status_code == 403
    kpi = await ok(await admin.post("/v1/kpis", json={**KPI, "ownerRole": "faculty"}, headers=headers), 201)
    assert kpi["code"] == "KPI-SAT" and kpi["latest"] is None and kpi["onTarget"] is None
    assert (await admin.post("/v1/kpis", json=KPI, headers=headers)).json() == {"error": "kpi_exists"}
    lower = await ok(
        await admin.post(
            "/v1/kpis",
            json={**KPI, "code": "ssr", "direction": "lower", "target": 20, "ownerRole": "dean"},
            headers=headers,
        ),
        201,
    )

    measured = await ok(
        await faculty.post(
            f"/v1/kpis/{kpi['id']}/values", json={"period": "Fall", "value": 3.6}, headers=faculty_headers
        )
    )
    assert measured["latest"] == 3.6 and measured["onTarget"] is False
    again = await ok(
        await faculty.post(f"/v1/kpis/{kpi['id']}/values", json={"period": "Fall", "value": 4}, headers=faculty_headers)
    )
    assert [point["value"] for point in again["values"]] == [4.0] and again["onTarget"] is True  # same period replaced
    below = await ok(
        await admin.post(f"/v1/kpis/{lower['id']}/values", json={"period": "2025", "value": 19.5}, headers=headers)
    )
    assert below["onTarget"] is True  # lower is better

    mine = await ok(await faculty.get("/v1/kpis?mine=true"))
    assert [item["code"] for item in mine] == ["KPI-SAT"]
    assert len(await ok(await admin.get("/v1/kpis?mine=true"))) == 2  # the QA Director sees every KPI
    other, _ = await signed_in(world, "b-qa")
    assert await ok(await other.get("/v1/kpis")) == []
    assert (
        await other.post(f"/v1/kpis/{kpi['id']}/values", json={"period": "x", "value": 1}, headers={})
    ).status_code == 403


# --- Closing the loop (AUD-1, phase 8 exit test) ---


async def test_closing_the_loop_from_a_missed_kpi_to_a_verified_finding(world: World) -> None:
    admin, headers = await signed_in(world, "a-admin")
    faculty, faculty_headers = await signed_in(world, "a-faculty")
    kpi = await ok(await admin.post("/v1/kpis", json=KPI, headers=headers), 201)
    await ok(
        await admin.post(f"/v1/kpis/{kpi['id']}/values", json={"period": "2025 Fall", "value": 3.6}, headers=headers)
    )

    # 1. The KPI missed its target: raise a finding from it.
    finding = await ok(
        await faculty.post(
            "/v1/findings",
            json={"source": "kpi", "sourceId": kpi["id"], "severity": "major", "statement": "Satisfaction below 4."},
            headers=faculty_headers,
        ),
        201,
    )
    url = f"/v1/findings/{finding['id']}"
    assert finding["code"] == "F-001" and finding["status"] == "open"
    assert finding["source"]["label"] == "KPI-SAT Course satisfaction" and finding["source"]["onTarget"] is False
    assert (await admin.post(f"{url}/close", json={"note": "x"}, headers=headers)).json() == {"error": "actions_open"}

    # 2. Root cause and a corrective action.
    await ok(
        await faculty.patch(url, json={"rootCause": "Too few worked examples in tutorials."}, headers=faculty_headers)
    )
    planned = await ok(
        await faculty.post(
            f"{url}/actions",
            json={"title": "Weekly tutorial with worked examples", "ownerName": "Course lead", "dueOn": "2026-02-01"},
            headers=faculty_headers,
        ),
        201,
    )
    assert planned["status"] == "actionPlanned"
    action = planned["actions"][0]["id"]

    # 3. Done only with evidence.
    no_evidence = await faculty.patch(f"/v1/actions/{action}", json={"status": "done"}, headers=faculty_headers)
    assert no_evidence.status_code == 409 and no_evidence.json() == {"error": "evidence_required"}
    assert (
        await faculty.patch(f"/v1/actions/{action}", json={"evidenceCode": "EV-404"}, headers=faculty_headers)
    ).status_code == 404
    code = await upload(faculty, faculty_headers)
    done = await ok(
        await faculty.patch(
            f"/v1/actions/{action}",
            json={"status": "done", "evidenceCode": code, "completionNote": "Ran all term."},
            headers=faculty_headers,
        )
    )
    assert done["status"] == "verifying" and done["actions"][0]["evidenceCode"] == code

    # 4. Effectiveness: closing needs a later measurement that meets the target.
    assert (await admin.post(f"{url}/close", json={"note": "x"}, headers=headers)).json() == {
        "error": "effectiveness_not_shown"
    }
    world.clock.advance(minutes=5)
    await ok(
        await admin.post(f"/v1/kpis/{kpi['id']}/values", json={"period": "2026 Spring", "value": 4.2}, headers=headers)
    )

    # 5. Only an approver verifies and closes.
    assert (await faculty.post(f"{url}/close", json={"note": "x"}, headers=faculty_headers)).status_code == 403
    closed = await ok(await admin.post(f"{url}/close", json={"note": "Satisfaction now 4.2."}, headers=headers))
    assert closed["status"] == "closed" and closed["closedBy"] == "a-admin" and closed["source"]["onTarget"] is True
    assert [event["kind"] for event in closed["events"]] == [
        "raised",
        "rootCause",
        "actionAdded",
        "actionUpdated",
        "kpiMeasured",
        "closed",
    ]
    assert closed["events"][4]["detail"] == {"period": "2026 Spring", "value": 4.2, "target": 4.0, "onTarget": True}

    # A closed finding is read-only until an approver reopens it.
    assert (await faculty.patch(url, json={"rootCause": "y"}, headers=faculty_headers)).json() == {
        "error": "finding_closed"
    }
    reopened = await ok(await admin.post(f"{url}/reopen", json={"note": "Dropped again."}, headers=headers))
    assert reopened["status"] == "verifying" and reopened["events"][-1]["kind"] == "reopened"

    summary = (await ok(await admin.get("/v1/findings")))[0]
    assert (
        summary["actionsDone"] == summary["actionsTotal"] == 1
        and summary["sourceLabel"] == "KPI-SAT Course satisfaction"
    )
    assert (await ok(await admin.get("/v1/actions")))[0]["findingCode"] == "F-001"
    audited = [row[0] for row in await owner_rows(AUDITED, target="F-001", university=world.universities["a"])]
    assert audited == [
        "findingRaised",
        "findingUpdated",
        "actionAdded",
        "actionCompleted",
        "findingClosed",
        "findingReopened",
    ]

    other, other_headers = await signed_in(world, "b-qa")
    assert (await other.get(url)).status_code == 404
    assert await ok(await other.get("/v1/findings")) == []
    stolen = await other.post(
        "/v1/findings",
        json={"source": "kpi", "sourceId": kpi["id"], "severity": "minor", "statement": "x"},
        headers=other_headers,
    )
    assert stolen.status_code == 404 and stolen.json() == {"error": "source_not_found"}


async def test_audits_and_survey_findings(world: World) -> None:
    admin, headers = await signed_in(world, "a-admin")
    audits = await ok(
        await admin.post(
            "/v1/audits",
            json={"title": "Course files audit", "plannedOn": "2026-12-20", "leadName": "QA Office"},
            headers=headers,
        ),
        201,
    )
    audit_id = audits[0]["id"]
    finding = await ok(
        await admin.post(
            "/v1/findings",
            json={
                "source": "audit",
                "sourceId": audit_id,
                "severity": "minor",
                "statement": "Two answer keys missing.",
            },
            headers=headers,
        ),
        201,
    )
    assert finding["source"] == {
        "type": "audit",
        "id": audit_id,
        "label": "Course files audit",
        "target": None,
        "latest": None,
        "onTarget": None,
        "measuredSinceRaised": None,
    }
    progressed = await ok(await admin.patch(f"/v1/audits/{audit_id}", json={"status": "inProgress"}, headers=headers))
    assert progressed[0]["status"] == "inProgress" and progressed[0]["openFindings"] == 1
    assert (await admin.patch(f"/v1/audits/{audit_id}", json={"status": "planned"}, headers=headers)).json() == {
        "error": "invalid_transition"
    }

    survey = await ok(await admin.post("/v1/surveys", json=SURVEY, headers=headers), 201)
    from_survey = await ok(
        await admin.post(
            "/v1/findings",
            json={
                "source": "survey",
                "sourceId": survey["id"],
                "severity": "observation",
                "statement": "Students ask for examples.",
            },
            headers=headers,
        ),
        201,
    )
    assert from_survey["code"] == "F-002" and from_survey["source"]["label"] == "Course survey"
    # A survey finding closes on its actions alone (no KPI to re-measure).
    await ok(
        await admin.post(
            f"/v1/findings/{from_survey['id']}/actions",
            json={"title": "Add examples", "ownerName": "Lead", "dueOn": "2026-01-10"},
            headers=headers,
        ),
        201,
    )
    action = (await ok(await admin.get(f"/v1/findings/{from_survey['id']}")))["actions"][0]["id"]
    code = await upload(admin, headers)
    await ok(await admin.patch(f"/v1/actions/{action}", json={"status": "done", "evidenceCode": code}, headers=headers))
    closed = await ok(
        await admin.post(f"/v1/findings/{from_survey['id']}/close", json={"note": "Examples added."}, headers=headers)
    )
    assert closed["status"] == "closed"


async def test_deleting_my_data_removes_my_name_from_the_loop(world: World) -> None:
    faculty, faculty_headers = await signed_in(world, "a-faculty")
    admin, headers = await signed_in(world, "a-admin")
    kpi = await ok(await admin.post("/v1/kpis", json=KPI, headers=headers), 201)
    await ok(
        await faculty.post(f"/v1/kpis/{kpi['id']}/values", json={"period": "Fall", "value": 3}, headers=faculty_headers)
    )
    finding = await ok(
        await faculty.post(
            "/v1/findings",
            json={"source": "kpi", "sourceId": kpi["id"], "severity": "minor", "statement": "Low."},
            headers=faculty_headers,
        ),
        201,
    )
    assert (await faculty.post("/v1/me/deletion", headers=faculty_headers)).status_code == 200
    detail = await ok(await admin.get(f"/v1/findings/{finding['id']}"))
    assert detail["raisedBy"] == "Deleted user" and detail["events"][0]["actor"] == "Deleted user"
    assert (await ok(await admin.get("/v1/kpis")))[0]["values"][0]["recordedBy"] == "Deleted user"


# --- QA pass (phase 11): known bugs, each shown by a strict xfail until the product is fixed ---


@pytest.mark.xfail(
    strict=True,
    reason="QA bug: evidence codes are the highest existing number plus one (services/evidence.py _next_code), so "
    "deleting the newest record frees its code; the next upload takes it and old citations silently point at it",
)
async def test_a_deleted_evidence_code_is_never_given_to_another_record(world: World) -> None:
    admin, headers = await signed_in(world, "a-admin")
    framework = await world.framework(admin, "a", FRAMEWORK)
    url = f"/v1/criteria/{framework['criteria'][0]['id']}/self-study"
    await upload(admin, headers)
    cited = await upload(admin, headers)
    await ok(await admin.put(url, json={"content": f"The schedule is in {cited}."}, headers=headers))
    await ok(await admin.post(f"{url}/approve", headers=headers))
    assert (await admin.delete(f"/v1/evidence/{cited}", headers=headers)).status_code == 204
    assert (await ok(await admin.get(url)))["missingCitations"] == [cited]

    replacement = await upload(admin, headers)
    assert replacement != cited
    # The approved section must keep reporting the deleted record, not quietly cite the new one.
    assert (await ok(await admin.get(url)))["missingCitations"] == [cited]
    await admin.aclose()
