"""Governance and vendors (phase 10, GOV-1), under /v1/governance. Gated by GOVERNANCE_FEATURE (app/core/plans.py,
the quality plans today). Reading is open to every role; External Reviewers do not see draft minutes."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.core.permissions import Right
from app.core.principal import Principal
from app.db.session import tenant_session
from app.routers.deps import Administrator, CurrentPrincipal, Now, csrf_protect, require, require_governance
from app.schemas.governance import (
    ActionIn,
    ActionOut,
    ActionPatch,
    CommitteeIn,
    CommitteeOut,
    DecisionIn,
    DecisionOut,
    MeetingIn,
    MeetingOut,
    MemberIn,
    NewMeetingIn,
    Person,
    PolicyFields,
    PolicyIn,
    PolicyOut,
    TransparencyIn,
    TransparencyOut,
    VendorIn,
    VendorOut,
    VersionIn,
)
from app.services import governance

router = APIRouter(
    prefix="/v1/governance",
    tags=["governance"],
    dependencies=[Depends(csrf_protect), Depends(require_governance)],
)
Editor = Annotated[Principal, Depends(require(Right.EDIT))]
Approver = Annotated[Principal, Depends(require(Right.APPROVE))]


@router.get("/people", response_model=list[Person], response_model_by_alias=True)
async def people(editor: Editor) -> list[Person]:
    async with tenant_session(editor.university_id) as session:
        return await governance.people(session)


# Committees


@router.get("/committees", response_model=list[CommitteeOut], response_model_by_alias=True)
async def list_committees(principal: CurrentPrincipal) -> list[CommitteeOut]:
    async with tenant_session(principal.university_id) as session:
        return await governance.list_committees(session)


@router.post("/committees", status_code=201, response_model=CommitteeOut, response_model_by_alias=True)
async def create_committee(body: CommitteeIn, editor: Editor) -> CommitteeOut:
    async with tenant_session(editor.university_id) as session:
        committee_id = await governance.create_committee(session, editor, body)
        return await governance.committee_out(session, committee_id)


@router.put("/committees/{committee_id}", response_model=CommitteeOut, response_model_by_alias=True)
async def update_committee(committee_id: uuid.UUID, body: CommitteeIn, editor: Editor) -> CommitteeOut:
    async with tenant_session(editor.university_id) as session:
        await governance.update_committee(session, editor, committee_id, body)
        await session.flush()
        return await governance.committee_out(session, committee_id)


@router.delete("/committees/{committee_id}", status_code=204)
async def delete_committee(committee_id: uuid.UUID, approver: Approver) -> Response:
    async with tenant_session(approver.university_id) as session:
        await governance.delete_committee(session, approver, committee_id)
    return Response(status_code=204)


@router.post("/committees/{committee_id}/publish", response_model=CommitteeOut, response_model_by_alias=True)
async def publish_committee(committee_id: uuid.UUID, approver: Approver, current: Now) -> CommitteeOut:
    async with tenant_session(approver.university_id) as session:
        await governance.publish_committee(session, approver, committee_id, True, current)
        await session.flush()
        return await governance.committee_out(session, committee_id)


@router.post("/committees/{committee_id}/unpublish", response_model=CommitteeOut, response_model_by_alias=True)
async def unpublish_committee(committee_id: uuid.UUID, approver: Approver, current: Now) -> CommitteeOut:
    async with tenant_session(approver.university_id) as session:
        await governance.publish_committee(session, approver, committee_id, False, current)
        await session.flush()
        return await governance.committee_out(session, committee_id)


@router.post(
    "/committees/{committee_id}/members", status_code=201, response_model=CommitteeOut, response_model_by_alias=True
)
async def add_member(committee_id: uuid.UUID, body: MemberIn, editor: Editor) -> CommitteeOut:
    async with tenant_session(editor.university_id) as session:
        await governance.add_member(session, editor, committee_id, body)
        await session.flush()
        return await governance.committee_out(session, committee_id)


@router.delete(
    "/committees/{committee_id}/members/{member_id}", response_model=CommitteeOut, response_model_by_alias=True
)
async def remove_member(committee_id: uuid.UUID, member_id: uuid.UUID, editor: Editor) -> CommitteeOut:
    async with tenant_session(editor.university_id) as session:
        await governance.remove_member(session, editor, committee_id, member_id)
        await session.flush()
        return await governance.committee_out(session, committee_id)


# Meetings, minutes and actions


@router.get("/meetings", response_model=list[MeetingOut], response_model_by_alias=True)
async def list_meetings(
    principal: CurrentPrincipal,
    current: Now,
    committee_id: Annotated[uuid.UUID | None, Query(alias="committeeId")] = None,
) -> list[MeetingOut]:
    async with tenant_session(principal.university_id) as session:
        return await governance.list_meetings(session, principal, committee_id, current.date())


@router.post("/meetings", status_code=201, response_model=MeetingOut, response_model_by_alias=True)
async def create_meeting(body: NewMeetingIn, editor: Editor, current: Now) -> MeetingOut:
    async with tenant_session(editor.university_id) as session:
        meeting_id = await governance.create_meeting(session, editor, body, current)
        return await governance.meeting_out(session, editor, meeting_id, current.date())


@router.put("/meetings/{meeting_id}", response_model=MeetingOut, response_model_by_alias=True)
async def update_meeting(meeting_id: uuid.UUID, body: MeetingIn, editor: Editor, current: Now) -> MeetingOut:
    async with tenant_session(editor.university_id) as session:
        await governance.update_meeting(session, editor, meeting_id, body, current)
        await session.flush()
        return await governance.meeting_out(session, editor, meeting_id, current.date())


@router.delete("/meetings/{meeting_id}", status_code=204)
async def delete_meeting(meeting_id: uuid.UUID, editor: Editor) -> Response:
    async with tenant_session(editor.university_id) as session:
        await governance.delete_meeting(session, editor, meeting_id)
    return Response(status_code=204)


@router.post("/meetings/{meeting_id}/approve", response_model=MeetingOut, response_model_by_alias=True)
async def approve_minutes(meeting_id: uuid.UUID, approver: Approver, current: Now) -> MeetingOut:
    async with tenant_session(approver.university_id) as session:
        await governance.approve_minutes(session, approver, meeting_id, current)
        await session.flush()
        return await governance.meeting_out(session, approver, meeting_id, current.date())


@router.post("/meetings/{meeting_id}/actions", status_code=201, response_model=MeetingOut, response_model_by_alias=True)
async def add_action(meeting_id: uuid.UUID, body: ActionIn, editor: Editor, current: Now) -> MeetingOut:
    async with tenant_session(editor.university_id) as session:
        await governance.add_action(session, editor, meeting_id, body)
        return await governance.meeting_out(session, editor, meeting_id, current.date())


@router.get("/actions", response_model=list[ActionOut], response_model_by_alias=True)
async def list_actions(principal: CurrentPrincipal, current: Now, overdue: bool = False) -> list[ActionOut]:
    async with tenant_session(principal.university_id) as session:
        return await governance.list_actions(session, principal, current.date(), overdue)


@router.patch("/actions/{action_id}", response_model=MeetingOut, response_model_by_alias=True)
async def update_action(
    action_id: uuid.UUID, body: ActionPatch, principal: CurrentPrincipal, current: Now
) -> MeetingOut:
    # The Edit right, or the action's linked owner for its status (services/governance.py).
    async with tenant_session(principal.university_id) as session:
        await governance.update_action(session, principal, action_id, body, current)
        await session.flush()
        meeting_id = await governance.action_meeting(session, action_id)
        return await governance.meeting_out(session, principal, meeting_id, current.date())


# Policies


@router.get("/policies", response_model=list[PolicyOut], response_model_by_alias=True)
async def list_policies(principal: CurrentPrincipal, current: Now) -> list[PolicyOut]:
    async with tenant_session(principal.university_id) as session:
        return await governance.list_policies(session, current.date())


@router.post("/policies", status_code=201, response_model=PolicyOut, response_model_by_alias=True)
async def create_policy(body: PolicyIn, editor: Editor, current: Now) -> PolicyOut:
    async with tenant_session(editor.university_id) as session:
        policy_id = await governance.create_policy(session, editor, body)
        await session.flush()
        return await governance.policy_out(session, policy_id, current.date())


@router.put("/policies/{policy_id}", response_model=PolicyOut, response_model_by_alias=True)
async def update_policy(policy_id: uuid.UUID, body: PolicyFields, editor: Editor, current: Now) -> PolicyOut:
    async with tenant_session(editor.university_id) as session:
        await governance.update_policy(session, editor, policy_id, body)
        await session.flush()
        return await governance.policy_out(session, policy_id, current.date())


@router.delete("/policies/{policy_id}", status_code=204)
async def delete_policy(policy_id: uuid.UUID, editor: Editor) -> Response:
    async with tenant_session(editor.university_id) as session:
        await governance.delete_policy(session, editor, policy_id)
    return Response(status_code=204)


@router.post("/policies/{policy_id}/versions", status_code=201, response_model=PolicyOut, response_model_by_alias=True)
async def add_version(policy_id: uuid.UUID, body: VersionIn, editor: Editor, current: Now) -> PolicyOut:
    async with tenant_session(editor.university_id) as session:
        await governance.add_version(session, editor, policy_id, body)
        await session.flush()
        return await governance.policy_out(session, policy_id, current.date())


@router.put("/policy-versions/{version_id}", response_model=PolicyOut, response_model_by_alias=True)
async def update_version(version_id: uuid.UUID, body: VersionIn, editor: Editor, current: Now) -> PolicyOut:
    async with tenant_session(editor.university_id) as session:
        policy_id = await governance.update_version(session, editor, version_id, body)
        await session.flush()
        return await governance.policy_out(session, policy_id, current.date())


@router.post("/policy-versions/{version_id}/approve", response_model=PolicyOut, response_model_by_alias=True)
async def approve_version(version_id: uuid.UUID, approver: Approver, current: Now) -> PolicyOut:
    async with tenant_session(approver.university_id) as session:
        policy_id = await governance.approve_version(session, approver, version_id, current)
        await session.flush()
        return await governance.policy_out(session, policy_id, current.date())


@router.post("/policies/{policy_id}/publish", response_model=PolicyOut, response_model_by_alias=True)
async def publish_policy(policy_id: uuid.UUID, approver: Approver, current: Now) -> PolicyOut:
    async with tenant_session(approver.university_id) as session:
        await governance.publish_policy(session, approver, policy_id, True, current)
        await session.flush()
        return await governance.policy_out(session, policy_id, current.date())


@router.post("/policies/{policy_id}/unpublish", response_model=PolicyOut, response_model_by_alias=True)
async def unpublish_policy(policy_id: uuid.UUID, approver: Approver, current: Now) -> PolicyOut:
    async with tenant_session(approver.university_id) as session:
        await governance.publish_policy(session, approver, policy_id, False, current)
        await session.flush()
        return await governance.policy_out(session, policy_id, current.date())


# Decisions


@router.get("/decisions", response_model=list[DecisionOut], response_model_by_alias=True)
async def list_decisions(principal: CurrentPrincipal) -> list[DecisionOut]:
    async with tenant_session(principal.university_id) as session:
        return await governance.list_decisions(session)


@router.post("/decisions", status_code=201, response_model=DecisionOut, response_model_by_alias=True)
async def record_decision(body: DecisionIn, editor: Editor, current: Now) -> DecisionOut:
    async with tenant_session(editor.university_id) as session:
        decision_id = await governance.record_decision(session, editor, body, current)
        return await governance.decision_out(session, decision_id)


@router.put("/decisions/{decision_id}", response_model=DecisionOut, response_model_by_alias=True)
async def update_decision(decision_id: uuid.UUID, body: DecisionIn, editor: Editor, current: Now) -> DecisionOut:
    async with tenant_session(editor.university_id) as session:
        await governance.update_decision(session, editor, decision_id, body, current)
        await session.flush()
        return await governance.decision_out(session, decision_id)


# Vendors


@router.get("/vendors", response_model=list[VendorOut], response_model_by_alias=True)
async def list_vendors(principal: CurrentPrincipal, current: Now) -> list[VendorOut]:
    async with tenant_session(principal.university_id) as session:
        return await governance.list_vendors(session, current.date())


@router.post("/vendors", status_code=201, response_model=VendorOut, response_model_by_alias=True)
async def add_vendor(body: VendorIn, editor: Editor, current: Now) -> VendorOut:
    async with tenant_session(editor.university_id) as session:
        vendor_id = await governance.add_vendor(session, editor, body, current)
        return await governance.vendor_out(session, vendor_id, current.date())


@router.put("/vendors/{vendor_id}", response_model=VendorOut, response_model_by_alias=True)
async def update_vendor(vendor_id: uuid.UUID, body: VendorIn, editor: Editor, current: Now) -> VendorOut:
    async with tenant_session(editor.university_id) as session:
        await governance.update_vendor(session, editor, vendor_id, body, current)
        await session.flush()
        return await governance.vendor_out(session, vendor_id, current.date())


@router.delete("/vendors/{vendor_id}", status_code=204)
async def remove_vendor(vendor_id: uuid.UUID, approver: Approver) -> Response:
    async with tenant_session(approver.university_id) as session:
        await governance.remove_vendor(session, approver, vendor_id)
    return Response(status_code=204)


# The public transparency page's settings


@router.get("/transparency", response_model=TransparencyOut, response_model_by_alias=True)
async def get_transparency(principal: CurrentPrincipal) -> TransparencyOut:
    async with tenant_session(principal.university_id) as session:
        return await governance.transparency(session, principal.university_id)


@router.put("/transparency", response_model=TransparencyOut, response_model_by_alias=True)
async def set_transparency(body: TransparencyIn, admin: Administrator, current: Now) -> TransparencyOut:
    async with tenant_session(admin.university_id) as session:
        await governance.set_transparency(session, admin, body, current)
        await session.flush()
        return await governance.transparency(session, admin.university_id)
