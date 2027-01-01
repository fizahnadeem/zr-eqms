# Deploying the EQMS on a Google Cloud VM, with Gemini

A step-by-step guide for the owner. Follow it from top to bottom the first time. It takes about two hours, most of it waiting for builds and DNS.

What you will end up with:
- one VM in Doha (`me-central1`) running the whole EQMS in Docker
- HTTPS on your own address, with a free certificate that renews itself
- sign-in emails sent through your Spacemail mailbox
- the AI features running on Gemini in Vertex AI
- nightly encrypted backups, a weekly restore test, monitoring and daily reminders

This guide is for a VM that runs the EQMS **on its own** (`EQMS_MODE=standalone`). If you put it on the existing `zr-demo` VM next to the HR agent, follow [OPERATIONS.md section 1](../deploy/vm/OPERATIONS.md) for steps 9 to 11 instead.

> **About "API keys for Gemini".** On a Google Cloud VM you do not need an API key, and the EQMS will not use one. The VM gets its own identity (a *service account*), and Google signs every Gemini call with it automatically. There is nothing to copy, paste, leak or rotate. You only give that service account permission to use Vertex AI (step 4). If you would rather use your Groq keys instead, see [Appendix A](#appendix-a-using-groq-keys-instead-of-gemini).

---

## 0. Before you start

Have these ready:

| You need | Why |
|---|---|
| A Google account with a billing account (your trial credit is fine) | The VM and Gemini are paid services. |
| A web address for the app, for example `eqms.zircomium.com`, and access to its DNS at Spaceship | Users open this address. The HTTPS certificate is issued for it. |
| Your Spacemail SMTP details: host, username, password, sending address | Sign-in links are sent by email. |
| A password manager | Five secrets created below must be kept off the VM as well. |
| `phase-11` merged into `main` on GitHub, and a release tag on `main`, for example `v1.0.0` | The VM installs a tagged version. On GitHub: **Releases › Draft a new release › Choose a tag › type `v1.0.0` › Create new tag on main › Publish release**. |

**Cost:** about $40 a month for the VM, disk and address, plus Gemini usage (a few dollars a month for a demo). Your trial credit expires 90 days after you activated it, whatever is left.

All `gcloud` commands below run in **Cloud Shell**: open [console.cloud.google.com](https://console.cloud.google.com), then click the terminal icon (**Activate Cloud Shell**) at the top right. Nothing needs installing on your PC.

Replace these placeholders everywhere:

| Placeholder | Example |
|---|---|
| `PROJECT_ID` | `zircomium-demo` |
| `eqms.example.com` | your app address |
| `you@example.com` | your own email address |

---

## 1. Create the project and a budget alert

1. Console › project picker (top left) › **New project**. Name it `zircomium-demo`. Note the **Project ID** shown under the name: that is `PROJECT_ID`.
2. **Billing › Link a billing account** to the project.
3. **Billing › Budgets & alerts › Create budget**: scope this project, amount `$60` a month, alerts at 50%, 90% and 100%. A budget only emails you; it does not stop spending.

In Cloud Shell, point `gcloud` at the project:

```sh
gcloud config set project PROJECT_ID
```

## 2. Turn on the APIs

```sh
gcloud services enable compute.googleapis.com aiplatform.googleapis.com
```

This takes a minute.

## 3. Choose the Gemini models

1. Console › **Vertex AI › Model Garden**. Filter by **Gemini**.
2. Note the IDs of the newest models marked **Generally available** (not "Preview"). You need:
   - a **Flash** model for reading documents and for verdicts, for example `gemini-…-flash`
   - an **embedding** model that can give 768 dimensions, for example `gemini-embedding-001` or `text-embedding-005`
3. On each model's page, check **Regions**. If `me-central1` (Doha) is listed, use it. If not, use `global`. The global endpoint may process data outside the Gulf, which is fine for the synthetic demo but must be reviewed before real data.

Write down the three model IDs and the location. You need them in step 10.

## 4. Create the VM's identity and give it Gemini access

```sh
gcloud iam service-accounts create eqms-vm --display-name="EQMS VM"

gcloud projects add-iam-policy-binding PROJECT_ID \
  --member="serviceAccount:eqms-vm@PROJECT_ID.iam.gserviceaccount.com" \
  --role="roles/aiplatform.user"
```

`roles/aiplatform.user` lets the VM call Vertex AI and nothing else in your account. No key file is created, and none should be.

## 5. Keep Google from storing prompts

Vertex AI does not log prompts and answers unless you turn that on; leave it off. It can, however, cache inputs for up to 24 hours. Turn caching off for the project (check the current command in Google's "Vertex AI zero data retention" page, and use the same location as step 3):

```sh
LOCATION=me-central1   # or the location you chose in step 3
curl -s -X PATCH \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H "Content-Type: application/json" \
  "https://${LOCATION}-aiplatform.googleapis.com/v1/projects/PROJECT_ID/cacheConfig" \
  -d '{"name":"projects/PROJECT_ID/cacheConfig","disableCache":true}'
```

The answer should mention the operation and `disableCache`. For the `global` location the address is `https://aiplatform.googleapis.com/...`.

## 6. Reserve a fixed address

```sh
gcloud compute addresses create eqms-ip --region=me-central1
gcloud compute addresses describe eqms-ip --region=me-central1 --format="value(address)"
```

Write down the IP address it prints.

## 7. Create the VM

```sh
gcloud compute instances create eqms-vm \
  --zone=me-central1-a \
  --machine-type=e2-medium \
  --image-family=debian-12 --image-project=debian-cloud \
  --boot-disk-size=40GB --boot-disk-type=pd-balanced \
  --address=eqms-ip \
  --service-account=eqms-vm@PROJECT_ID.iam.gserviceaccount.com \
  --scopes=cloud-platform \
  --tags=http-server,https-server \
  --shielded-secure-boot --shielded-vtpm --shielded-integrity-monitoring
```

Notes:
- `--scopes=cloud-platform` is required. Without it, Gemini calls fail with "insufficient authentication scopes", even with the role from step 4.
- e2-medium has 2 vCPUs and 4 GB of memory, enough for the demo. The containers' limits add up to under 3 GB.

Open ports 80 and 443 to the internet. The rules may already exist in a new project; "already exists" is fine:

```sh
gcloud compute firewall-rules create default-allow-http  --allow=tcp:80  --target-tags=http-server
gcloud compute firewall-rules create default-allow-https --allow=tcp:443 --target-tags=https-server
```

Close what a new project leaves open. Its default network allows Windows Remote Desktop (port 3389) and SSH (port 22) from the whole internet. Delete the first. Limit SSH to Google's own range, which the console's **SSH** button and `gcloud compute ssh --tunnel-through-iap` use:

```sh
gcloud compute firewall-rules delete default-allow-rdp --quiet
gcloud compute firewall-rules update default-allow-ssh --source-ranges=35.235.240.0/20
gcloud compute firewall-rules list --format="table(name,sourceRanges.list(),allowed[].map().firewall_rule().list())"
```

The list should show only:
- `default-allow-http` (tcp:80 from anywhere)
- `default-allow-https` (tcp:443 from anywhere)
- `default-allow-ssh` (tcp:22 from `35.235.240.0/20` only)
- `default-allow-icmp` (ping)
- `default-allow-internal` (traffic inside the network)

The database and the app's internals are never reachable from outside: only Caddy publishes ports (step 12 checks this).

## 8. Point your address at the VM

At Spaceship: **Domains › your domain › DNS › Add record**:
- Type `A`
- Host: the first part of the address (`eqms` for `eqms.example.com`)
- Value: the IP from step 6
- TTL: 5 minutes, or the lowest offered

Check it from Cloud Shell. It can take a few minutes:

```sh
dig +short eqms.example.com
```

It must print the IP from step 6 **before** you start the app in step 12. Otherwise the HTTPS certificate cannot be issued.

## 9. Prepare the server

Connect: Console › **Compute Engine › VM instances** › `eqms-vm` › **SSH**. A terminal opens in the browser. Every command from here on runs on the VM.

Install Docker, git and security updates:

```sh
sudo apt-get update && sudo apt-get -y upgrade
sudo apt-get install -y ca-certificates curl git openssl unattended-upgrades
sudo dpkg-reconfigure -f noninteractive unattended-upgrades   # OS security fixes install themselves

# Docker from Docker's own repository
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo docker run --rm hello-world
```

The last line should print "Hello from Docker!".

Add 4 GB of swap. Building the web app needs more memory than the VM has, for a few minutes:

```sh
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

From here on, work as root. The settings file is readable by root only:

```sh
sudo -i
```

## 10. Get the code

The repository is private, so the VM gets its own read-only key for it.

```sh
ssh-keygen -t ed25519 -N "" -f /root/.ssh/eqms_deploy -C "eqms-vm deploy key"
cat /root/.ssh/eqms_deploy.pub
```

Copy the line it prints. On GitHub: **zr-eqms › Settings › Deploy keys › Add deploy key**. Title `eqms-vm`, paste the line, leave **Allow write access** unticked, then **Add key**.

Back on the VM:

```sh
cat >> /root/.ssh/config <<'EOF'
Host github.com
  IdentityFile /root/.ssh/eqms_deploy
  IdentitiesOnly yes
EOF
ssh-keyscan github.com >> /root/.ssh/known_hosts

mkdir -p /srv/zr/agents
git clone git@github.com:fizahnadeem/zr-eqms.git /srv/zr/agents/eqms
cd /srv/zr/agents/eqms
git -c advice.detachedHead=false checkout v1.0.0    # the tag you created in step 0
```

## 11. Write the settings file

Create `.env` from the example and fill every password with a fresh random value. Nothing is printed:

```sh
cd /srv/zr/agents/eqms/deploy/vm
umask 077
cp .env.example .env
for name in PROXY_SECRET POSTGRES_PASSWORD EQMS_OWNER_PASSWORD EQMS_APP_PASSWORD EQMS_WORKER_PASSWORD EQMS_AUTH_PASSWORD; do
  sed -i "s|^$name=.*|$name=$(openssl rand -hex 24)|" .env
done
sed -i "s|^SECRET_ENCRYPTION_KEY=.*|SECRET_ENCRYPTION_KEY=$(openssl rand -base64 32)|" .env
chmod 600 .env
```

Open the file:

```sh
nano .env
```

Change these lines. Use the arrow keys to move; **Ctrl+O**, **Enter** saves; **Ctrl+X** exits.

```ini
EQMS_HOST=eqms.example.com
PUBLIC_URL=https://eqms.example.com
HTTP_PORT=80
HTTPS_PORT=443
CADDY_BIND_ADDRESS=0.0.0.0
AUTH_REQUIRED=true
DEV_SIGN_IN=false
REAL_DATA_ALLOWED=false
EQMS_MODE=standalone

# Email (Spacemail)
NOTIFIER=smtp
SMTP_HOST=<Spacemail SMTP host>
SMTP_PORT=587
SMTP_SECURITY=starttls
SMTP_USER=<mailbox username>
SMTP_PASSWORD=<mailbox password>
MAIL_FROM=<the same mailbox address>
ALERT_EMAIL=you@example.com

# Gemini on Vertex AI (step 3)
LLM_PROVIDER=gemini
GCP_PROJECT_ID=PROJECT_ID
GCP_LOCATION=me-central1
VERTEX_MODEL_EXTRACT=<Flash model ID>
VERTEX_MODEL_EVALUATE=<Flash model ID>
VERTEX_MODEL_EMBED=<embedding model ID>
```

Leave every `GROQ_*` line empty.

`CADDY_BIND_ADDRESS=0.0.0.0` makes Caddy answer the internet. Without it Caddy listens on 127.0.0.1 only (the default, which keeps a laptop's stack off the local network), and `scripts/release.sh` and `scripts/rollback.sh` stop with a message. Keep `DEV_SIGN_IN=false`: the API refuses to start with it on any bind other than 127.0.0.1.

**Save the secrets to your password manager now:**

```sh
grep -E '^(SECRET_ENCRYPTION_KEY|POSTGRES_PASSWORD|EQMS_OWNER_PASSWORD|SMTP_PASSWORD)=' .env
```

Copy those four values into a password-manager entry called "EQMS VM". Then clear the screen with `clear`. Above all, `SECRET_ENCRYPTION_KEY`: it is never in backups, and without it the single sign-on settings must be entered again.

## 12. Build and start

Build the five images. This takes 10 to 20 minutes the first time:

```sh
cd /srv/zr/agents/eqms/deploy/vm
docker build --pull --target runtime -t eqms-api:local ../../api
docker build --pull --target runtime -t eqms-worker:local ../../worker
docker build --pull -t eqms-web:local ../../frontend
docker build --pull -t eqms-caddy:local images/caddy
docker build --pull -t eqms-db:local images/db
docker compose up -d --no-build
```

The first start creates the database, runs the migrations and loads the regulator catalogue and demo universities. After about a minute:

```sh
docker compose ps
curl -s https://eqms.example.com/api/health
```

All containers should be `Up`, the database, web and api `healthy`, and the health check should answer:

`{"status":"ok","web":"ok","api":"ok","database":"ok"}`

Check that nothing but SSH and Caddy listens on the VM, and that the database is not reachable:

```sh
ss -tlnp | awk 'NR==1 || /LISTEN/'     # only :22 (sshd) and :80, :443 (docker-proxy for Caddy)
docker compose ps --format "{{.Service}}: {{.Ports}}"   # only caddy shows ports
```

From Cloud Shell (outside the VM), `nc -zv -w3 <VM IP> 5432` must fail.

If `curl` fails with a certificate error, wait a minute (Caddy is getting the certificate) and check step 8. `docker compose logs caddy | tail -20` shows what it is doing.

## 13. Check email, then create your accounts

Test email without printing any secret. The first command connects to Spacemail, starts TLS and logs in, then disconnects without sending (it prints `connection ok`). The second sends a real test message:

```sh
docker compose exec api python -m app.cli mail-test --check
docker compose exec api python -m app.cli mail-test --to you@example.com
```

The message must reach your inbox, not spam. If it lands in spam, check SPF, DKIM and DMARC for the sending domain (the HR agent's `deploy/vm/EMAIL.md` has the checklist).

Create your own account in the demo university:

```sh
docker compose run --rm --no-deps migrate python -m app.cli add-user you@example.com "Your Name" qaDirector --university demo
```

Open `https://eqms.example.com`, enter your email, and sign in from the link in your inbox. Only invited addresses get a link. Any other address sees the same "Check your email" message but nothing is sent, so nobody can probe who has an account. The link lasts 15 minutes and works once. Invite everyone else from **Administration › Users**.

Create your Super Admin account for the zircomium console. Do this in a terminal nobody is watching. It prints an authenticator key **once**:

```sh
docker compose run --rm --no-deps migrate python -m app.cli add-platform-admin you@example.com "Your Name"
```

Add the key to an authenticator app (Google Authenticator, Microsoft Authenticator or 1Password) at once, then `clear` the screen. Sign in at `https://eqms.example.com/platform/sign-in`: email link, then the 6-digit code.

## 14. Check the AI

Check that the worker can reach Gemini:

```sh
docker compose logs worker | tail -20
```

There should be no "credentials" or "permission" errors.

In the app:
1. **Evidence › Upload**: upload `samples/evidence/en-policy.pdf`, then `samples/evidence/ar-minutes.pdf` (download them from GitHub to your PC).
2. Wait until both show **Ready**, then accept the suggested tags.
3. **Accreditation › HEC › Evaluate all criteria with AI**.
4. Open a criterion. Every quote must show **"Quote verified in the source"**.
5. **Dashboard › Write an AI digest** and the **AI assistant** should both answer.

Then run the evaluation set. It measures accuracy, speed and cost, and its Arabic rows must be checked separately:

```sh
docker compose exec worker python -m worker.evalset.run --provider gemini --parallel 10 --out /tmp/report.md
docker compose exec worker cat /tmp/report.md
```

Token use is recorded per university (API `GET /api/v1/ai/usage`), and the report above shows cost per criterion. For real spending, watch **Billing › Reports** (filter on Vertex AI) for the first few days.

## 15. Backups, restore test, monitoring and reminders

```sh
umask 077; mkdir -p /srv/zr/backups
[ -s /srv/zr/backups/.backup-password ] || openssl rand -base64 48 > /srv/zr/backups/.backup-password
cat /srv/zr/backups/.backup-password    # copy into the password manager entry, then: clear

cp /srv/zr/agents/eqms/deploy/vm/systemd/eqms-*.service /srv/zr/agents/eqms/deploy/vm/systemd/eqms-*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now eqms-backup.timer eqms-restore-test.timer eqms-monitor.timer eqms-reminders.timer

systemctl start eqms-backup.service && journalctl -u eqms-backup.service -n 3 --no-pager
bash /srv/zr/agents/eqms/deploy/vm/backup/test-restore.sh
bash /srv/zr/agents/eqms/deploy/vm/monitor/monitor.sh --test
```

Expected:
- `backup ok: eqms-<date>.tar.enc …`
- `PASS: eqms-<date>.tar.enc restores cleanly`
- a test alert email arrives at `ALERT_EMAIL`

From now on:
- backups run nightly at 02:45 and are kept for 3 days
- the restore test runs every Sunday at 05:00
- monitoring runs every 5 minutes
- reminders go out daily at 07:00

**Hardening drill, once now.** This proves a real restore works with the locked-down containers. Do it in a quiet hour; the app stops for about a minute:

```sh
cd /srv/zr/agents/eqms/deploy/vm
bash backup/backup.sh
bash backup/restore.sh "$(ls -t /srv/zr/backups/eqms/*.tar.enc | head -1)"   # type RESTORE when asked
docker compose ps && curl -s https://eqms.example.com/api/health
```

## 16. Acceptance

```sh
cd /srv/zr/agents/eqms/deploy/vm
ACCEPTANCE_EMAIL=you@example.com bash scripts/acceptance.sh
```

Every row should say `PASS`. Two items are partly manual (OPERATIONS.md section 8). The quote check you already did in step 14. For the email item, confirm the test message arrived.

The deployment is done. Note the date and the tag in your records.

---

## Keeping it running

What to do when something breaks (bad release, lost data, lost VM, leaked secret): [RECOVERY_PLAN.md](RECOVERY_PLAN.md). Print it and keep it with the secrets listed there.

**Monthly, even without code changes: release a new tag.** This is how operating-system security fixes reach the VM.
1. On GitHub, create the next tag on `main`, for example `v1.0.1`.
2. On the VM, as root:

   ```sh
   cd /srv/zr/agents/eqms/deploy/vm && bash scripts/release.sh v1.0.1
   ```

   It takes a backup, builds from the newest base images, migrates, starts and waits until healthy.

**If a release goes wrong:**

```sh
bash scripts/rollback.sh             # back to the previous images
bash scripts/rollback.sh --restore   # also restores the backup taken before the release (if it ran a migration)
```

**Other routine tasks:**

| Task | Command or place |
|---|---|
| Is everything healthy? | `journalctl -u eqms-monitor.service --since today` |
| Container logs (they never contain document text or personal data) | `docker compose logs --tail 50 <api\|worker\|web\|caddy>` |
| Add a user | In the app: **Administration › Users** |
| Add a university, change its plan, write invoices | Super Admin console: `https://eqms.example.com/platform` |
| Rotate the encryption key (yearly) | OPERATIONS.md section 11 |
| Check every encrypted value decrypts | `docker compose run --rm --no-deps migrate python -m app.cli check-secrets` |

**Before any real university data**, everything in [docs/pilot/README.md](pilot/README.md) must be done first:
- an independent penetration test
- the legal and residency review
- an off-VM backup copy
- a Cloud Monitoring uptime check
- a real single sign-on test

Only then may `REAL_DATA_ALLOWED` be set to `true`.

---

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `curl` to the address times out | Firewall rules (step 7) missing, or DNS (step 8) not pointing at the VM yet. Check `dig +short eqms.example.com`. |
| Certificate error in the browser | Caddy could not get a certificate: DNS was wrong when it started, or port 80 is closed. Fix it, then `docker compose restart caddy` and check `docker compose logs caddy`. |
| A container restarts over and over | `docker compose logs <name> --tail 50`. The API's log names any setting that is missing or wrong. |
| `api` will not start: "SECRET_ENCRYPTION_KEY" | It must be exactly 32 bytes in base64. Recreate it as in step 11 (only on a fresh install; see OPERATIONS.md section 11 otherwise). |
| No sign-in email | Run the `mail-test` commands from step 13. Port 25 is blocked on Google Cloud; use 587. Spacemail can be 10 to 15 minutes late. |
| Worker log: "insufficient authentication scopes" | The VM was created without `--scopes=cloud-platform`. Stop the VM, then **Edit › Access scopes › Allow full access to all Cloud APIs**, and start it again. |
| Worker log: "Permission denied" or "403" from Vertex AI | The role from step 4 is missing, or the Vertex AI API is not enabled (step 2). |
| Worker log: "model not found" | A model ID or the location in `.env` is wrong, or that model is not offered in that location (step 3). After fixing `.env`: `docker compose up -d --no-build worker`. |
| Evidence stays "Processing" | `docker compose logs worker --tail 50`. Large scans take a few minutes each; OCR runs 2 at a time. |
| Build stops with "killed" or exit 137 | Out of memory: check the swap from step 9 with `swapon --show`. |
| Disk filling up | `docker system df`, then `docker image prune` removes images no longer used (rollback keeps the previous release's). |

---

## Appendix A: using Groq keys instead of Gemini

The EQMS also runs on Groq with an API key. This is useful if Vertex AI is not set up yet. Know the trade-offs first:
- **Data residency:** document text goes to Groq in the US. Synthetic data only.
- **Free-tier limits:** 1,000 requests a day and 8,000 tokens a minute per key.
- **Search quality:** Groq has no embeddings, so search is keyword-like.

In `.env`:

```ini
LLM_PROVIDER=groq
GROQ_API_KEY=<key1>,<key2>
```

Then `docker compose up -d --no-build worker`. Nothing else changes. To move to Gemini later, set the Gemini lines from step 11, set `LLM_PROVIDER=gemini`, and restart the worker the same way.

## Appendix B: where things are on the VM

| Path | What |
|---|---|
| `/srv/zr/agents/eqms` | The code, at the released tag |
| `/srv/zr/agents/eqms/deploy/vm/.env` | All settings and secrets (root only, mode 600) |
| `/srv/zr/backups/eqms/` | Encrypted backups, 3 days |
| `/srv/zr/backups/.backup-password` | The backup key (also in your password manager) |
| Docker volumes `eqms_db-data`, `eqms_evidence-files` | The database and uploaded files |
| `/etc/systemd/system/eqms-*` | The backup, restore-test, monitor and reminder timers |
