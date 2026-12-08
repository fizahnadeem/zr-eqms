# Written approval for real data

The university's authorised person signs this form before the university's workspace holds real records. The
signed copy stays with zircomium and the university. The operator records its contents with
`approve-real-data` (see [README.md](README.md)), which is what turns the workspace's "Synthetic data only"
banner off.

---

**University:** ____________________________  **Workspace (slug):** ____________________

**Installation (public address):** https://____________________________

We confirm that, for the workspace above:

1. A data-processing agreement between the university and zircomium is signed.
   Reference: ____________________
2. A legal and residency review covers where the data is held and processed: the server and its backups, the
   AI provider and its region, and the email provider. It found no obstacle, or its conditions are met.
   Reference: ____________________
3. A security review of this installation is done and its open findings are accepted or fixed.
   Reference: ____________________
4. People, including a reader fluent in Arabic, checked a sample of the AI labels and verdicts, and we accept
   the result.
   Reference: ____________________
5. Deletion and access expiry were shown to work on this installation.
6. Only the people and data the university decides will be added, and external reviewers are given
   time-limited access.

The university may withdraw this approval at any time by telling zircomium in writing. The workspace then
returns to synthetic data only.

**Name:** ____________________________  **Role:** ____________________________

**Signature:** ________________________  **Date:** ____________________

Conditions or notes: ______________________________________________________________

---

## Recording it (operator)

Write the form's contents to a JSON file on the VM. Do not commit it: it holds a person's name.

```json
{
  "approvedBy": "Name as signed",
  "approverRole": "Role, university",
  "approvedOn": "2027-01-15",
  "agreementRef": "DPA reference",
  "legalReviewRef": "Legal and residency review reference",
  "securityReviewRef": "docs/security/security-review-2026-12.md + pentest reference",
  "labelCheckRef": "AI label check reference",
  "notes": "Conditions, if any"
}
```

Then run `approve-real-data <slug> <file>` and check that `pilot-status <slug>` shows `"dataMode": "real"`.
Delete the JSON file from the VM afterwards. The approval is kept in the database, and the audit log holds only
the references, not the name.
