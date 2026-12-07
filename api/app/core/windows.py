"""Time windows used to flag records as due, expiring or overdue. One place, so a change is one edit here and in
its mirror (frontend/lib/constants.ts). The server computes every state; the frontend only shows it.
"""

# Evidence counts as "expiring" this many days before its expiry date (EVD-1; the reminder email uses the same).
EVIDENCE_EXPIRY_WINDOW_DAYS = 30
