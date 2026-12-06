"""Regulators by region (REG-1): the Super Admin's catalogue and allocation, and a university's read-only view."""

from datetime import date, datetime
from typing import Literal

from pydantic import Field

from app.schemas.auth import CamelModel
from app.schemas.billing import InvoiceOut, PlanCode, Usage

REGULATOR_CODE = r"^[a-z0-9][a-z0-9-]{1,39}$"
SLUG = r"^[a-z0-9][a-z0-9-]{1,59}$"
Language = Literal["en", "ar", "both"]


class RegulatorIn(CamelModel):
    code: str = Field(pattern=REGULATOR_CODE)
    name: str = Field(min_length=1, max_length=200)
    region: str = Field(min_length=1, max_length=100)
    scope: str = Field(default="", max_length=200)
    website: str = Field(default="", max_length=300, pattern=r"^(https://\S+)?$")
    notes: str = Field(default="", max_length=2000)


class RegulatorUpdate(CamelModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    region: str | None = Field(default=None, min_length=1, max_length=100)
    scope: str | None = Field(default=None, max_length=200)
    website: str | None = Field(default=None, max_length=300, pattern=r"^(https://\S+)?$")
    notes: str | None = Field(default=None, max_length=2000)


class RegulatorDocumentOut(CamelModel):
    id: str
    title: str
    edition: str
    language: Language
    file_name: str
    kind: str
    size_bytes: int
    uploaded_at: datetime
    superseded: bool


class FrameworkTemplateOut(CamelModel):
    id: str
    code: str
    name: str
    body: str
    version: str
    criteria_count: int
    imported_on: date


class RegulatorOut(CamelModel):
    id: str
    code: str
    name: str
    region: str
    scope: str
    website: str
    notes: str
    documents: list[RegulatorDocumentOut]
    frameworks: list[FrameworkTemplateOut]
    universities: int = 0  # how many universities it is allocated to (console only)


class AllocatedRegulator(CamelModel):
    regulator_id: str
    code: str
    name: str
    region: str
    is_primary: bool


class UniversityFramework(CamelModel):
    template_id: str
    regulator_code: str
    code: str
    name: str
    version: str
    active: bool


class PlatformUniversityOut(CamelModel):
    id: str
    name: str
    slug: str
    status: str
    access_expires_on: date | None
    plan: PlanCode = "basic"
    plan_renews_on: date | None = None
    regulators: list[AllocatedRegulator]
    frameworks: list[UniversityFramework] = Field(default_factory=list)  # detail only
    usage: Usage | None = None  # detail only
    invoices: list[InvoiceOut] = Field(default_factory=list)  # detail only, drafts included


class UniversityCreate(CamelModel):
    name: str = Field(min_length=1, max_length=200)
    slug: str = Field(pattern=SLUG)
    primary_regulator_id: str
    plan: PlanCode = "basic"
    admin_email: str = Field(min_length=3, max_length=320)
    admin_name: str = Field(min_length=1, max_length=200)


class AllocationIn(CamelModel):
    primary_regulator_id: str
    extra_regulator_ids: list[str] = Field(default_factory=list, max_length=20)


class ActivationIn(CamelModel):
    active: bool


class PlatformMe(CamelModel):
    admin_id: str
    email: str
    name: str
    csrf_token: str | None = None


class PlatformVerify(CamelModel):
    token: str = Field(min_length=1, max_length=200)
    code: str = Field(min_length=6, max_length=8)


class ActivityOut(CamelModel):
    id: str
    at: datetime
    actor: str
    action: str
    target: str


class MyRegulator(CamelModel):
    code: str
    name: str
    region: str
    scope: str
    website: str
    is_primary: bool
    documents: list[RegulatorDocumentOut]
    frameworks: list[FrameworkTemplateOut]


class MyRegulatorsOut(CamelModel):
    regulators: list[MyRegulator]
    contact_email: str
