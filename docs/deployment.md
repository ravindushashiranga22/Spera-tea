# Deployment

> Free hosted alternative: web on Vercel, API on Render, database on Atlas M0. See
> [deploy-vercel-render.md](deploy-vercel-render.md).

Production runs on **one Linux server with Docker Compose** and **MongoDB Atlas** ([ADR-008](adr/ADR-008-deployment-and-pq-tls.md)).

```
browser ──HTTPS (TLS 1.3, X25519MLKEM768)──► Caddy :443 ──► web :3000   (pages)
                                               ├────────► api :4000   (/api/*, /socket.io WebSocket)
                                               └ :80 redirects to HTTPS
api ──TLS──► MongoDB Atlas (replica set)
```

## Cost

Everything in this setup can run **without any paid subscription**:

| Part | Free option | Paid upgrade (optional) |
|---|---|---|
| Docker on the server | Docker Engine on Linux (open source, free for any use) | – |
| Docker Desktop (only on a Windows/Mac PC for testing) | free for personal use, education and small businesses (< 250 staff and < US$10 m revenue) | subscription for larger companies |
| Reverse proxy, certificates | Caddy (open source) + Let's Encrypt (free) | – |
| Database | MongoDB Atlas **M0 free cluster** (512 MB: years of office data), backups by `deploy/backup.sh` | M10+ for Atlas Cloud Backup and point-in-time restore |
| Server | an existing office PC or server running Ubuntu, or a cloud provider's always-free VM | a small paid VM |
| Domain name | intranet-only name with Caddy's internal CA (§1) | a public domain (about US$10 a year) for a Let's Encrypt certificate |
| CI/CD | GitHub Actions: free for public repositories; 2 000 minutes/month on private ones | – |
| Image registry | not needed: `deploy.sh` builds on the server | GHCR (free for public images; 500 MB for private) |

Files: `apps/api/Dockerfile`, `apps/web/Dockerfile`, and in `deploy/`: `compose.yaml`, `Caddyfile`,
`.env.example`, `deploy.sh`, `backup.sh`, `restore.sh`, `smoke-test.sh`.

## 1. Server

- Linux x86-64 (e.g. Ubuntu 24.04 LTS), 2 vCPU, 4 GB RAM, 20 GB disk is ample for a few hundred users.
- Docker Engine with the Compose v2 plugin. Automatic security updates on.
- Firewall: allow inbound 80 and 443 only (plus SSH from the admin network). Nothing else is published.
- DNS: an A/AAAA record for the app's name (e.g. `tea.example.com`) pointing at the server. Caddy obtains the
  Let's Encrypt certificate on first start; port 80 must be reachable for that.
  - Intranet-only name (no public DNS)? Put your internal CA's certificate and key in Caddy (`tls cert key`)
    instead of the automatic certificate; everything else is unchanged.

## 2. MongoDB Atlas

1. Create a project and a cluster in the region closest to the server. The **free M0 cluster** is enough for
   an office (512 MB storage, transactions supported); it has no Atlas Cloud Backup, so the nightly
   `deploy/backup.sh` (§7) is then the backup and must be scheduled and copied off the server. A paid M10+
   cluster adds Cloud Backup and point-in-time restore.
2. **Network access**: add only the server's public IP address (no `0.0.0.0/0`). Private endpoints/peering are
   better still if the server runs in a cloud VPC.
3. **Database users** (Database Access → custom roles scoped to the app database, default `spera_tea`):

   | User | Role on `spera_tea` | Used by |
   |---|---|---|
   | `spera_app` | `readWrite` | the running API (`APP_MONGODB_URI`) |
   | `spera_migrate` | `readWrite`, `dbAdmin` | migrations, seed, first admin (`MIGRATE_MONGODB_URI`) |
   | `spera_backup` | `backup` (built-in) or `read` | `deploy/backup.sh` (`BACKUP_MONGODB_URI`) |

   Use long generated passwords (no `@:/?#[]%` characters, or URL-encode them).
4. **Backups**: on M0, rely on `deploy/backup.sh` (§7). On M10+, also enable Cloud Backup with continuous
   (point-in-time) restore; suggested policy: hourly snapshots kept 2 days, daily 7 days, weekly 4 weeks,
   monthly 12 months, PITR window 2 days.
5. **Alerts** (Project → Alerts): host down, replication lag, connections > 80 % of the limit, disk > 80 %,
   backup failure; send to the IT mailbox.
6. Copy the `mongodb+srv://…` connection string for each user. TLS is always on with Atlas; the API refuses to
   start in production without TLS.

## 3. First deployment

```bash
git clone <repository> spera-tea && cd spera-tea
cp deploy/.env.example deploy/.env && chmod 600 deploy/.env
# edit deploy/.env: DOMAIN, ACME_EMAIL, the three Atlas URIs, a new PASSWORD_PEPPER:
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # or: openssl rand -base64 32
```

Store `PASSWORD_PEPPER` and the database passwords in the organisation's password manager as well: losing the
pepper makes every password unusable.

```bash
docker compose -f deploy/compose.yaml build
docker compose -f deploy/compose.yaml --profile tools run --rm tools node apps/api/dist/db/migrate-cli.js
docker compose -f deploy/compose.yaml --profile tools run --rm tools node apps/api/dist/seed/cli.js
docker compose -f deploy/compose.yaml --profile tools run --rm tools \
  node apps/api/dist/scripts/create-admin.js --email it-admin@example.com --name "First Admin" --employee-id ADM-001
docker compose -f deploy/compose.yaml up -d --wait
```

`create-admin` prints a one-time temporary password; sign in at `https://DOMAIN` and change it immediately.
Then create employees from the Admin → Employees page.

## 4. Updates

```bash
git pull                      # or set API_IMAGE / WEB_IMAGE in deploy/.env to a released tag
bash deploy/deploy.sh         # backup → images → migrations → restart → health check
```

Migrations only add (collections, indexes, defaults); they never drop data. To roll back the code, deploy the
previous tag (or `git checkout` it) and run `deploy.sh` again; restore data only if a release damaged it (§7).

**Releases**: push a tag `vX.Y.Z`; the *Release images* workflow publishes
`ghcr.io/<owner>/spera-tea-api:X.Y.Z` and `…-web:X.Y.Z` with provenance and SBOM. If the packages are private,
run `docker login ghcr.io` on the server with a read-only token.

## 5. CI/CD

| Workflow | When | What |
|---|---|---|
| CI → `build-test` | every push / pull request | typecheck, lint, unit + integration tests, build |
| CI → `e2e` | every push / pull request | Playwright, 15 scenarios (report kept on failure) |
| CI → `containers` | every push / pull request | builds both images, runs `deploy/smoke-test.sh` |
| Release images | tag `v*.*.*` | publishes images to GHCR |

Deployment itself is started by an administrator on the server (`deploy.sh`), so no server credentials are
stored in GitHub. Protect `main` (required checks: the three CI jobs) in the repository settings.

## 6. Logging and monitoring

**Logs.** Every container logs to stdout; Docker keeps them rotated (10 MB × 5 per container).

```bash
docker compose -f deploy/compose.yaml logs -f api        # JSON lines (pino)
docker compose -f deploy/compose.yaml logs --since 1h api | grep '"level":50'   # errors
```

The API logs:
- every request: method, path without the query, status, duration, request id, user id;
- sign-in events (`LOGIN_SUCCEEDED`, `LOGIN_FAILED`, `LOGIN_BLOCKED_INACTIVE`);
- tea request lifecycle (`tea request created`, `tea request status changed`, with ids only);
- refused or failed sockets (`socket refused`, `socket connection error`, `socket auth failed`);
- unhandled errors (`unhandled error`, `uncaught exception, exiting`).

Passwords, tokens, cookies and connection strings are never logged (redaction is a second safety net).
Administrative actions are also kept permanently in the audit log (Admin → Audit log). Every API response
carries `X-Request-Id`; users can quote it and you can find the matching log line.

To centralise logs, point Docker's log driver at your collector (journald, syslog, Loki, CloudWatch…) in
`x-hardening.logging` of `compose.yaml`.

**Health and alerts.**
- Docker restarts any container whose health check fails (`/api/health`, `/login`).
- External uptime monitor (any provider) on `https://DOMAIN/api/health` every minute; alert after 2 failures.
  The endpoint returns 503 when the database is unreachable.
- Alert on errors: any `"level":50` lines, a burst of `LOGIN_FAILED`, or `429` responses.
- Atlas alerts (§2) cover the database.
- Certificates: Caddy renews them automatically 30 days before expiry; the uptime monitor's certificate check
  is the safety net.

## 7. Backup and recovery

| Layer | What | RPO / retention |
|---|---|---|
| `deploy/backup.sh` | logical dump of the app database (mongodump archive, gzip) | nightly; keep 30 days off-server. **The only backup on the free M0 cluster** |
| Atlas Cloud Backup (M10+ only) | snapshots + point-in-time restore of the whole cluster | minutes; as configured in §2 |
| Server | `deploy/.env` (in the password manager) and the `caddy-data` volume | on change |

Nightly logical backup (cron, as the deploy user):

```
15 2 * * *  cd /srv/spera-tea && BACKUP_RETAIN_DAYS=14 bash deploy/backup.sh >> /var/log/spera-tea-backup.log 2>&1
```

Archives are written owner-only to `deploy/backups/`; copy them to separate storage (another region or an
office NAS). `BACKUP_RETAIN_DAYS` prunes only this script's archives older than that many days; without it
nothing is deleted.

**Recovery.**
- *Bad data from a recent mistake*: restore a copy beside the live database, check it, then switch or copy
  back the affected records:
  ```bash
  RESTORE_MONGODB_URI='mongodb+srv://<admin user>…' bash deploy/restore.sh deploy/backups/<file>.archive.gz spera_tea_restore_20261210
  ```
  `restore.sh` refuses to write into the live database unless given `--into-live` and the database name
  typed back. It never drops collections.
- *Point in time, whole cluster* (M10+ only): Atlas → Backup → Restore → point in time, into a new cluster;
  then point `APP_MONGODB_URI` at it and run `deploy.sh`. On M0, restore the latest nightly archive instead.
- *Server lost*: new server (§1), clone, restore `deploy/.env` from the password manager, `deploy.sh`. The
  data lives in Atlas, so nothing else is needed; users only need to sign in again.

**Test restores** once per quarter into a scratch database (the CI smoke test already proves the scripts on
every build).

## 8. Rotating secrets

- **Database passwords**: create the new password in Atlas, update `deploy/.env`, `deploy.sh`.
- **Pepper**: move the current value to `PASSWORD_PEPPER_PREVIOUS`, set a new `PASSWORD_PEPPER`, deploy. Each
  user is re-hashed with the new pepper at their next sign-in. Once everyone active has signed in (or after
  issuing resets to the rest), remove `PASSWORD_PEPPER_PREVIOUS`.
- **Sessions**: deactivating a user or changing their password revokes their sessions at once.

## 9. Testing a deployment locally

With Docker Desktop (Windows: run in Git Bash) or Docker on Linux:

```bash
bash deploy/smoke-test.sh
```

It builds the images and starts the production stack as `spera-tea-smoke`, using `https://localhost` with
Caddy's local CA and a local MongoDB that requires TLS. It checks HTTPS, the hybrid post-quantum handshake,
headers, sign-in, CSRF refusal, the WebSocket, hardening, log hygiene, and a backup restored into a separate
database. Then it removes the test stack. Ports 80 and 443 must be free.

## 10. Scaling later

One API instance serves an office comfortably (docs/testing.md, performance). Before running several:
add the Socket.IO Redis adapter and a shared rate-limit store, and make Caddy load-balance the API.
