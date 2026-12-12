"""Audit-log writer (rule 3.4, NFR "every change and approval is audited").

Entries carry identifiers and changed field names, never document text. Inserts use no RETURNING, so roles
that may only append (eqms_auth) can write without being able to read the log.
"""

import uuid
from typing import Any, Literal

from sqlalchemy import Table, insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog

AUDIT_TABLE: Table = AuditLog.__table__  # type: ignore[assignment]

# Same names as frontend/features/admin/types.ts AUDIT_ACTIONS.
AuditAction = Literal[
    "signedIn",
    "signedOut",
    "userInvited",
    "roleChanged",
    "accountSuspended",
    "accountReactivated",
    "evidenceUploaded",
    "evidenceVersioned",
    "evidenceDeleted",
    "evidenceLinked",
    "tagAccepted",
    "tagRejected",
    "frameworkImported",
    "evaluationRequested",
    "verdictReviewed",
    "deletionRequested",
    "universityDeleted",
    "programImported",
    "mappingChanged",
    "marksImported",
    "courseFileUpdated",
    "courseReportSaved",
    "courseReportApproved",
    "sectionSaved",
    "sectionApproved",
    "surveyCreated",
    "surveyUpdated",
    "kpiCreated",
    "kpiValueRecorded",
    "auditPlanned",
    "auditUpdated",
    "findingRaised",
    "findingUpdated",
    "actionAdded",
    "actionUpdated",
    "actionCompleted",
    "findingClosed",
    "findingReopened",
    # Pilot readiness (phase 9).
    "accessChanged",
    "universityAccessChanged",
    "realDataApproved",
    "realDataRevoked",
    # Regulators by region and the Super Admin console (phase 10, REG-1).
    "platformSignedIn",
    "platformSignedOut",
    "encryptionKeyRotated",
    # Single sign-on (phase 10, AUTH-3).
    "ssoConfigured",
    "ssoSecretChanged",
    "ssoModeChanged",
    "ssoRemoved",
    "ssoSignInRefused",
    "ssoEmailMismatch",
    "ssoLinkCleared",
    "regulatorAdded",
    "regulatorUpdated",
    "regulatorDocumentAdded",
    "frameworkTemplateImported",
    "universityCreated",
    "regulatorAllocated",
    "regulatorRemoved",
    "frameworkActivated",
    "frameworkDeactivated",
    # Plans and invoices (phase 10, COM-1), written by the Super Admin console.
    "planChanged",
    "invoiceCreated",
    "invoiceSent",
    "invoicePaid",
    "invoiceVoided",
    # Academics (phase 10, ACD-1).
    "curriculumCreated",
    "curriculumUpdated",
    "curriculumDeleted",
    "curriculumSubmitted",
    "curriculumStepApproved",
    "curriculumApproved",
    "curriculumReturned",
    "questionAdded",
    "questionUpdated",
    "questionReviewed",
    "questionApproved",
    "questionDeleted",
    "rubricSaved",
    "rubricDeleted",
    "facultyProfileUpdated",
    "workloadLimitChanged",
    # Governance and vendors (phase 10, GOV-1).
    "committeeCreated",
    "committeeUpdated",
    "committeeDeleted",
    "committeePublished",
    "committeeUnpublished",
    "memberAdded",
    "memberRemoved",
    "meetingCreated",
    "minutesSaved",
    "minutesApproved",
    "meetingDeleted",
    "meetingActionAdded",
    "meetingActionUpdated",
    "meetingActionDone",
    "policyCreated",
    "policyUpdated",
    "policyDeleted",
    "policyVersionDrafted",
    "policyVersionApproved",
    "policyPublished",
    "policyUnpublished",
    "decisionRecorded",
    "decisionUpdated",
    "vendorAdded",
    "vendorUpdated",
    "vendorRemoved",
    "transparencyChanged",
    # Role scoping (phase 11, AUTH-2).
    "collegeCreated",
    "collegeUpdated",
    "collegeDeleted",
    "programCollegeChanged",
    "scopeChanged",
    "instructorAssigned",
    # Privacy (phase 11, slice 2).
    "personalDataExported",
    "notificationPreferencesChanged",
    # Reporting (phase 11, slice 4).
    "dataExported",
    # Workflow completions (phase 11, slice 5).
    "kpiUpdated",
    "kpiRetired",
    "kpiRestored",
    "courseFileReopened",
    "outcomeEdited",
    "termSaved",
    "termDeleted",
    # Risk register (phase 11, slice 7).
    "riskAdded",
    "riskUpdated",
    "riskFindingLinked",
    "riskFindingUnlinked",
    # Strategy (phase 11, slice 7).
    "goalAdded",
    "goalUpdated",
    "goalKpiLinked",
    "goalKpiUnlinked",
    # Report builder and workflows (phase 11, slice 9).
    "reportSaved",
    "reportDeleted",
    "workflowTemplateSaved",
    "workflowStarted",
    "workflowStepDecided",
    "workflowCancelled",
    "moodleConnected",
    "moodleDisconnected",
    "moodleCourseLinked",
    "moodleCourseUnlinked",
    "attendanceImported",
]


async def record(
    session: AsyncSession,
    action: AuditAction,
    *,
    university_id: uuid.UUID | None,
    actor_id: uuid.UUID | None,
    actor_label: str,
    target_type: str,
    target_id: str,
    details: dict[str, Any] | None = None,
) -> None:
    # Id generated here and inline() set: no RETURNING clause, so append-only roles need no SELECT right.
    await session.execute(
        insert(AUDIT_TABLE)
        .values(
            id=uuid.uuid4(),
            university_id=university_id,
            actor_id=actor_id,
            actor_label=actor_label[:120],
            action=action,
            target_type=target_type,
            target_id=target_id[:120],
            details=details,
        )
        .inline()
    )
