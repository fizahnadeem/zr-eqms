from datetime import datetime

from pydantic import Field

from app.schemas.auth import CamelModel


class DeletionOut(CamelModel):
    """The result of "Delete my data" (EVD-3). The account no longer exists when this is returned."""

    requested_at: datetime
    completed_at: datetime
    backups_clear_by: datetime
    documents_deleted: int
    files_deleted: int


class NotificationPrefs(CamelModel):
    """Phase 11: a person's email choices, stored on the server. Defaults match the settings screen."""

    evidence_expiry: bool = True
    audit_due: bool = True
    early_warnings: bool = False
    weekly_digest: bool = True


class ExportProfile(CamelModel):
    name: str
    email: str
    role: str
    status: str
    program: str | None
    created_at: datetime
    last_login_at: datetime | None
    access_expires_at: datetime | None
    notification_prefs: NotificationPrefs


class ExportDocument(CamelModel):
    """Metadata only: no file, no extracted text (they belong to the university's record)."""

    code: str
    title: str
    type: str
    program: str
    created_at: datetime
    versions: int


class ExportReview(CamelModel):
    criterion: str
    decision: str
    final_status: str
    ai_status: str | None
    note: str
    created_at: datetime


class ExportAuditEntry(CamelModel):
    """The person's own actions. Details are left out: they can name other people."""

    at: datetime
    action: str
    target_type: str
    target_id: str


class PersonalExport(CamelModel):
    """Phase 11: "Download my data" (the right of access). Generated on request, never stored."""

    exported_at: datetime
    university: str
    profile: ExportProfile
    documents: list[ExportDocument] = Field(default_factory=list)
    reviews: list[ExportReview] = Field(default_factory=list)
    audit_entries: list[ExportAuditEntry] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)
