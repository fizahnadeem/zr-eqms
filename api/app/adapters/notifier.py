"""Notifier port, the development outbox and the test notifier (from the recruitment-screening agent).

Message bodies carry sign-in links, so they are never written to the application log (rule 3.2.4).
"""

import json
import logging
import threading
import time
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path

logger = logging.getLogger("eqms.api.email")


@dataclass(frozen=True)
class Message:
    to: str
    subject: str
    body: str
    kind: str  # "login_link", "invitation", "deletion_confirmed" or "alert"
    html: str | None = None


class Notifier(ABC):
    @abstractmethod
    def send(self, message: Message) -> None: ...


def deliver(notifier: Notifier, message: Message) -> None:
    """Runs after the response has gone out, so allowed and unknown addresses answer equally fast.

    Logs the kind and outcome only; a failure is logged, never raised (there is no caller left to tell).
    """
    started = time.monotonic()
    outcome = "handed_off"
    try:
        notifier.send(message)
    except Exception as exc:
        outcome = f"failed:{type(exc).__name__}"
    fields = {"kind": message.kind, "outcome": outcome, "elapsed_ms": round((time.monotonic() - started) * 1000)}
    (logger.info if outcome == "handed_off" else logger.warning)("email_delivery", extra=fields)


class OutboxNotifier(Notifier):
    """Development only: appends each message as one JSON line to a local file."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()

    def send(self, message: Message) -> None:
        record = {"sent_at": datetime.now(UTC).isoformat(timespec="seconds"), **asdict(message)}
        with self._lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(record, ensure_ascii=False) + "\n")


class MemoryNotifier(Notifier):
    """Tests: keeps messages in memory."""

    def __init__(self) -> None:
        self.messages: list[Message] = []

    def send(self, message: Message) -> None:
        self.messages.append(message)
