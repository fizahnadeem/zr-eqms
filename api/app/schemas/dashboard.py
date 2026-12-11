"""The dashboard's aggregates (phase 11, slice 4). Computed on request from the live modules; nothing stored."""

from datetime import date
from typing import Literal

from app.schemas.auth import CamelModel


class StandardReadiness(CamelModel):
    standard: str
    score: int
    met: int
    total: int


class FrameworkReadiness(CamelModel):
    framework_id: str
    name: str
    version: str
    score: int  # weighted: met 1, partly met 0.5, missing and unclear 0 (as the accreditation screen)
    met: int
    total: int
    awaiting_review: int
    standards: list[StandardReadiness]


class TermAttainment(CamelModel):
    term: str
    attainment: float  # mean of the programmes' PLO attainment in that term
    programs: int


class ProgramAttainment(CamelModel):
    program_id: str
    code: str
    name: str
    attainment: float | None  # mean PLO attainment; empty without marks
    plos_attained: int
    plos: int


class Deadline(CamelModel):
    date: date
    kind: Literal["audit", "visit", "action", "expiry", "survey"]
    title: str
    href: str


class DashboardOut(CamelModel):
    readiness: list[FrameworkReadiness]
    trend: list[TermAttainment]
    target: int
    programs: list[ProgramAttainment]
    deadlines: list[Deadline]
