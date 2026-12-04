"""Import every model so Alembic sees the full metadata."""

from app.models.audit_log import AuditLog
from app.models.auth import LoginToken, UserSession
from app.models.deletion import DeletionRequest
from app.models.evaluation import CriterionReview, Verdict
from app.models.evidence import Chunk, Document, DocumentVersion, EvidenceLink
from app.models.framework import Criterion, Framework
from app.models.job import Job, JobStatus
from app.models.llm_usage import LlmUsage
from app.models.university import University
from app.models.user import User, UserStatus

__all__ = [
    "AuditLog",
    "Chunk",
    "Criterion",
    "CriterionReview",
    "DeletionRequest",
    "Document",
    "DocumentVersion",
    "EvidenceLink",
    "Framework",
    "Job",
    "JobStatus",
    "LlmUsage",
    "LoginToken",
    "University",
    "User",
    "UserSession",
    "UserStatus",
    "Verdict",
]
