"""Time windows used to flag records as due, expiring or overdue. One place, so a change is one edit here and in
its mirror (frontend/lib/constants.ts). The server computes every state; the frontend only shows it.
"""

# Evidence counts as "expiring" this many days before its expiry date (EVD-1; the reminder email uses the same).
EVIDENCE_EXPIRY_WINDOW_DAYS = 30

# Governance and vendors (GOV-1, owner decision phase 10).
# A policy's approved version is "review due" this many days before its review date, "overdue" after it.
POLICY_REVIEW_WINDOW_DAYS = 60
# Completed due diligence on a vendor counts as expired this many months after it was completed.
DUE_DILIGENCE_VALID_MONTHS = 12
# A vendor's contract is flagged as ending this many days before its end date.
CONTRACT_WARNING_DAYS = 90
