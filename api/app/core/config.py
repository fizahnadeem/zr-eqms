"""Settings read from the environment. Secrets live only in the root-owned .env on the VM (rule 3.2.2)."""

from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    # eqms_app: university-scoped business data. Row-level security applies.
    database_url: str = Field(description="SQLAlchemy URL, postgresql+psycopg://user:pass@host/db")
    # eqms_auth: sign-in, sessions and user lookups across universities. Nothing else.
    auth_database_url: str | None = None
    # Shared with the web container. The API refuses any request without it (rule 3.4).
    proxy_secret: SecretStr = Field(min_length=32)
    database_pool_size: int = Field(default=5, ge=1, le=20)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    # Sign-in (AUTH-1). Links work once and expire; sessions have idle and absolute limits.
    public_url: str = "https://eqms.localhost"
    login_link_minutes: int = Field(default=15, ge=5, le=60)
    session_idle_minutes: int = Field(default=60, ge=5)
    session_max_hours: int = Field(default=12, ge=1, le=72)
    # False only for plain-HTTP local runs; the cookie then loses its __Host- prefix.
    session_cookie_secure: bool = True
    rate_limit_window_seconds: int = 900
    rate_limit_per_ip: int = 20
    rate_limit_per_email: int = 5

    # Evidence files (EVD-1): on the VM disk outside the web root, shared read-only with the worker.
    files_root: Path = Path("/data/files")
    max_upload_mb: int = Field(default=20, ge=1, le=100)

    # Email. "outbox" writes JSON lines to a local file (development only); "smtp" sends for real.
    notifier: Literal["outbox", "smtp"] = "outbox"
    outbox_path: Path = Path("/data/outbox/outbox.jsonl")
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_security: Literal["starttls", "ssl"] = "starttls"
    smtp_user: str = ""
    smtp_password: SecretStr = SecretStr("")
    mail_from: str = ""
    # Operator alerts from the monitor (deploy/vm/monitor). Empty: alerts go only to the system journal.
    alert_email: str = ""

    # Days a backup is kept (deploy/vm/backup, BACKUP_RETENTION_DAYS). Erased data leaves every backup this many
    # days after deletion; the promise to users is 7 (EVD-3), so it must stay at 7 or less.
    backup_retention_days: int = Field(default=3, ge=1, le=7)

    # Local testing only: one-click sign-in as any user, with no email (DEV_SIGN_IN=true in deploy/vm/.env).
    dev_sign_in: bool = False

    @property
    def dev_sign_in_enabled(self) -> bool:
        """Never on a real site: needs the flag, a *.localhost address and the email outbox."""
        host = urlsplit(self.public_url).hostname or ""
        local = host == "localhost" or host.endswith(".localhost")
        return self.dev_sign_in and local and self.notifier == "outbox"


@lru_cache
def get_settings() -> Settings:
    return Settings()
