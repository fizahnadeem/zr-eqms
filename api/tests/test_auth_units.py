"""Database-free checks of the sign-in building blocks."""

import smtplib

import pytest

from app.adapters.notifier import Message
from app.adapters.smtp import SmtpConfigError, SmtpNotifier
from app.core.config import Settings
from app.core.permissions import Right, Role, has_right
from app.core.ratelimit import RateLimiter
from app.core.security import email_ref, normalize_email, token_hash
from app.routers.deps import session_cookie_name
from app.services import emails


def test_emails_are_normalised_or_refused() -> None:
    assert normalize_email("  Dean@Uni.Example ") == "dean@uni.example"
    assert normalize_email("not-an-email") is None
    assert normalize_email("a@b") is None


def test_tokens_are_stored_as_hashes_and_email_refs_hide_addresses() -> None:
    assert len(token_hash("abc")) == 64 and token_hash("abc") != "abc"
    assert email_ref("Dean@Uni.Example") == email_ref("dean@uni.example")
    assert "@" not in email_ref("dean@uni.example")


def test_rate_limiter_slides() -> None:
    now = [0.0]
    limiter = RateLimiter(clock=lambda: now[0])
    assert [limiter.allow("k", 2, 10) for _ in range(3)] == [True, True, False]
    now[0] = 10.0
    assert limiter.allow("k", 2, 10)


def test_rights_match_the_frontend_matrix() -> None:
    assert has_right(Role.UNIVERSITY_ADMIN, Right.ADMINISTER) and not has_right(Role.UNIVERSITY_ADMIN, Right.EDIT)
    assert has_right(Role.PROGRAM_COORDINATOR, Right.REVIEW) and not has_right(Role.PROGRAM_COORDINATOR, Right.APPROVE)
    assert not any(has_right(Role.EXTERNAL_REVIEWER, right) for right in Right)


def test_secure_sessions_use_the_host_prefix() -> None:
    base = {"database_url": "postgresql+psycopg://x/y", "proxy_secret": "s" * 40}
    assert session_cookie_name(Settings(**base, session_cookie_secure=True)) == "__Host-eqms_session"  # type: ignore[arg-type]
    assert session_cookie_name(Settings(**base, session_cookie_secure=False)) == "eqms_session"  # type: ignore[arg-type]


def test_smtp_verify_logs_in_without_sending(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[str] = []

    class FakeSmtp:
        def __init__(self, host: str, port: int, timeout: float) -> None:
            seen.append(f"connect {host}:{port}")

        def __enter__(self) -> "FakeSmtp":
            return self

        def __exit__(self, *exc: object) -> None:
            seen.append("quit")

        def ehlo(self) -> None:
            seen.append("ehlo")

        def has_extn(self, name: str) -> bool:
            return name == "starttls"

        def starttls(self, context: object) -> None:
            seen.append("starttls")

        def login(self, user: str, password: str) -> None:
            seen.append(f"login {user}")

        def send_message(self, message: object) -> None:
            seen.append("send")

    monkeypatch.setattr(smtplib, "SMTP", FakeSmtp)
    SmtpNotifier("smtp.example", 587, "u", "p", "EQMS <a@example.test>").verify()
    assert seen == ["connect smtp.example:587", "ehlo", "starttls", "ehlo", "login u", "quit"]  # never "send"


def test_smtp_refuses_port_25_and_missing_settings() -> None:
    with pytest.raises(SmtpConfigError, match="port 25"):
        SmtpNotifier("smtp.example", 25, "u", "p", "EQMS <a@example.test>")
    with pytest.raises(SmtpConfigError, match="SMTP_PASSWORD"):
        SmtpNotifier("smtp.example", 587, "u", "", "EQMS <a@example.test>")


def test_email_html_escapes_values_and_is_bilingual() -> None:
    message: Message = emails.invitation("x@example.test", "<script>alert(1)</script>", "https://eqms.example/sign-in")
    assert message.html and "<script>" not in message.html and "&lt;script&gt;" in message.html
    assert 'dir="rtl"' in message.html and "تمت دعوتك" in message.body
    link = emails.login_link("x@example.test", "https://eqms.example/sign-in/verify#token=abc", 15)
    assert "15" in link.body and "#token=abc" in link.body


def test_dev_sign_in_needs_the_flag_a_localhost_address_and_the_outbox() -> None:
    from app.core.config import Settings

    def enabled(**values: object) -> bool:
        base: dict[str, object] = {
            "database_url": "postgresql+psycopg://x:y@h/d",
            "proxy_secret": "s" * 32,
            "dev_sign_in": True,
            "public_url": "https://eqms.localhost:8443",
            "notifier": "outbox",
        }
        return Settings(**{**base, **values}).dev_sign_in_enabled  # type: ignore[arg-type]

    assert enabled()
    assert enabled(public_url="http://localhost:3000")
    assert not enabled(dev_sign_in=False)
    assert not enabled(public_url="https://eqms.zircomium.com")
    assert not enabled(public_url="https://localhost.evil.example")
    assert not enabled(notifier="smtp")
