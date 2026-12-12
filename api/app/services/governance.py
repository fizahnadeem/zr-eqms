"""Governance and vendors (phase 10, GOV-1): committees, meetings with minutes and actions, the policy register,
the decision log, the vendor register and the public transparency page.

Rules (docs/features/governance.md, docs/features/vendors.md):
- The Edit right creates and edits; the Approve right approves minutes and policy versions, publishes and
  unpublishes, and deletes committees and vendors; the Administer right switches the public page on and off.
- Approved minutes are final: corrections go in the next meeting's minutes. Actions are added and edited while the
  minutes are a draft; an action's linked owner, or the Edit right, marks it done at any time.
- External Reviewers read everything except meetings whose minutes are still drafts.
- A policy's text lives in the evidence library: a version carries a summary and an optional evidence code, which
  must exist. One draft and one approved version at a time; approving a draft supersedes the one in force.
- Nothing is public until a person approved it: the administrator switches the page on, an approver approves the
  policy version, and an approver publishes each policy and committee. The public page names no person.
- Review and expiry states come from app/core/windows.py and are computed on every read.
- The audit log gets codes, ids, counts and field names only, never minutes, summaries or rationale.
"""

import calendar
import uuid
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.permissions import Right, Role, has_right
from app.core.plans import has_governance
from app.core.principal import Principal
from app.core.windows import CONTRACT_WARNING_DAYS, DUE_DILIGENCE_VALID_MONTHS, POLICY_REVIEW_WINDOW_DAYS
from app.db.session import system_session, tenant_session
from app.models import (
    Committee,
    CommitteeMember,
    Decision,
    Document,
    Meeting,
    MeetingAction,
    Policy,
    PolicyVersion,
    TransparencySettings,
    University,
    User,
    Vendor,
)
from app.schemas.governance import (
    ActionIn,
    ActionOut,
    ActionPatch,
    CommitteeIn,
    CommitteeOut,
    ContractState,
    DecisionIn,
    DecisionOut,
    DueDiligenceState,
    MeetingIn,
    MeetingOut,
    MemberIn,
    MemberOut,
    NewMeetingIn,
    Person,
    PolicyFields,
    PolicyIn,
    PolicyOut,
    PublicCommittee,
    PublicPolicy,
    PublicTransparencyOut,
    ReviewState,
    TransparencyIn,
    TransparencyOut,
    VendorIn,
    VendorOut,
    VersionIn,
    VersionOut,
)
from app.services import audit
from app.services.sequence import lock_sequence


def _uuid(value: str | None, error: str, status: int = 404) -> uuid.UUID:
    try:
        return uuid.UUID(str(value))
    except ValueError:
        raise ApiError(status, error) from None


async def _audit(
    session: AsyncSession,
    actor: Principal,
    action: audit.AuditAction,
    kind: str,
    target: object,
    details: dict[str, object] | None = None,
) -> None:
    await audit.record(
        session,
        action,
        university_id=actor.university_id,
        actor_id=actor.user_id,
        actor_label=actor.name,
        target_type=kind,
        target_id=str(target),
        details=details,
    )


def _changed(model: object, values: dict[str, Any]) -> list[str]:
    """Sets the values that differ and returns their names (for the audit log; never the values)."""
    changed = []
    for field, value in values.items():
        if getattr(model, field) != value:
            setattr(model, field, value)
            changed.append(field)
    return changed


async def _account(session: AsyncSession, actor: Principal, user_id: str) -> User:
    """A person with an account in the caller's university, to link as member or owner."""
    found = await session.get(User, _uuid(user_id, "user_not_found", 422))
    if found is None or found.university_id != actor.university_id or found.status == "suspended":
        raise ApiError(422, "user_not_found")
    return found


async def _owner(
    session: AsyncSession, actor: Principal, owner_id: str | None, name: str
) -> tuple[uuid.UUID | None, str]:
    if owner_id:
        account = await _account(session, actor, owner_id)
        return account.id, account.name
    return None, name


async def people(session: AsyncSession) -> list[Person]:
    rows = await session.execute(
        select(User.id, User.name)
        .where(User.status != "suspended", User.role != Role.EXTERNAL_REVIEWER.value)
        .order_by(func.lower(User.name))
    )
    return [Person(id=str(user_id), name=name) for user_id, name in rows.all()]


async def _evidence_exists(session: AsyncSession, code: str | None) -> None:
    # Same rule as corrective actions (services/findings.py): the record must exist in this university.
    if code is not None and (await session.execute(select(Document.id).where(Document.code == code))).first() is None:
        raise ApiError(404, "evidence_not_found")


async def _next_code(session: AsyncSession, column: Any, prefix: str) -> str:
    await lock_sequence(session, prefix)
    codes = await session.scalars(select(column))
    numbers = [int(code.split("-", 1)[1]) for code in codes if code.split("-", 1)[1].isdigit()]
    return f"{prefix}-{max(numbers, default=0) + 1:03d}"


def add_months(start: date, months: int) -> date:
    month = start.month - 1 + months
    year, month = start.year + month // 12, month % 12 + 1
    return date(year, month, min(start.day, calendar.monthrange(year, month)[1]))


# Committees and members


async def _committee(session: AsyncSession, committee_id: uuid.UUID | str) -> Committee:
    found = await session.get(Committee, _uuid(str(committee_id), "committee_not_found"))
    if found is None:
        raise ApiError(404, "committee_not_found")
    return found


async def _name_taken(session: AsyncSession, model: Any, name: str, own: uuid.UUID | None) -> bool:
    query = select(func.count()).select_from(model).where(func.lower(model.name) == name.lower())
    if own is not None:
        query = query.where(model.id != own)
    return bool(await session.scalar(query))


async def list_committees(session: AsyncSession) -> list[CommitteeOut]:
    committees = list(await session.scalars(select(Committee).order_by(func.lower(Committee.name))))
    members: dict[uuid.UUID, list[CommitteeMember]] = defaultdict(list)
    for member in await session.scalars(select(CommitteeMember).order_by(CommitteeMember.position)):
        members[member.committee_id].append(member)
    meetings: dict[uuid.UUID, tuple[int, date | None]] = {}
    rows = await session.execute(
        select(Meeting.committee_id, func.count(), func.max(Meeting.held_on)).group_by(Meeting.committee_id)
    )
    for committee_id, count, last in rows.all():
        meetings[committee_id] = (count, last)
    return [_committee_out(c, members[c.id], *meetings.get(c.id, (0, None))) for c in committees]


def _committee_out(committee: Committee, members: list[CommitteeMember], count: int, last: date | None) -> CommitteeOut:
    return CommitteeOut(
        id=str(committee.id),
        name=committee.name,
        purpose=committee.purpose,
        cadence=committee.cadence,
        status=committee.status,
        chair_title=committee.chair_title,
        published=committee.published,
        published_by=committee.published_by_label,
        published_at=committee.published_at,
        members=[
            MemberOut(id=str(m.id), name=m.name, member_role=m.member_role, has_account=m.user_id is not None)
            for m in members
        ],
        meetings=count,
        last_meeting=last,
    )


async def committee_out(session: AsyncSession, committee_id: uuid.UUID) -> CommitteeOut:
    found = next((c for c in await list_committees(session) if c.id == str(committee_id)), None)
    if found is None:
        raise ApiError(404, "committee_not_found")
    return found


async def create_committee(session: AsyncSession, editor: Principal, body: CommitteeIn) -> uuid.UUID:
    if await _name_taken(session, Committee, body.name, None):
        raise ApiError(409, "committee_exists")
    committee = Committee(university_id=editor.university_id, published=False, **body.model_dump())
    session.add(committee)
    await session.flush()
    await _audit(session, editor, "committeeCreated", "committee", committee.id, {"cadence": body.cadence})
    return committee.id


async def update_committee(
    session: AsyncSession, editor: Principal, committee_id: uuid.UUID, body: CommitteeIn
) -> None:
    committee = await _committee(session, committee_id)
    if await _name_taken(session, Committee, body.name, committee.id):
        raise ApiError(409, "committee_exists")
    fields = _changed(committee, body.model_dump())
    if fields:
        await _audit(session, editor, "committeeUpdated", "committee", committee.id, {"fields": fields})


async def delete_committee(session: AsyncSession, approver: Principal, committee_id: uuid.UUID) -> None:
    committee = await _committee(session, committee_id)
    if await session.scalar(select(func.count()).select_from(Meeting).where(Meeting.committee_id == committee.id)):
        raise ApiError(409, "committee_has_meetings")
    if await session.scalar(select(func.count()).select_from(Decision).where(Decision.committee_id == committee.id)):
        raise ApiError(409, "committee_has_decisions")
    await session.delete(committee)
    await _audit(session, approver, "committeeDeleted", "committee", committee.id)


async def publish_committee(
    session: AsyncSession, approver: Principal, committee_id: uuid.UUID, publish: bool, now: datetime
) -> None:
    committee = await _committee(session, committee_id)
    if committee.published == publish:
        return
    committee.published = publish
    committee.published_by, committee.published_by_label, committee.published_at = (
        (approver.user_id, approver.name, now) if publish else (None, None, None)
    )
    action: audit.AuditAction = "committeePublished" if publish else "committeeUnpublished"
    await _audit(session, approver, action, "committee", committee.id)


async def add_member(session: AsyncSession, editor: Principal, committee_id: uuid.UUID, body: MemberIn) -> None:
    committee = await _committee(session, committee_id)
    user_id, name = await _owner(session, editor, body.user_id, body.name)
    if user_id is not None and await session.scalar(
        select(func.count())
        .select_from(CommitteeMember)
        .where(CommitteeMember.committee_id == committee.id, CommitteeMember.user_id == user_id)
    ):
        raise ApiError(409, "member_exists")
    position = await session.scalar(
        select(func.coalesce(func.max(CommitteeMember.position), -1) + 1).where(
            CommitteeMember.committee_id == committee.id
        )
    )
    session.add(
        CommitteeMember(
            university_id=editor.university_id,
            committee_id=committee.id,
            user_id=user_id,
            name=name,
            member_role=body.member_role,
            position=position or 0,
        )
    )
    await _audit(session, editor, "memberAdded", "committee", committee.id, {"role": body.member_role})


async def remove_member(
    session: AsyncSession, editor: Principal, committee_id: uuid.UUID, member_id: uuid.UUID
) -> None:
    member = await session.get(CommitteeMember, member_id)
    if member is None or member.committee_id != committee_id:
        raise ApiError(404, "member_not_found")
    await session.delete(member)
    await _audit(session, editor, "memberRemoved", "committee", committee_id, {"role": member.member_role})


# Meetings and actions


def _sees_drafts(principal: Principal) -> bool:
    return principal.role != Role.EXTERNAL_REVIEWER


async def _meeting(session: AsyncSession, principal: Principal, meeting_id: uuid.UUID) -> Meeting:
    meeting = await session.get(Meeting, meeting_id)
    if meeting is None or (meeting.minutes_status == "draft" and not _sees_drafts(principal)):
        raise ApiError(404, "meeting_not_found")
    return meeting


def _draft(meeting: Meeting) -> None:
    if meeting.minutes_status != "draft":
        # Final: corrections go in the next meeting's minutes (docs/features/governance.md).
        raise ApiError(409, "minutes_approved")


def _action_out(
    action: MeetingAction, meeting: Meeting, committee_name: str, principal: Principal, today: date
) -> ActionOut:
    return ActionOut(
        id=str(action.id),
        meeting_id=str(meeting.id),
        committee_id=str(meeting.committee_id),
        committee_name=committee_name,
        held_on=meeting.held_on,
        description=action.description,
        owner_name=action.owner_name,
        mine=action.owner_id is not None and action.owner_id == principal.user_id,
        due_on=action.due_on,
        status=action.status,
        overdue=action.status != "done" and action.due_on < today,
        done_by=action.done_by_label,
        done_at=action.done_at,
    )


async def list_meetings(
    session: AsyncSession, principal: Principal, committee_id: uuid.UUID | None, today: date
) -> list[MeetingOut]:
    query = (
        select(Meeting, Committee.name)
        .join(Committee, Committee.id == Meeting.committee_id)
        .order_by(Meeting.held_on.desc(), Meeting.created_at.desc())
    )
    if committee_id is not None:
        query = query.where(Meeting.committee_id == committee_id)
    if not _sees_drafts(principal):
        query = query.where(Meeting.minutes_status == "approved")
    rows = list((await session.execute(query)).all())
    actions: dict[uuid.UUID, list[MeetingAction]] = defaultdict(list)
    if rows:
        found = await session.scalars(
            select(MeetingAction)
            .where(MeetingAction.meeting_id.in_([meeting.id for meeting, _ in rows]))
            .order_by(MeetingAction.due_on, MeetingAction.created_at)
        )
        for action in found:
            actions[action.meeting_id].append(action)
    return [
        MeetingOut(
            id=str(meeting.id),
            committee_id=str(meeting.committee_id),
            committee_name=name,
            held_on=meeting.held_on,
            attendees=meeting.attendees,
            minutes=meeting.minutes,
            minutes_status=meeting.minutes_status,
            created_by=meeting.created_by_label,
            updated_at=meeting.updated_at,
            approved_by=meeting.approved_by_label,
            approved_at=meeting.approved_at,
            actions=[_action_out(a, meeting, name, principal, today) for a in actions[meeting.id]],
        )
        for meeting, name in rows
    ]


async def meeting_out(session: AsyncSession, principal: Principal, meeting_id: uuid.UUID, today: date) -> MeetingOut:
    meeting = await _meeting(session, principal, meeting_id)
    found = next(
        (m for m in await list_meetings(session, principal, meeting.committee_id, today) if m.id == str(meeting_id)),
        None,
    )
    if found is None:
        raise ApiError(404, "meeting_not_found")
    return found


async def create_meeting(session: AsyncSession, editor: Principal, body: NewMeetingIn, now: datetime) -> uuid.UUID:
    committee = await _committee(session, body.committee_id)
    meeting = Meeting(
        university_id=editor.university_id,
        committee_id=committee.id,
        held_on=body.held_on,
        attendees=body.attendees,
        minutes=body.minutes,
        minutes_status="draft",
        created_by=editor.user_id,
        created_by_label=editor.name,
        updated_at=now,
    )
    session.add(meeting)
    await session.flush()
    await _audit(session, editor, "meetingCreated", "meeting", meeting.id, {"committee": str(committee.id)})
    return meeting.id


async def update_meeting(
    session: AsyncSession, editor: Principal, meeting_id: uuid.UUID, body: MeetingIn, now: datetime
) -> None:
    meeting = await _meeting(session, editor, meeting_id)
    _draft(meeting)
    fields = _changed(meeting, body.model_dump())
    if fields:
        meeting.updated_at = now
        # The length is a count; the minutes themselves never reach the log.
        await _audit(
            session,
            editor,
            "minutesSaved",
            "meeting",
            meeting.id,
            {"fields": fields, "characters": len(meeting.minutes)},
        )


async def approve_minutes(session: AsyncSession, approver: Principal, meeting_id: uuid.UUID, now: datetime) -> None:
    meeting = await _meeting(session, approver, meeting_id)
    _draft(meeting)
    if not meeting.minutes.strip():
        raise ApiError(409, "minutes_empty")
    meeting.minutes_status = "approved"
    meeting.approved_by, meeting.approved_by_label, meeting.approved_at = approver.user_id, approver.name, now
    actions = await session.scalar(
        select(func.count()).select_from(MeetingAction).where(MeetingAction.meeting_id == meeting.id)
    )
    await _audit(session, approver, "minutesApproved", "meeting", meeting.id, {"actions": actions or 0})


async def delete_meeting(session: AsyncSession, editor: Principal, meeting_id: uuid.UUID) -> None:
    meeting = await _meeting(session, editor, meeting_id)
    _draft(meeting)
    # Decisions stay in the log without the link to the deleted meeting.
    await session.execute(update(Decision).where(Decision.meeting_id == meeting.id).values(meeting_id=None))
    await session.delete(meeting)
    await _audit(session, editor, "meetingDeleted", "meeting", meeting.id)


async def add_action(session: AsyncSession, editor: Principal, meeting_id: uuid.UUID, body: ActionIn) -> uuid.UUID:
    meeting = await _meeting(session, editor, meeting_id)
    _draft(meeting)
    owner_id, owner_name = await _owner(session, editor, body.owner_id, body.owner_name)
    action = MeetingAction(
        university_id=editor.university_id,
        meeting_id=meeting.id,
        description=body.description,
        owner_name=owner_name,
        owner_id=owner_id,
        due_on=body.due_on,
        status="todo",
    )
    session.add(action)
    await session.flush()
    await _audit(session, editor, "meetingActionAdded", "meeting", meeting.id, {"action": str(action.id)})
    return action.id


async def action_meeting(session: AsyncSession, action_id: uuid.UUID) -> uuid.UUID:
    action = await session.get(MeetingAction, action_id)
    if action is None:
        raise ApiError(404, "action_not_found")
    return action.meeting_id


async def update_action(
    session: AsyncSession, principal: Principal, action_id: uuid.UUID, body: ActionPatch, now: datetime
) -> None:
    action = await session.get(MeetingAction, action_id)
    if action is None:
        raise ApiError(404, "action_not_found")
    meeting = await _meeting(session, principal, action.meeting_id)
    editor = has_right(principal.role, Right.EDIT)
    values: dict[str, Any] = {}
    if body.description is not None:
        values["description"] = body.description
    if body.due_on is not None:
        values["due_on"] = body.due_on
    if body.owner_id is not None or body.owner_name is not None:
        owner_id, owner_name = await _owner(session, principal, body.owner_id, body.owner_name or "")
        values.update(owner_id=owner_id, owner_name=owner_name)
    if values:
        if not editor:
            raise ApiError(403, "forbidden")
        _draft(meeting)
        fields = _changed(action, values)
        if fields:
            await _audit(session, principal, "meetingActionUpdated", "meeting", meeting.id, {"fields": fields})
    if body.status is not None and body.status != action.status:
        if not (editor or (action.owner_id is not None and action.owner_id == principal.user_id)):
            raise ApiError(403, "forbidden")
        action.status = body.status
        if body.status == "done":
            action.done_by, action.done_by_label, action.done_at = principal.user_id, principal.name, now
            await _audit(session, principal, "meetingActionDone", "meeting", meeting.id, {"action": str(action.id)})
        else:
            action.done_by, action.done_by_label, action.done_at = None, None, None
            await _audit(session, principal, "meetingActionUpdated", "meeting", meeting.id, {"fields": ["status"]})


async def list_actions(session: AsyncSession, principal: Principal, today: date, overdue: bool) -> list[ActionOut]:
    query = (
        select(MeetingAction, Meeting, Committee.name)
        .join(Meeting, Meeting.id == MeetingAction.meeting_id)
        .join(Committee, Committee.id == Meeting.committee_id)
        .order_by(MeetingAction.due_on, Committee.name)
    )
    if overdue:
        query = query.where(MeetingAction.status != "done", MeetingAction.due_on < today)
    if not _sees_drafts(principal):
        query = query.where(Meeting.minutes_status == "approved")
    return [_action_out(a, m, name, principal, today) for a, m, name in (await session.execute(query)).all()]


# Policies


def review_state(current: PolicyVersion | None, today: date) -> ReviewState:
    if current is None:
        return "draft"
    if current.review_due < today:
        return "overdue"
    if current.review_due <= today + timedelta(days=POLICY_REVIEW_WINDOW_DAYS):
        return "reviewDue"
    return "current"


def _version_out(version: PolicyVersion) -> VersionOut:
    return VersionOut(
        id=str(version.id),
        version=version.version,
        summary=version.summary,
        evidence_code=version.evidence_code,
        review_due=version.review_due,
        status=version.status,
        drafted_by=version.drafted_by_label,
        created_at=version.created_at,
        approved_by=version.approved_by_label,
        approved_at=version.approved_at,
    )


def _policy_out(policy: Policy, versions: list[PolicyVersion], today: date) -> PolicyOut:
    current = next((v for v in versions if v.status == "approved"), None)
    draft = next((v for v in versions if v.status == "draft"), None)
    return PolicyOut(
        id=str(policy.id),
        code=policy.code,
        title=policy.title,
        owner_name=policy.owner_name,
        owner_id=str(policy.owner_id) if policy.owner_id else None,
        category=policy.category,
        published=policy.published,
        published_by=policy.published_by_label,
        published_at=policy.published_at,
        review_state=review_state(current, today),
        current=_version_out(current) if current else None,
        draft=_version_out(draft) if draft else None,
        versions=[_version_out(v) for v in versions],
    )


async def _versions(session: AsyncSession, policy_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[PolicyVersion]]:
    grouped: dict[uuid.UUID, list[PolicyVersion]] = defaultdict(list)
    if policy_ids:
        rows = await session.scalars(
            select(PolicyVersion)
            .where(PolicyVersion.policy_id.in_(policy_ids))
            .order_by(PolicyVersion.created_at.desc())
        )
        for version in rows:
            grouped[version.policy_id].append(version)
    return grouped


async def list_policies(session: AsyncSession, today: date) -> list[PolicyOut]:
    policies = list(await session.scalars(select(Policy).order_by(Policy.code)))
    versions = await _versions(session, [p.id for p in policies])
    return [_policy_out(p, versions[p.id], today) for p in policies]


async def _policy(session: AsyncSession, policy_id: uuid.UUID) -> Policy:
    policy = await session.get(Policy, policy_id)
    if policy is None:
        raise ApiError(404, "policy_not_found")
    return policy


async def policy_out(session: AsyncSession, policy_id: uuid.UUID, today: date) -> PolicyOut:
    policy = await _policy(session, policy_id)
    return _policy_out(policy, (await _versions(session, [policy.id]))[policy.id], today)


async def _version_taken(session: AsyncSession, policy_id: uuid.UUID, name: str, own: uuid.UUID | None) -> bool:
    query = (
        select(func.count())
        .select_from(PolicyVersion)
        .where(PolicyVersion.policy_id == policy_id, func.lower(PolicyVersion.version) == name.lower())
    )
    if own is not None:
        query = query.where(PolicyVersion.id != own)
    return bool(await session.scalar(query))


def _new_version(actor: Principal, policy_id: uuid.UUID, body: VersionIn) -> PolicyVersion:
    return PolicyVersion(
        university_id=actor.university_id,
        policy_id=policy_id,
        version=body.version,
        summary=body.summary,
        evidence_code=body.evidence_code,
        review_due=body.review_due,
        status="draft",
        drafted_by=actor.user_id,
        drafted_by_label=actor.name,
    )


async def create_policy(session: AsyncSession, editor: Principal, body: PolicyIn) -> uuid.UUID:
    await _evidence_exists(session, body.first_version.evidence_code)
    owner_id, owner_name = await _owner(session, editor, body.owner_id, body.owner_name)
    policy = Policy(
        university_id=editor.university_id,
        code=await _next_code(session, Policy.code, "POL"),
        title=body.title,
        owner_name=owner_name,
        owner_id=owner_id,
        category=body.category,
        published=False,
        created_by=editor.user_id,
        created_by_label=editor.name,
    )
    session.add(policy)
    await session.flush()
    session.add(_new_version(editor, policy.id, body.first_version))
    await _audit(session, editor, "policyCreated", "policy", policy.code, {"version": body.first_version.version})
    return policy.id


async def update_policy(session: AsyncSession, editor: Principal, policy_id: uuid.UUID, body: PolicyFields) -> None:
    policy = await _policy(session, policy_id)
    owner_id, owner_name = await _owner(session, editor, body.owner_id, body.owner_name)
    fields = _changed(
        policy, {"title": body.title, "owner_name": owner_name, "owner_id": owner_id, "category": body.category}
    )
    if fields:
        await _audit(session, editor, "policyUpdated", "policy", policy.code, {"fields": fields})


async def delete_policy(session: AsyncSession, editor: Principal, policy_id: uuid.UUID) -> None:
    """Only a policy never approved: an approved one stays in the register (supersede it with a new version)."""
    policy = await _policy(session, policy_id)
    if await session.scalar(
        select(func.count())
        .select_from(PolicyVersion)
        .where(PolicyVersion.policy_id == policy.id, PolicyVersion.status != "draft")
    ):
        raise ApiError(409, "policy_approved")
    await session.delete(policy)
    await _audit(session, editor, "policyDeleted", "policy", policy.code)


async def add_version(session: AsyncSession, editor: Principal, policy_id: uuid.UUID, body: VersionIn) -> None:
    policy = await _policy(session, policy_id)
    if await session.scalar(
        select(func.count())
        .select_from(PolicyVersion)
        .where(PolicyVersion.policy_id == policy.id, PolicyVersion.status == "draft")
    ):
        raise ApiError(409, "draft_exists")
    if await _version_taken(session, policy.id, body.version, None):
        raise ApiError(409, "version_exists")
    await _evidence_exists(session, body.evidence_code)
    session.add(_new_version(editor, policy.id, body))
    await _audit(session, editor, "policyVersionDrafted", "policy", policy.code, {"version": body.version})


async def _version(session: AsyncSession, version_id: uuid.UUID) -> tuple[PolicyVersion, Policy]:
    version = await session.get(PolicyVersion, version_id)
    if version is None:
        raise ApiError(404, "version_not_found")
    return version, await _policy(session, version.policy_id)


async def update_version(session: AsyncSession, editor: Principal, version_id: uuid.UUID, body: VersionIn) -> uuid.UUID:
    version, policy = await _version(session, version_id)
    if version.status != "draft":
        raise ApiError(409, "version_not_draft")
    if await _version_taken(session, policy.id, body.version, version.id):
        raise ApiError(409, "version_exists")
    await _evidence_exists(session, body.evidence_code)
    fields = _changed(version, body.model_dump())
    if fields:
        await _audit(
            session,
            editor,
            "policyVersionDrafted",
            "policy",
            policy.code,
            {"version": version.version, "fields": fields},
        )
    return policy.id


async def approve_version(
    session: AsyncSession, approver: Principal, version_id: uuid.UUID, now: datetime
) -> uuid.UUID:
    version, policy = await _version(session, version_id)
    if version.status != "draft":
        raise ApiError(409, "version_not_draft")
    # The one in force first, so the "one approved version" index never sees two.
    await session.execute(
        update(PolicyVersion)
        .where(PolicyVersion.policy_id == policy.id, PolicyVersion.status == "approved")
        .values(status="superseded")
    )
    await session.flush()
    version.status = "approved"
    version.approved_by, version.approved_by_label, version.approved_at = approver.user_id, approver.name, now
    await _audit(session, approver, "policyVersionApproved", "policy", policy.code, {"version": version.version})
    return policy.id


async def publish_policy(
    session: AsyncSession, approver: Principal, policy_id: uuid.UUID, publish: bool, now: datetime
) -> None:
    policy = await _policy(session, policy_id)
    if policy.published == publish:
        return
    if publish and not await session.scalar(
        select(func.count())
        .select_from(PolicyVersion)
        .where(PolicyVersion.policy_id == policy.id, PolicyVersion.status == "approved")
    ):
        raise ApiError(409, "policy_not_approved")
    policy.published = publish
    policy.published_by, policy.published_by_label, policy.published_at = (
        (approver.user_id, approver.name, now) if publish else (None, None, None)
    )
    action: audit.AuditAction = "policyPublished" if publish else "policyUnpublished"
    await _audit(session, approver, action, "policy", policy.code)


# Decisions


async def list_decisions(session: AsyncSession) -> list[DecisionOut]:
    rows = await session.execute(
        select(Decision, Committee.name, Meeting.held_on)
        .join(Committee, Committee.id == Decision.committee_id)
        .outerjoin(Meeting, Meeting.id == Decision.meeting_id)
        .order_by(Decision.decided_on.desc(), Decision.code.desc())
    )
    return [
        DecisionOut(
            id=str(d.id),
            code=d.code,
            committee_id=str(d.committee_id),
            committee_name=name,
            meeting_id=str(d.meeting_id) if d.meeting_id else None,
            meeting_date=held_on,
            decided_on=d.decided_on,
            summary=d.summary,
            rationale=d.rationale,
            recorded_by=d.recorded_by_label,
            created_at=d.created_at,
        )
        for d, name, held_on in rows.all()
    ]


async def decision_out(session: AsyncSession, decision_id: uuid.UUID) -> DecisionOut:
    found = next((d for d in await list_decisions(session) if d.id == str(decision_id)), None)
    if found is None:
        raise ApiError(404, "decision_not_found")
    return found


async def _decision_links(session: AsyncSession, body: DecisionIn) -> tuple[uuid.UUID, uuid.UUID | None]:
    committee = await _committee(session, body.committee_id)
    if body.meeting_id is None:
        return committee.id, None
    meeting = await session.get(Meeting, _uuid(body.meeting_id, "meeting_not_in_committee", 422))
    if meeting is None or meeting.committee_id != committee.id:
        raise ApiError(422, "meeting_not_in_committee")
    return committee.id, meeting.id


async def record_decision(session: AsyncSession, editor: Principal, body: DecisionIn, now: datetime) -> uuid.UUID:
    committee_id, meeting_id = await _decision_links(session, body)
    decision = Decision(
        university_id=editor.university_id,
        code=await _next_code(session, Decision.code, "D"),
        committee_id=committee_id,
        meeting_id=meeting_id,
        decided_on=body.decided_on,
        summary=body.summary,
        rationale=body.rationale,
        recorded_by=editor.user_id,
        recorded_by_label=editor.name,
        updated_at=now,
    )
    session.add(decision)
    await session.flush()
    await _audit(session, editor, "decisionRecorded", "decision", decision.code, {"committee": str(committee_id)})
    return decision.id


async def update_decision(
    session: AsyncSession, editor: Principal, decision_id: uuid.UUID, body: DecisionIn, now: datetime
) -> None:
    decision = await session.get(Decision, decision_id)
    if decision is None:
        raise ApiError(404, "decision_not_found")
    committee_id, meeting_id = await _decision_links(session, body)
    fields = _changed(
        decision,
        {
            "committee_id": committee_id,
            "meeting_id": meeting_id,
            "decided_on": body.decided_on,
            "summary": body.summary,
            "rationale": body.rationale,
        },
    )
    if fields:
        decision.updated_at = now
        await _audit(session, editor, "decisionUpdated", "decision", decision.code, {"fields": fields})


# Vendors


def due_diligence_state(vendor: Vendor, today: date) -> tuple[DueDiligenceState, date | None]:
    if vendor.due_diligence != "complete" or vendor.due_diligence_on is None:
        return "pending", None
    expires = add_months(vendor.due_diligence_on, DUE_DILIGENCE_VALID_MONTHS)
    return ("expired" if expires < today else "complete"), expires


def contract_state(contract_end: date | None, today: date) -> ContractState:
    if contract_end is None:
        return "none"
    if contract_end < today:
        return "ended"
    if contract_end <= today + timedelta(days=CONTRACT_WARNING_DAYS):
        return "ending"
    return "active"


def _vendor_out(vendor: Vendor, today: date) -> VendorOut:
    state, expires = due_diligence_state(vendor, today)
    return VendorOut(
        id=str(vendor.id),
        name=vendor.name,
        service=vendor.service,
        owner_name=vendor.owner_name,
        owner_id=str(vendor.owner_id) if vendor.owner_id else None,
        risk=vendor.risk,
        due_diligence=state,
        due_diligence_on=vendor.due_diligence_on,
        due_diligence_expires_on=expires,
        contract_end=vendor.contract_end,
        contract_state=contract_state(vendor.contract_end, today),
        next_review=vendor.next_review,
        review_overdue=vendor.next_review < today,
        notes=vendor.notes,
        updated_at=vendor.updated_at,
    )


async def list_vendors(session: AsyncSession, today: date) -> list[VendorOut]:
    return [_vendor_out(v, today) for v in await session.scalars(select(Vendor).order_by(func.lower(Vendor.name)))]


async def _vendor(session: AsyncSession, vendor_id: uuid.UUID) -> Vendor:
    vendor = await session.get(Vendor, vendor_id)
    if vendor is None:
        raise ApiError(404, "vendor_not_found")
    return vendor


async def vendor_out(session: AsyncSession, vendor_id: uuid.UUID, today: date) -> VendorOut:
    return _vendor_out(await _vendor(session, vendor_id), today)


async def _vendor_values(session: AsyncSession, actor: Principal, body: VendorIn) -> dict[str, Any]:
    owner_id, owner_name = await _owner(session, actor, body.owner_id, body.owner_name)
    values = body.model_dump(exclude={"owner_id", "owner_name"})
    if body.due_diligence == "pending":
        values["due_diligence_on"] = None
    return {**values, "owner_id": owner_id, "owner_name": owner_name}


async def add_vendor(session: AsyncSession, editor: Principal, body: VendorIn, now: datetime) -> uuid.UUID:
    if await _name_taken(session, Vendor, body.name, None):
        raise ApiError(409, "vendor_exists")
    vendor = Vendor(university_id=editor.university_id, updated_at=now, **await _vendor_values(session, editor, body))
    session.add(vendor)
    await session.flush()
    await _audit(session, editor, "vendorAdded", "vendor", vendor.id, {"risk": body.risk})
    return vendor.id


async def update_vendor(
    session: AsyncSession, editor: Principal, vendor_id: uuid.UUID, body: VendorIn, now: datetime
) -> None:
    vendor = await _vendor(session, vendor_id)
    if await _name_taken(session, Vendor, body.name, vendor.id):
        raise ApiError(409, "vendor_exists")
    fields = _changed(vendor, await _vendor_values(session, editor, body))
    if fields:
        vendor.updated_at = now
        await _audit(session, editor, "vendorUpdated", "vendor", vendor.id, {"fields": fields})


async def remove_vendor(session: AsyncSession, approver: Principal, vendor_id: uuid.UUID) -> None:
    vendor = await _vendor(session, vendor_id)
    await session.delete(vendor)
    await _audit(session, approver, "vendorRemoved", "vendor", vendor.id)


# The public transparency page


async def transparency(session: AsyncSession, university_id: uuid.UUID) -> TransparencyOut:
    university = await session.get(University, university_id)
    settings = await session.scalar(select(TransparencySettings))
    return TransparencyOut(
        enabled=bool(settings and settings.enabled),
        contact=settings.contact if settings else None,
        slug=university.slug if university else "",
        updated_by=settings.updated_by_label if settings else None,
        updated_at=settings.updated_at if settings else None,
    )


async def set_transparency(session: AsyncSession, admin: Principal, body: TransparencyIn, now: datetime) -> None:
    settings = await session.scalar(select(TransparencySettings))
    if settings is None:
        settings = TransparencySettings(university_id=admin.university_id, enabled=False, contact=None)
        session.add(settings)
    before = (settings.enabled, settings.contact)
    settings.enabled, settings.contact = body.enabled, body.contact
    settings.updated_by, settings.updated_by_label, settings.updated_at = admin.user_id, admin.name, now
    if before != (body.enabled, body.contact):
        # Whether it changed, not the address itself.
        await _audit(
            session,
            admin,
            "transparencyChanged",
            "university",
            admin.university_id,
            {"enabled": body.enabled, "contactChanged": before[1] != body.contact},
        )


async def public_transparency(slug: str) -> PublicTransparencyOut:
    """Unknown slug, suspended university, plan without governance, page switched off: the same 404."""
    if not slug or len(slug) > 80:
        raise ApiError(404, "transparency_unavailable")
    async with system_session() as session:
        row = (
            await session.execute(
                select(University.id, University.name, University.plan).where(
                    University.slug == slug, University.status == "active"
                )
            )
        ).first()
    if row is None or not has_governance(row.plan):
        raise ApiError(404, "transparency_unavailable")
    async with tenant_session(row.id) as session:
        settings = await session.scalar(select(TransparencySettings))
        if settings is None or not settings.enabled or not settings.contact:
            raise ApiError(404, "transparency_unavailable")
        committees = await session.scalars(
            select(Committee).where(Committee.published.is_(True)).order_by(func.lower(Committee.name))
        )
        policies = await session.execute(
            select(Policy.code, Policy.title, PolicyVersion.version, PolicyVersion.approved_at)
            .join(PolicyVersion, PolicyVersion.policy_id == Policy.id)
            .where(Policy.published.is_(True), PolicyVersion.status == "approved")
            .order_by(Policy.code)
        )
        return PublicTransparencyOut(
            university=row.name,
            contact=settings.contact,
            policies=[
                PublicPolicy(code=code, title=title, version=version, approved_on=approved_at.date())
                for code, title, version, approved_at in policies.all()
                if approved_at is not None
            ],
            committees=[
                PublicCommittee(name=c.name, purpose=c.purpose, cadence=c.cadence, chair_title=c.chair_title)
                for c in committees
            ],
        )
