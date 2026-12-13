"""Email over SMTP with TLS (from the recruitment-screening agent; see its deploy/vm/EMAIL.md for Spacemail).

Google Cloud blocks port 25, so only submission ports are used: 587 with STARTTLS or 465 with implicit TLS.
Plain-text connections are refused and the server certificate is verified.
"""

import smtplib
import ssl
from collections.abc import Iterator
from contextlib import contextmanager
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from typing import Literal

from app.adapters.notifier import Message, Notifier


class SmtpConfigError(RuntimeError):
    pass


class SmtpNotifier(Notifier):
    def __init__(
        self,
        host: str,
        port: int,
        user: str,
        password: str,
        mail_from: str,
        security: Literal["starttls", "ssl"] = "starttls",
        timeout_seconds: float = 20.0,
    ) -> None:
        pairs = (("SMTP_HOST", host), ("SMTP_USER", user), ("SMTP_PASSWORD", password), ("MAIL_FROM", mail_from))
        missing = [name for name, value in pairs if not value]
        if missing:
            raise SmtpConfigError(f"NOTIFIER=smtp needs {', '.join(missing)}")
        if port == 25:
            raise SmtpConfigError("port 25 is blocked on Google Cloud; use 587 or 465")
        self.host, self.port, self.user, self.mail_from = host, port, user, mail_from
        self._password = password
        self.security = security
        self.timeout_seconds = timeout_seconds

    def build(self, message: Message) -> EmailMessage:
        email = EmailMessage()
        email["From"] = self.mail_from
        email["To"] = message.to
        email["Subject"] = message.subject
        email["Date"] = formatdate(localtime=False)
        email["Message-ID"] = make_msgid(domain=self.mail_from.rsplit("@", 1)[-1].strip(">"))
        email.set_content(message.body)
        if message.html:
            email.add_alternative(message.html, subtype="html")
        return email

    @contextmanager
    def _session(self) -> Iterator[smtplib.SMTP]:
        """A connection with TLS (verified certificate) and a successful login."""
        context = ssl.create_default_context()
        if self.security == "ssl":
            with smtplib.SMTP_SSL(self.host, self.port, timeout=self.timeout_seconds, context=context) as smtp:
                smtp.login(self.user, self._password)
                yield smtp
            return
        with smtplib.SMTP(self.host, self.port, timeout=self.timeout_seconds) as smtp:
            smtp.ehlo()
            if not smtp.has_extn("starttls"):
                raise SmtpConfigError("the SMTP server does not offer STARTTLS; refusing to send")
            smtp.starttls(context=context)
            smtp.ehlo()
            smtp.login(self.user, self._password)
            yield smtp

    def verify(self) -> None:
        """Connects, starts TLS and logs in, then disconnects without sending anything (mail-test --check)."""
        with self._session():
            pass

    def send(self, message: Message) -> None:
        email = self.build(message)
        with self._session() as smtp:
            smtp.send_message(email)
