# Questions for the legal and residency review

A starting list for the university's lawyer and zircomium's, written by the development team. It is not legal
advice: it describes what the software does, so the lawyers can decide what is allowed.

## Where data goes

| Data | Where it is held or processed | Settings |
|---|---|---|
| Database (users, evidence records, outcomes, marks, surveys, audit log) | Postgres on the VM | VM region chosen at deploy time |
| Evidence files | VM disk | same |
| Backups, encrypted | VM disk, kept 3 days (`BACKUP_RETENTION_DAYS`, at most 7) | same; off-site copies only if the operator adds them |
| Text sent to AI | Vertex AI (Gemini) in the Google Cloud project, after identifiers are removed by the worker | `GCP_LOCATION`, `VERTEX_MODEL_*` |
| Sign-in links, reminders, invitations | The SMTP provider | `SMTP_*` |
| Survey answers | Postgres; anonymous by design (no account, no IP stored) | — |
| Single sign-on (Enterprise, only if the university switches it on) | The university's own identity provider sends EQMS a signed token at each sign-in. EQMS keeps only the provider's stable ID for the person (`users.sso_subject`); the email in the token is used only to find the invitation, and nothing else from it is stored. The university's client secret is held encrypted. | Super Admin console, per university |

## Questions

1. **Residency.** May the university's records be held in the chosen VM region, and processed by Vertex AI in
   `GCP_LOCATION`? Does any category (student marks, staff records) need to stay in the country?
2. **Subprocessors.** Google Cloud (hosting, Vertex AI) and the email provider: are their standard terms enough,
   or does the university need its own agreement with them? Is AI training on submitted data excluded under the
   terms in force?
3. **Lawful basis and notice.** On what basis does the university process staff and student data in EQMS, and
   what must it tell them (a privacy notice in English and Arabic)?
4. **Retention.** How long must evidence, marks and audit entries be kept, and when must they be deleted? EQMS
   deletes only on request: a person deletes their own data (Settings, Privacy and data, `POST /v1/me/deletion`),
   staff delete single evidence documents, and the operator deletes a whole university with
   `delete-university`. Nothing is deleted automatically by a date: when a person's or a university's access
   ends, they can no longer sign in, but their data stays until one of those deletions; an evidence document's
   expiry date only triggers a reminder. Backups are kept 3 days, so deleted data leaves every backup within
   3 days (`BACKUP_RETENTION_DAYS`; 7 days is only the upper limit the configuration allows). If the law requires
   deletion after a fixed period, the operator must run it; EQMS has no automatic retention rule yet.
5. **Rights requests.** Access and erasure: EQMS offers erasure on request (`POST /v1/me/deletion`), and administrators can export records (Administration, Exports); there is no self-service personal export yet. Who at the
   university answers requests, and within what time?
6. **Breach notice.** Whom must zircomium tell, and how fast, if data is exposed? Who tells the regulator and
   the people affected?
7. **External reviewers.** Accreditation reviewers from outside the university get time-limited, read-mostly
   access. Does their access need its own confidentiality terms?
8. **End of pilot.** What happens to the data when the pilot ends: deletion (`delete-university`), or an export
   handed to the university first?
9. **AI use.** Must people be told that AI suggests labels and verdicts? EQMS shows AI output as suggestions that
   a person accepts or rejects, and never decides alone.
10. **Names in meeting minutes.** Committee minutes are free text. "Delete my data" replaces a person's name in
    every structured field (members, owners, who approved or recorded), but not in names typed into the minutes,
    and approved minutes are final. The editor asks writers not to enter personal data beyond attendee names. Is
    that enough, or must erasure also reach minutes text (for example by redacting on request through the
    operator)?
11. **Public transparency page.** A university can publish approved policies, committees (with the chair's title,
    no names) and a contact email at `/transparency/{slug}`. Is a university-chosen office address on a public
    page acceptable, and does publishing need any notice?
12. **Identity-provider data (single sign-on).** If a university switches on single sign-on, its identity
    provider (for example Microsoft Entra ID or Google Workspace) sends EQMS a name, an email and a stable ID each
    time someone signs in. EQMS stores only the stable ID, uses the email once to find the person's invitation, and
    discards the rest. Does the university's agreement with its provider allow sharing these claims with
    zircomium? Does the data-processing agreement need to name the provider, or say that EQMS receives these
    claims? Someone removed from the university's directory keeps EQMS access for up to 8 hours unless an
    administrator suspends them in EQMS. Is that acceptable to the university?
