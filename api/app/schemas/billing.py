"""Plans and invoices (COM-1, phase 10)."""

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import Field, model_validator

from app.schemas.auth import CamelModel

PlanCode = Literal["basic", "pro", "enterprise"]
Currency = Literal["USD", "PKR", "SAR", "AED", "GBP", "QAR", "OMR", "EUR"]
InvoiceStatus = Literal["draft", "sent", "paid", "void"]


class PlanLimits(CamelModel):
    max_users: int | None
    storage_gb: int


class Usage(CamelModel):
    users: int
    storage_bytes: int


class InvoiceOut(CamelModel):
    id: str
    number: str
    plan: PlanCode
    period_start: date
    period_end: date
    amount: Decimal
    currency: Currency
    status: InvoiceStatus
    due_on: date | None
    issued_on: date | None
    paid_on: date | None
    notes: str


class InvoiceIn(CamelModel):
    period_start: date
    period_end: date
    amount: Decimal = Field(gt=0, le=Decimal("999999999.99"), max_digits=12, decimal_places=2)
    currency: Currency
    due_on: date | None = None
    notes: str = Field(default="", max_length=1000)

    @model_validator(mode="after")
    def _period(self) -> "InvoiceIn":
        if self.period_end < self.period_start:
            raise ValueError("period_end before period_start")
        return self


class InvoicePaid(CamelModel):
    paid_on: date


class PlanIn(CamelModel):
    plan: PlanCode
    renews_on: date | None = None


class MyPlanOut(CamelModel):
    plan: PlanCode
    renews_on: date | None
    features: list[str]
    limits: PlanLimits
    usage: Usage
    invoices: list[InvoiceOut]
    contact_email: str
