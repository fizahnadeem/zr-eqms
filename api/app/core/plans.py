"""Subscription plans (COM-1, phase 10): what each plan unlocks. Fixed in code, so a plan means the same on every
installation; the Super Admin sets a university's plan in the console.

The API enforces every rule here (routes answer 402 plan_required); the frontend only decides what to show.
"""

from dataclasses import dataclass
from enum import StrEnum


class Feature(StrEnum):
    AI = "ai"  # AI tagging of evidence and AI evaluation of criteria (AI-1, AI-2)
    OUTCOMES = "outcomes"  # programmes, outcomes, marks, attainment, course files (OBE-1, OBE-2, CRS-1)
    QUALITY = "quality"  # surveys, KPIs, audits, findings and actions (SUR-1, KPI-1, AUD-1)
    EXTRA_REGULATORS = "extraRegulators"  # programme accreditors beside the primary regulator (REG-1)
    SSO = "sso"  # the university's own identity provider (AUTH-3, later in phase 10)


@dataclass(frozen=True)
class Plan:
    code: str
    features: frozenset[Feature]
    max_users: int | None  # None: no limit. Suspended accounts do not count.
    storage_gb: int  # evidence files, every version counted


PLANS: dict[str, Plan] = {
    "basic": Plan("basic", frozenset(), max_users=25, storage_gb=10),
    "pro": Plan(
        "pro",
        frozenset({Feature.AI, Feature.OUTCOMES, Feature.QUALITY, Feature.EXTRA_REGULATORS}),
        max_users=150,
        storage_gb=100,
    ),
    "enterprise": Plan("enterprise", frozenset(Feature), max_users=None, storage_gb=1000),
}
PLAN_CODES = tuple(PLANS)


# Governance and vendors (GOV-1) come with the quality feature (owner decision, phase 10). Every governance route,
# the public transparency page and the screens read only this: None would open governance to every plan, Basic
# included, without touching routes or screens. Mirrored in frontend/lib/constants.ts GOVERNANCE_FEATURE.
GOVERNANCE_FEATURE: Feature | None = Feature.QUALITY


def plan_for(code: str) -> Plan:
    # An unknown code (never written by the app; the column has a check constraint) gets the smallest plan.
    return PLANS.get(code, PLANS["basic"])


def has_feature(plan_code: str, feature: Feature) -> bool:
    return feature in plan_for(plan_code).features


def storage_bytes(plan_code: str) -> int:
    return plan_for(plan_code).storage_gb * 1024**3


def has_governance(plan_code: str) -> bool:
    return GOVERNANCE_FEATURE is None or has_feature(plan_code, GOVERNANCE_FEATURE)
