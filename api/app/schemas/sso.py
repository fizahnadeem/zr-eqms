"""Single sign-on (AUTH-3, phase 10). Matches frontend/features/sso/types.ts."""

import re
from datetime import date, datetime
from typing import Literal

from pydantic import Field, SecretStr, field_validator

from app.schemas.auth import CamelModel

ProviderKind = Literal["entra", "google", "oidc"]
SsoMode = Literal["off", "optional", "required"]
DOMAIN_RE = re.compile(r"^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")


def _domain(value: str) -> str:
    domain = value.strip().lower().lstrip("@")
    if not DOMAIN_RE.match(domain):
        raise ValueError("not a domain")
    return domain


class SsoConfigIn(CamelModel):
    provider: ProviderKind
    tenant: str | None = Field(default=None, max_length=36)  # Entra directory (tenant) id
    hosted_domain: str | None = Field(default=None, max_length=253)  # Google Workspace domain
    issuer: str | None = Field(default=None, max_length=500)  # other OIDC only
    client_id: str = Field(min_length=1, max_length=255)
    # Write-only. Blank keeps the stored secret; required the first time.
    client_secret: SecretStr | None = Field(default=None, max_length=500)
    secret_expires_on: date | None = None
    domains: list[str] = Field(min_length=1, max_length=20)

    @field_validator("domains")
    @classmethod
    def clean_domains(cls, values: list[str]) -> list[str]:
        return sorted({_domain(value) for value in values})

    @field_validator("hosted_domain")
    @classmethod
    def clean_hosted(cls, value: str | None) -> str | None:
        return _domain(value) if value else None

    @field_validator("client_id")
    @classmethod
    def strip_client(cls, value: str) -> str:
        return value.strip()


class SsoModeIn(CamelModel):
    mode: SsoMode


class SsoConfigOut(CamelModel):
    """The console's view. The client secret is never returned, only whether and when it was set."""

    provider: ProviderKind
    tenant: str | None
    hosted_domain: str | None
    issuer: str
    client_id: str
    secret_set: bool
    secret_set_at: datetime | None
    secret_expires_on: date | None
    secret_expiring: bool
    domains: list[str]
    endpoint_hosts: list[str]
    redirect_uri: str
    mode: SsoMode
    last_success_at: datetime | None
    plan_allows: bool
    updated_by: str
    updated_at: datetime


class SsoStateOut(CamelModel):
    """What a university's administrators see, read-only. No client id, no secret."""

    configured: bool
    provider: ProviderKind | None = None
    mode: SsoMode = "off"
    domains: list[str] = Field(default_factory=list)
    last_success_at: datetime | None = None
    support_email: str


class DiscoverRequest(CamelModel):
    email: str = Field(max_length=320)


class DiscoveredSso(CamelModel):
    mode: Literal["optional", "required"]
    start_url: str


class DiscoverResult(CamelModel):
    """Decided by the email's domain only, so it never reveals whether an address has an invitation."""

    sso: DiscoveredSso | None
