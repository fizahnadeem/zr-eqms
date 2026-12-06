"""Legal gate and pilot status (phase 9; services/pilot.py)."""

from datetime import date, datetime
from typing import Literal

from pydantic import Field

from app.schemas.auth import CamelModel


class ApprovalIn(CamelModel):
    """The operator's approval file (docs/pilot/real-data-approval.md lists what each reference must point to)."""

    approved_by: str = Field(min_length=1, max_length=200)
    approver_role: str = Field(min_length=1, max_length=200)
    approved_on: date
    agreement_ref: str = Field(min_length=1, max_length=200)
    legal_review_ref: str = Field(min_length=1, max_length=200)
    security_review_ref: str = Field(min_length=1, max_length=200)
    label_check_ref: str = Field(min_length=1, max_length=200)
    notes: str = Field(default="", max_length=2000)


class ApprovalOut(CamelModel):
    approved_by: str
    approver_role: str
    approved_on: date
    agreement_ref: str
    legal_review_ref: str
    security_review_ref: str
    label_check_ref: str
    recorded_at: datetime


class PilotOut(CamelModel):
    data_mode: Literal["synthetic", "real"]
    installation_allows_real_data: bool
    university_access_expires_on: date | None
    approval: ApprovalOut | None
