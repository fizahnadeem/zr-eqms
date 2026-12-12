# Recovery plan

What to do when something goes wrong with the EQMS in production. This is for whoever runs the VM. Commands run on the VM as root, from `/srv/zr/agents/eqms/deploy/vm`, unless stated otherwise. Background: [OPERATIONS.md](../deploy/vm/OPERATIONS.md); first install: [DEPLOY_GCP.md](DEPLOY_GCP.md).

## Targets

| | Target | How it is met |
|---|---|---|
| Recovery time (RTO) | back within **4 hours**, at most 24 | Restore from backup: about 5 minutes. Rebuilding a lost VM: about 1 hour following DEPLOY_GCP.md. |
| Data loss (RPO) | at most **24 hours** | Nightly backup at 02:45 UTC, kept 3 days. With the off-VM copy, this holds even if the VM is lost. |
| Proof | every week | `eqms-restore-test.timer` restores the newest backup into a scratch database every Sunday and checks it. Failures alert `ALERT_EMAIL`. |

## What you must keep off the VM

Without these, a lost VM cannot be recovered. Keep them in the password manager entry "EQMS VM" (DEPLOY_GCP.md steps 11 and 15):

| Secret | Needed for | If lost |
|---|---|---|
| Backup password (`/srv/zr/backups/.backup-password`) | Decrypting any backup | **Every backup is unreadable.** Nothing can recover them. |
| `SECRET_ENCRYPTION_KEY` | Reading SSO client secrets, Super Admin authenticator keys and the Moodle token | Re-enter the SSO secrets and the Moodle token; give each Super Admin a new authenticator key (OPERATIONS.md section 11). No university data is lost. |
| The five database passwords and `PROXY_SECRET` | Nothing after a restore: a rebuilt VM gets new ones | Generate new ones (DEPLOY_GCP.md step 11). |
| SMTP password | Sign-in emails | Reset it in Spacemail. |
| Super Admin authenticator (on the phone) | The console | `add-platform-admin <email> "<name>" --reset-code` on the VM. |

## The off-VM backup copy (do this before real data)

Backups sit on the VM's disk. If the VM or its disk is lost, they are lost with it. One bucket in Doha closes this gap. The files are already encrypted with the backup password before they leave the VM. This is a paid resource, but costs a few cents a month at the demo's size.

In Cloud Shell:

```sh
gcloud storage buckets create gs://zircomium-eqms-backups --location=me-central1 \
  --uniform-bucket-level-access --public-access-prevention
cat > /tmp/lifecycle.json <<'EOF'
{"rule": [{"action": {"type": "Delete"}, "condition": {"age": 3}}]}
EOF
gcloud storage buckets update gs://zircomium-eqms-backups --lifecycle-file=/tmp/lifecycle.json
gcloud storage buckets add-iam-policy-binding gs://zircomium-eqms-backups \
  --member="serviceAccount:eqms-vm@PROJECT_ID.iam.gserviceaccount.com" --role="roles/storage.objectAdmin"
```

On the VM, add `BACKUP_GCS_BUCKET=zircomium-eqms-backups` to `.env`, then:

```sh
systemctl start eqms-backup.service && journalctl -u eqms-backup.service -n 4 --no-pager
```

Expected: `backup ok: …` followed by `off-VM copy ok: gs://zircomium-eqms-backups/eqms/…`.

From then on:
- The monitor alerts if the off-VM copy is more than 26 hours old.
- `backup.sh --purge-all`, used for "delete now, backups included", empties the bucket too.
- The lifecycle rule deletes copies after 3 days, the same retention as on the VM (rule 3.2.6).

## Scenarios

### 1. A release broke something

Signs: errors after `release.sh`, the monitor alerting, users reporting problems.

```sh
bash scripts/rollback.sh              # previous images, same data: about 1 minute
bash scripts/rollback.sh --restore    # also restores the backup taken just before the release (if it ran a migration)
```

`--restore` loses whatever was written since the release. Roll back within 3 days; after that the pre-release backup has expired.

### 2. Data deleted or corrupted by mistake

Examples: a whole university deleted, records damaged, a bad import.

1. Note the time it happened. Pick the newest backup from before then:

   ```sh
   ls -l /srv/zr/backups/eqms/
   ```

2. Restore it. The app stops for about a minute, and everything written after that backup is lost:

   ```sh
   bash backup/restore.sh /srv/zr/backups/eqms/eqms-<stamp>.tar.enc   # type RESTORE when asked
   docker compose ps && curl -s https://<EQMS_HOST>/api/health
   ```

3. Tell the affected university what was lost: anything between the backup's time and now.

To recover only part of the data without rolling everyone back, restore into a scratch database instead. Use `backup/test-restore.sh` as the model, then copy the rows across by hand. Ask for help before doing this on live data.

### 3. The VM is lost

Examples: the VM deleted, its disk corrupted, the zone down for a long time.

1. Create a new VM: DEPLOY_GCP.md steps 6 to 12. Reuse the reserved IP if it still exists; then DNS needs no change. Use the same tag as before (see `.release-history` in your notes, or the latest tag on GitHub).
2. Before step 12's `docker compose up`, put back `SECRET_ENCRYPTION_KEY` and the backup password from the password manager:

   ```sh
   umask 077; mkdir -p /srv/zr/backups/eqms
   nano /srv/zr/backups/.backup-password          # paste the backup password
   ```

3. Fetch the newest off-VM copy:

   ```sh
   gcloud storage ls gs://zircomium-eqms-backups/eqms/
   gcloud storage cp gs://zircomium-eqms-backups/eqms/eqms-<stamp>.tar.enc gs://zircomium-eqms-backups/eqms/eqms-<stamp>.sha256 /srv/zr/backups/eqms/
   ```

4. Start the stack (step 12), then restore:

   ```sh
   bash backup/restore.sh /srv/zr/backups/eqms/eqms-<stamp>.tar.enc
   ```

5. Finish DEPLOY_GCP.md steps 13 to 16. Accounts and the Super Admin come back with the database, so skip the `add-user` and `add-platform-admin` commands.

**Without the off-VM copy, the data is gone.** Only a fresh install is possible. Set up the copy before any real data.

### 4. A secret leaked

Examples: `.env` exposed, a password shown on screen in a meeting, someone with access leaves.

| What leaked | Do this |
|---|---|
| SMTP password | Change it in Spacemail, update `SMTP_PASSWORD`, then `docker compose up -d --no-build api`. |
| A database password or `PROXY_SECRET` | Set a new value in `.env`. For a database password, also run `ALTER ROLE <role> PASSWORD '<new>'` in `docker compose exec db psql -U postgres -d eqms`. Then restart the stack. |
| `SECRET_ENCRYPTION_KEY` | Rotate it (OPERATIONS.md section 11), then rotate the SSO client secrets at each university's identity provider. |
| Backup password | Create a new one, take a fresh backup, then delete the old backups (`backup.sh --purge-all`). Older copies made with the old password stay readable to whoever holds it until they expire. |
| A deploy key or SSH access | Remove the key on GitHub (Deploy keys) and in the VM's `~/.ssh/authorized_keys`. Review the console's audit logs. |
| A Super Admin's phone | `add-platform-admin <email> "<name>" --reset-code`, and end their sessions (OPERATIONS.md section 10). |

After any leak, check the audit log in the app and the console's activity page for actions you don't recognise. If personal data may be affected, tell the university at once. Their data-protection contract (part of the legal review in [docs/pilot/README.md](pilot/README.md)) sets the exact notification duties and deadlines.

### 5. A service outside the VM is down

| Down | Effect | Do this |
|---|---|---|
| Spacemail | No sign-in links, invitations or alerts. People already signed in carry on. | Wait, or switch to another SMTP provider: only the `SMTP_*` values change. |
| Gemini / Vertex AI | Evidence analysis and AI evaluation fail with a clear error. Everything else works. | Wait. To keep the AI working meanwhile, switch to `LLM_PROVIDER=groq` (synthetic data only) and restart the worker. |
| Let's Encrypt | Nothing, until the certificate is close to expiry (Caddy renews 30 days early). | Check `docker compose logs caddy`. |
| A university's Moodle | That university's nightly sync fails and is recorded. Marks already imported stay. | Nothing on our side. Tell the university. |

### 6. The disk is full, or memory is short

The monitor alerts at 85% disk or 10% free memory.

```sh
df -h /; docker system df
docker image prune -f      # keeps the images the current and previous release use
journalctl --vacuum-time=14d
```

If the database itself is growing, enlarge the disk in the console (**Compute Engine › Disks › Edit**), then restart the VM in a quiet hour: Google's Debian image grows the file system at boot. Check with `df -h /`.

## After any recovery

1. `bash scripts/acceptance.sh` must show every row `PASS`.
2. `bash backup/test-restore.sh` must PASS with a fresh backup.
3. Write down what happened, when, what was lost and what you changed, and keep it with the pilot records.
