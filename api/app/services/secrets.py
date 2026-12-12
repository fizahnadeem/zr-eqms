"""Operator commands for encrypted secrets (O-7, AUTH-3): encrypt what is still plain, rotate the key, and check
that every stored secret decrypts (also after a restore, deploy/vm/backup/test-restore.sh).

Runs as the schema owner (the migrate container), outside row-level security. Results and logs hold counts only,
never a value. Each encrypted column is listed once in ENCRYPTED_COLUMNS, with the purpose and the row id its
associated data is bound to.
"""

from dataclasses import dataclass, field

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.encryption import Keyring, SecretUnreadable, is_encrypted


@dataclass(frozen=True)
class EncryptedColumn:
    table: str
    column: str
    key_column: str  # the primary key used to update the row
    bound_to: str  # the column whose value goes into the associated data
    purpose: str
    # Values written before encryption existed may be plain (platform_admins.totp_secret before migration 0014).
    may_be_plain: bool = False


ENCRYPTED_COLUMNS: tuple[EncryptedColumn, ...] = (
    EncryptedColumn("platform_admins", "totp_secret", "id", "id", "totp", may_be_plain=True),
    EncryptedColumn("sso_configs", "client_secret_enc", "id", "university_id", "sso"),
    EncryptedColumn("moodle_connections", "token_enc", "university_id", "university_id", "moodle"),
)


@dataclass
class SecretsReport:
    values: int = 0
    readable: int = 0
    unreadable: int = 0
    plain: int = 0
    rewritten: int = 0
    per_table: dict[str, int] = field(default_factory=dict)

    @property
    def ok(self) -> bool:
        return self.unreadable == 0 and self.plain == 0

    def as_dict(self) -> dict[str, object]:
        return {
            "values": self.values,
            "readable": self.readable,
            "unreadable": self.unreadable,
            "plain": self.plain,
            "rewritten": self.rewritten,
            "perTable": self.per_table,
        }


async def _rows(session: AsyncSession, column: EncryptedColumn) -> list[tuple[str, str, str]]:
    result = await session.execute(
        text(
            f"SELECT {column.key_column}::text, {column.bound_to}::text, {column.column} "  # noqa: S608 - constant names
            f"FROM {column.table} WHERE {column.column} IS NOT NULL AND {column.column} <> ''"
        )
    )
    return [(row[0], row[1], row[2]) for row in result]


async def _write(session: AsyncSession, column: EncryptedColumn, key: str, value: str) -> None:
    await session.execute(
        text(f"UPDATE {column.table} SET {column.column} = :v WHERE {column.key_column}::text = :k"),  # noqa: S608
        {"v": value, "k": key},
    )


async def check(session: AsyncSession, ring: Keyring) -> SecretsReport:
    """Every stored secret decrypts with the configured keys, and none is still plain."""
    report = SecretsReport()
    for column in ENCRYPTED_COLUMNS:
        rows = await _rows(session, column)
        report.per_table[f"{column.table}.{column.column}"] = len(rows)
        for _key, bound, value in rows:
            report.values += 1
            if not is_encrypted(value):
                report.plain += 1
                continue
            try:
                ring.decrypt(value, column.purpose, bound)
                report.readable += 1
            except SecretUnreadable:
                report.unreadable += 1
    return report


async def rotate(session: AsyncSession, ring: Keyring) -> SecretsReport:
    """Re-encrypt every value not made with the current key, and encrypt values still plain. One transaction:
    if any value cannot be read, nothing is written."""
    report = SecretsReport()
    pending: list[tuple[EncryptedColumn, str, str]] = []
    for column in ENCRYPTED_COLUMNS:
        rows = await _rows(session, column)
        report.per_table[f"{column.table}.{column.column}"] = len(rows)
        for key, bound, value in rows:
            report.values += 1
            if not is_encrypted(value):
                if not column.may_be_plain:
                    report.unreadable += 1
                    continue
                report.plain += 1
                pending.append((column, key, ring.encrypt(value, column.purpose, bound)))
                continue
            try:
                plaintext = ring.decrypt(value, column.purpose, bound)
            except SecretUnreadable:
                report.unreadable += 1
                continue
            report.readable += 1
            if ring.needs_rotation(value):
                pending.append((column, key, ring.encrypt(plaintext, column.purpose, bound)))
    if report.unreadable:
        return report
    for column, key, value in pending:
        await _write(session, column, key, value)
    report.rewritten = len(pending)
    return report
