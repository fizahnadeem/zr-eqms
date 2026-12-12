"""Import every model so Alembic sees the full metadata."""

from app.models.academics import BankQuestion, CurriculumStep, CurriculumVersion, FacultyProfile, Rubric
from app.models.audit_log import AuditLog
from app.models.auth import LoginToken, UserSession
from app.models.billing import Invoice
from app.models.deletion import DeletionRequest
from app.models.evaluation import CriterionReview, Verdict
from app.models.evidence import Chunk, Document, DocumentVersion, EvidenceLink
from app.models.framework import Criterion, Framework
from app.models.governance import (
    Committee,
    CommitteeMember,
    Decision,
    Meeting,
    MeetingAction,
    Policy,
    PolicyVersion,
    TransparencySettings,
    Vendor,
)
from app.models.job import Job, JobStatus
from app.models.llm_usage import LlmUsage
from app.models.moodle import AttendanceRecord, LmsActivity, MoodleConnection, MoodleCourseLink, MoodleSyncRun
from app.models.outcomes import (
    AcademicTerm,
    Clo,
    CloPloLink,
    Course,
    CourseFile,
    CourseFileItem,
    Mark,
    MarkImport,
    Peo,
    Plo,
    Program,
)
from app.models.pilot import RealDataApproval
from app.models.platform import PlatformAdmin, PlatformLoginToken, PlatformSession
from app.models.quality import (
    CorrectiveAction,
    Finding,
    FindingEvent,
    Kpi,
    KpiValue,
    QualityAudit,
    SelfStudySection,
    Survey,
    SurveyResponse,
)
from app.models.regulator import (
    CriterionTemplate,
    FrameworkTemplate,
    Regulator,
    RegulatorDocument,
    UniversityRegulator,
)
from app.models.reports import SavedReport, WorkflowRun, WorkflowRunStep, WorkflowTemplate
from app.models.risks import Risk, RiskFinding
from app.models.scope import College, UserProgram
from app.models.sso import SsoConfig, SsoDomain, SsoLogin
from app.models.strategy import StrategicGoal, StrategicGoalKpi
from app.models.university import University
from app.models.user import User, UserStatus

__all__ = [
    "AcademicTerm",
    "AttendanceRecord",
    "AuditLog",
    "BankQuestion",
    "Chunk",
    "Clo",
    "CloPloLink",
    "College",
    "Committee",
    "CommitteeMember",
    "CorrectiveAction",
    "Course",
    "CourseFile",
    "CourseFileItem",
    "Criterion",
    "CriterionReview",
    "CriterionTemplate",
    "CurriculumStep",
    "CurriculumVersion",
    "Decision",
    "DeletionRequest",
    "Document",
    "DocumentVersion",
    "EvidenceLink",
    "FacultyProfile",
    "Finding",
    "FindingEvent",
    "Framework",
    "FrameworkTemplate",
    "Invoice",
    "Job",
    "JobStatus",
    "Kpi",
    "KpiValue",
    "LlmUsage",
    "LmsActivity",
    "LoginToken",
    "Mark",
    "MarkImport",
    "Meeting",
    "MeetingAction",
    "MoodleConnection",
    "MoodleCourseLink",
    "MoodleSyncRun",
    "Peo",
    "PlatformAdmin",
    "PlatformLoginToken",
    "PlatformSession",
    "Plo",
    "Policy",
    "PolicyVersion",
    "Program",
    "QualityAudit",
    "RealDataApproval",
    "Regulator",
    "RegulatorDocument",
    "Risk",
    "RiskFinding",
    "Rubric",
    "SavedReport",
    "SelfStudySection",
    "SsoConfig",
    "SsoDomain",
    "SsoLogin",
    "StrategicGoal",
    "StrategicGoalKpi",
    "Survey",
    "SurveyResponse",
    "TransparencySettings",
    "University",
    "UniversityRegulator",
    "User",
    "UserProgram",
    "UserSession",
    "UserStatus",
    "Vendor",
    "Verdict",
    "WorkflowRun",
    "WorkflowRunStep",
    "WorkflowTemplate",
]
