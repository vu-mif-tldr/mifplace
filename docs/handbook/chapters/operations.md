# Eksploatavimas ir saugumas

VU/place runs as one Docker container on one virtual machine, behind Caddy and the Cloudflare proxy, with its data in one SQLite file. This chapter is for the person who runs it: how the parts fit, which settings exist, how a release, a rollback and a restore go, what to watch, how the service is protected and what it stores about people. The commands step by step are in the [Deployment runbook](../../../deploy/README.md) (Appendix C).

## Produkcinė aplinka

A request passes three hops before it reaches the app: Cloudflare, Caddy on the host, and the app container, which keeps the canvas in memory and the data in SQLite.

```mermaid
%%{init: {"flowchart": {"rankSpacing": 30, "nodeSpacing": 18, "padding": 6}, "themeVariables": {"fontSize": "17px"}}}%%
flowchart LR
    U(["Browser"]) -->|"HTTPS"| CF["Cloudflare<br/>proxy"]
    CF -->|"HTTPS"| CA["Caddy<br/>on the VM"]
    CA --> APP["Container<br/>app, 2 GiB"]
    APP --> VOL[("SQLite in<br/>volume data")]
    APP -.->|"copy"| BK["backups/<br/>on the VM"]
    U -->|"sign-in"| CL["Clerk"]
    APP <-->|"API, webhook"| CL
    GH["Container<br/>Registry"] -.->|"pull"| APP
```

| Part           | What it is and does                                                                                                                                                                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain and DNS | `vu.place`, registered at Spaceship; DNS on Cloudflare (Free plan). `vu.place` and `www` are proxied; Clerk's records (`clerk`, `accounts`, `clkmail*`, DKIM) are DNS only, as Clerk requires                                                                    |
| Cloudflare     | Terminates the browsers' TLS, filters attacks, passes the user's address in `CF-Connecting-IP`. SSL mode **Full (strict)**, minimum TLS 1.2, Browser Cache TTL "Respect Existing Headers"                                                                        |
| VM             | A netcup VPS, 4 vCPU (AMD EPYC-Genoa under KVM), 8 GB of memory, x86_64. Firewall `ufw`: only SSH, 80/tcp, 443/tcp and 443/udp (HTTP/3)                                                                                                                          |
| Caddy          | Runs on the host as a system service and also serves other sites, so `/etc/caddy/Caddyfile` is only added to. Gets its own Let's Encrypt certificates, trusts only Cloudflare's address ranges, compresses responses (`zstd`, `gzip`), sets the security headers |
| App container  | The image `ghcr.io/vu-mif-tldr/mifplace`, one process: the HTTP API, the WebSocket `/api/ws` and the built Vue page. Published on `127.0.0.1:3002` only, so it cannot be reached past Caddy                                                                      |
| Data           | The SQLite file `/data/mifplace.db` in the named volume `data` (WAL mode). It survives container re-creation and image updates                                                                                                                                   |
| Clerk          | Sign-up (waitlist), sign-in, sessions, every e-mail. The app asks its Backend API for verified addresses and to revoke sessions; Clerk calls the app's webhook when an account is deleted                                                                        |

**The container is hardened** in `deploy/compose.prod.yaml`: `read_only: true` (only `/data` and an in-memory `/tmp` are writable), `cap_drop: ALL`, `no-new-privileges`, the `node` user instead of root, `mem_limit: 2048m`, `restart: unless-stopped`, and logs rotated at 3 files of 10 MB. The 2 GiB limit is the load test's peak of 340 MiB plus room for the kernel's TCP buffers of slow clients; a leak restarts the container instead of pushing the VM into swap.

**One process, one file.** The design is one Node process with the canvas in memory (ADR-0005), so only one container may use a database file: never start two on the same volume. An update therefore stops the old container before it starts the new one, and the site is down for a few seconds.

## Konfigūracija

All settings are environment variables. On the server they are in `/srv/mifplace-prod/app.env` (mode `600`, not in git); the image sets the defaults for the rest. `.env.example` in the repository lists every setting with its default and an explanation; this table names them. Secrets are marked; their values are only in `app.env` and the Clerk Dashboard.

| Setting                      | Default      | Meaning                                                                                                    |
| ---------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------- |
| CLERK_PUBLISHABLE_KEY        | none         | Clerk's public key of the production instance (`pk_live_…`); not secret, the page receives it              |
| CLERK_SECRET_KEY             | none         | **Secret.** Clerk Backend API key (`sk_live_…`): verified addresses, session counts, revoking sessions     |
| CLERK_WEBHOOK_SIGNING_SECRET | none         | **Secret.** Signs the `user.deleted` webhook (`whsec_…`). Unset: the route does not exist                  |
| ALLOWED_EMAIL_DOMAINS        | `vu.lt`      | Domains whose verified addresses may play, subdomains included; an invalid value stops the start           |
| ADMIN_EMAILS                 | none         | Administrators' addresses, comma-separated; applied at every start, everybody else loses the role          |
| PIXEL_COOLDOWN_SECONDS       | 60           | The wait between two pixels of one person, 0 to 86 400 s; a value set by an administrator takes precedence |
| DB_PATH                      | required     | The SQLite file, on a local file system (WAL); `/data/mifplace.db` in the image                            |
| PORT, HOST                   | 3000         | Where the server listens; `HOST` is `0.0.0.0` in the image                                                 |
| TRUST_PROXY                  | unset        | Who may set `X-Forwarded-For`; `uniquelocal` in production trusts Caddy on the Docker bridge               |
| CANVAS_SNAPSHOT_EVENTS       | 10 000       | Save the canvas for a fast start after this many events (MP-166); also at start and at shutdown            |
| CANVAS_SNAPSHOT_SECONDS      | 300          | … or after this many seconds if anything changed                                                           |
| WS_BATCH_MS                  | 100          | Pixels stored within this time go out as one message                                                       |
| WS_ONLINE_MS                 | 2000         | The count of open pages goes out at most this often                                                        |
| WS_IDLE_PING_MS              | 15 000       | A silent connection is pinged after this time …                                                            |
| WS_PONG_TIMEOUT_MS           | 10 000       | … and dropped without a pong within this time, checked every `WS_LIVENESS_CHECK_MS` (5000)                 |
| WS_MAX_CONNECTIONS           | 2000         | Open WebSockets in total; above it `503`                                                                   |
| WS_MAX_CONNECTIONS_PER_USER  | 10           | Open WebSockets of one person, tabs and devices together; above it `429`                                   |
| WS_MAX_BUFFERED_BYTES        | 256 KiB      | A client with more unsent bytes is dropped and reconnects                                                  |
| WS_MAX_BUFFERED_TOTAL        | 64 MiB       | Memory of all send queues together; above it the clients furthest behind are dropped                       |
| WS_MAX_BACKLOG               | 10 000       | A page more events behind reloads the snapshot instead of catching up                                      |
| WS_ALLOWED_ORIGINS           | none         | Origins allowed besides the page's own (development only)                                                  |
| RATE_LIMIT_…                 | per endpoint | Requests a minute, see [Rate limits](#užklausų-ribos)                                                      |
| APP_COMMIT                   | `dev`        | The commit shown by `GET /health`, set by the image build                                                  |
| MIFPLACE_TAG                 | `main`       | In `.env` next to `compose.yaml`, not in `app.env`: the image tag that runs; a version pins it             |

A change in `app.env` takes effect with `sudo docker compose up -d`, which re-creates the container.

## Versijos, atnaujinimai ir grąžinimas

The server never builds anything: CI builds the image, the server pulls it. A release is a tag on an image that has already run as `main`.

1. **Build.** Every merge to `main` runs `docker.yml`, which builds the image for `linux/amd64` and publishes it as `main` and `sha-<commit>` (7 characters).
2. **Release.** By hand: GitHub → Actions → "Release" → Run workflow on `main`, choosing patch, minor or major. `release.yml` adds the tags `X.Y.Z` and `X.Y` to the image of the head of `main` without rebuilding it, and creates the git tag `vX.Y.Z` with a GitHub release that lists the merged pull requests. The current version is v0.4.1.
3. **Update.** On the server, in `/srv/mifplace-prod`: copy the database with SQLite's online backup (always before a version that brings a migration), then `sudo docker compose pull` and `sudo docker compose up -d`. The new container applies pending migrations at start. `curl -s http://127.0.0.1:3002/health` then shows the new commit.
4. **Rollback.** Pin the previous version in `.env` (`MIFPLACE_TAG=0.4.0`) and run `sudo docker compose up -d`. Migrations only go forward: if the newer version has already applied one, the older image refuses to start ("Database schema version N is newer than the code supports") and the copy made before the update must be restored first ([Backups and restore](#atsarginės-kopijos-ir-atkūrimas)).

Deploying is not automatic yet (MP-45): someone with `sudo` on the server runs step 3.

## Atsarginės kopijos ir atkūrimas

The database is copied by hand before every update; there is no regular backup. A daily backup (MP-73) is not planned for now, and if it comes it will stay on the same VM: it would help against a bad update or a mistake, not against losing the VM. The copy is made while the app runs, with the online backup of SQLite through `better-sqlite3` inside the container, so it is consistent even while pixels are written. It goes to `/srv/mifplace-prod/backups/pre-update-<time>.db`, on the same VM.

**Restore**: stop the container, delete the `-wal` and `-shm` files next to the database in the volume, copy the backup over `mifplace.db` (into the existing file, which keeps its owner), start the container. The runbook has the commands. A restored copy is older than what the pages have seen; the event ids after it will be issued again. Every page keeps the id and the timestamp of its last event, so it notices the mismatch, gets `reset` and reloads the snapshot (ADR-0003).

**What a backup must hold** is the one file: the event log (every pixel ever placed), the accounts, the admin log, the locks and the settings. The saved canvas inside it can be thrown away; the next start rebuilds it from the log.

So the event log, and with it the whole history of the canvas, exists in one place. This is the main risk of the service and the reason NFR-5 is not met.

## Būsenos patikra, žurnalai ir stebėsena

`GET /health` tells whether the app and its database answer. It has no rate limit and needs no session.

```json
{
  "status": "ok",
  "commit": "f31f091",
  "DB": { "status": "ok", "latencyMs": "0.02" },
  "WS": {
    "open": 0,
    "buffered": 0,
    "bufferedMemory": 0,
    "slowDropped": 0,
    "overBudgetDropped": 0,
    "terminated": 0
  }
}
```

`status` is `ok` with HTTP `200`, or `down` with `503` when the database query fails. `WS` gives the open WebSockets, the bytes queued for them and their memory, and how many clients were dropped as too slow, over the memory budget, or without a pong. The image's `HEALTHCHECK` calls it every 30 s; `sudo docker compose ps` shows the result. Docker restarts the container when the process exits (`restart: unless-stopped`), not when it is only unhealthy.

**Logs** go to standard output and are kept by Docker, at most 3 × 10 MB: `sudo docker compose logs -f`. The useful lines:

| Line starts with                                                | Says                                                                                                                                           |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `Database:`, `Canvas loaded up to event …`, `Server running at` | A start: the schema version, how the canvas was rebuilt and in how many ms                                                                     |
| `Accounts: Clerk (vu.lt)`, `Clerk webhook:`, `Clerk accounts`   | The allowed domains, whether the webhook is on, the accounts found deleted in Clerk at start                                                   |
| `Administrators:`, `Pixel cooldown:`, `Locked areas:`           | The administrators synced from `ADMIN_EMAILS`, the cooldown in force, the locks in force                                                       |
| `Refused 429 …`, `Refused 413 …`, `Refused 423 …`               | A rate limit, a body too large, a pixel in a locked area: the limit and the client (user id or IP), at most once a minute per client and limit |
| `Admin 3 blocked user 42` and similar                           | Every administrator action, also stored in the table `admin_log`                                                                               |
| `… failed:`                                                     | An unexpected error with its stack trace; the client got a `500` without details                                                               |

Caddy writes no access log for `vu.place` (the site block has no `log` directive); its own messages are in `sudo journalctl -u caddy`.

**Monitoring.** Beyond the health check and the logs there is no alerting: nobody is told when the site goes down. An outside check of `https://vu.place/health` every few minutes, with an alert to the team, is planned as MP-169. Until then, Cloudflare's dashboard shows traffic and the requests it blocked or challenged (Security → Events).

## Saugumas

Every layer refuses what it can before the next one sees it: Cloudflare filters attacks, Caddy accepts only Cloudflare's view of the client, and the app checks the session, the origin, the limits and the size of every request.

### Visur HTTPS

Browsers talk HTTPS to Cloudflare, and Cloudflare talks HTTPS to Caddy with certificate checking (**Full (strict)**); Caddy's certificates come from Let's Encrypt. Caddy redirects HTTP to HTTPS itself, except for the certificate challenge. Every response carries:

- `Strict-Transport-Security: max-age=31536000` (browsers use only HTTPS for a year);
- `X-Content-Type-Options: nosniff`;
- `Referrer-Policy: strict-origin-when-cross-origin`;
- `Content-Security-Policy: frame-ancestors 'none'` (no framing, so no clickjacking over the canvas).

The app port listens on `127.0.0.1` only: Docker bypasses `ufw`, and a port published on every interface would be reachable without TLS and without Cloudflare.

### Prisijungimas ir kas gali žaisti

We store no passwords. Accounts are Clerk's: signing up through Clerk's waitlist (an administrator approves each person in the Clerk Dashboard), signing in with a password or an e-mail code, sessions and every e-mail. Every `/api` route except `/health`, `/api/auth/me`, `/api/auth/config` and the webhook needs a valid Clerk session; Clerk's middleware verifies the session token's signature locally. Routes are closed by default: a route added later needs a session without saying so.

On top of Clerk the app requires:

- a **verified** address in a domain of `ALLOWED_EMAIL_DOMAINS` (`vu.lt` and its subdomains, such as `mif.stud.vu.lt`), and no `+` in it, so one mailbox cannot make many accounts;
- an account that is not **blocked**: a blocked account is refused on every request, whatever its Clerk sessions, and its WebSockets are closed at once.

**Roles.** There are two: `user` and `admin`. Administrators are exactly the verified accounts whose addresses are in `ADMIN_EMAILS`; the role is read from the database on every request, so a role taken away stops working at once. Only administrators may use `/api/admin` (block and unblock accounts, end their sessions, set the cooldown, lock and restore areas); every action is written to `admin_log`.

### Kilmės (Origin) patikra

A request that changes something must come from our own page. For every request other than `GET` and `HEAD`, and for every WebSocket upgrade, the server compares the `Origin` header with the host; a foreign origin gets `403 forbidden_origin`. A browser always sends `Origin` with such requests and a page of another site cannot fake it, so another site cannot use a signed-in visitor's session (CSRF). The Clerk webhook is the one exception: Clerk signs it (Svix signature, at most 5 minutes old), and the server checks the signature before it parses the body.

### Užklausų ribos

Every endpoint has its own limit per minute; above it the answer is `429`. A request with a verified session counts for its user, one without for its IP address (MP-167), so a lecture hall behind one campus address is not limited together. The limits only stop a script that floods the API; the cooldown of 60 s between pixels is a rule of the game, checked separately.

| Endpoint                                                | Setting (`RATE_LIMIT_…`)                            | Counted per | Default a minute |
| ------------------------------------------------------- | --------------------------------------------------- | ----------- | ---------------: |
| `POST /api/pixels`                                      | `PIXELS_PER_USER_PER_MINUTE`                        | user        |               60 |
| `POST /api/pixels` without a session                    | `PIXELS_PER_MINUTE`                                 | IP          |              300 |
| `GET /api/canvas`                                       | `CANVAS_PER_MINUTE`                                 | user        |               20 |
| `GET /api/events` (polling fallback)                    | `EVENTS_PER_MINUTE`                                 | user        |               60 |
| `GET /api/history` (History mode)                       | `HISTORY_PER_MINUTE`                                | user        |               60 |
| `GET /api/palette`, `/api/canvas/size`, `/api/cooldown` | `PALETTE_…`, `CANVAS_SIZE_…`, `COOLDOWN_PER_MINUTE` | user        |         120 each |
| `GET /api/auth/me`                                      | `AUTH_PER_USER_PER_MINUTE`                          | user        |              120 |
| `GET /api/auth/config`, `/me` without a session         | `AUTH_PER_MINUTE`                                   | IP          |             2400 |
| `/api/admin/*`, together                                | `ADMIN_PER_MINUTE`                                  | user        |              120 |
| Every `/api` route behind the session, together         | `SESSION_PER_USER_PER_MINUTE`                       | user        |              600 |
| The same without a verified session                     | `SESSION_PER_MINUTE`                                | IP          |              600 |
| `POST /api/webhooks/clerk`                              | `WEBHOOK_PER_MINUTE`                                | IP          |               60 |
| The page, its files, the 404 page                       | `OTHER_PER_MINUTE`                                  | IP          |           20 000 |

`GET /health` has no limit. The WebSocket has `WS_MAX_CONNECTIONS` (2000) and `WS_MAX_CONNECTIONS_PER_USER` (10) instead. An IPv6 address is counted by its /56 prefix, so changing the end of the address does not give a fresh count. The defaults are in `backend/src/rate-limits.ts`; `rate-limit.test.ts` checks that 1000 signed-in users behind one address can open the page and place a pixel in one minute while one script is still refused.

### Užklausų dydžio ribos

A request larger than its route takes is refused before it is read to the end, so a client cannot make the server hold a large body in memory (`backend/src/request-limits.ts`):

| What                                    |  Limit | Answer above it           |
| --------------------------------------- | -----: | ------------------------- |
| JSON body of `POST /api/pixels`         |  1 KiB | `413`                     |
| JSON body of `/api/admin/*`             |  4 KiB | `413`                     |
| JSON body of `POST /api/webhooks/clerk` | 64 KiB | `413`                     |
| Request line and headers together       |  8 KiB | `431` (Node, no body)     |
| A WebSocket message from a client       |  1 KiB | connection closed, `1009` |

A body that is not valid JSON gets `400`, a charset other than UTF-8 gets `415`. An unexpected error is a `500` with a generic message; the stack trace goes only to the log.

### Slaptieji duomenys

The production secrets are the Clerk secret key and the webhook signing secret. They exist only in the Clerk Dashboard and in `app.env` on the server (owner root, mode `600`); they are not in git, not in the image and not in CI. The image is public and holds nothing secret. CI needs no secret of ours for the build: it pushes images with GitHub's built-in token and uploads coverage to Codecov with GitHub's OIDC identity. The automatic code review uses one repository secret, its Claude Code token. Local development uses a separate Clerk development instance; its secret key is given on request and never committed (see [Development](../../development.md)).

### Priklausomybės ir kodo skenavimas

- `npm audit --audit-level=high` runs in CI on every pull request and fails on a known vulnerability of high or critical severity.
- Dependabot alerts are on for the repository: GitHub reports a vulnerable dependency.
- CodeQL scans the code on every pull request, every push to `main` and weekly.
- The image is based on `node:24-bookworm-slim` (the Node version from `.nvmrc`). A rebuild by hand (Actions → "Docker image" → Run workflow) picks up a fixed base image without a code change.
- `package-lock.json` pins every version; CI and the image install with `npm ci`.

Dependabot security updates (automatic pull requests) and GitHub secret scanning are off.

## Privatumas

VU/place stores as little about a person as the game needs: an address to know who may play, and an id on each pixel to enforce the cooldown and to undo vandalism. Nobody else sees who placed a pixel.

**What our database holds** (from `db/migrations/`):

| Table        | Personal data                                                                                                                                                                                                                                                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| users        | The verified e-mail address and when it was verified, the Clerk user id, the role, when the account was made, a block with its time and reason, when the Clerk account was deleted (`deleted_at`). `password_hash` is left from the earlier password sign-in (an Argon2id hash, never the password); accounts made through Clerk have none |
| events       | Every pixel: the user id, the cell, the colour, the time, and a random request id made by the page                                                                                                                                                                                                                                         |
| admin_log    | Which administrator did what to which user id, when, and the reason of a block                                                                                                                                                                                                                                                             |
| canvas_locks | Which administrator locked and unlocked an area                                                                                                                                                                                                                                                                                            |

No names, no IP addresses, no device data are stored. Clerk keeps the account itself: the addresses, the sign-in methods, the sessions and the waitlist. Cloudflare and Caddy see the visitors' IP addresses in transit.

**Pixel authorship is never published (NFR-11).** No API answer, WebSocket message or page shows who placed a pixel: the snapshot holds colours, a live message holds `[eventId, position, colorId]`. The user id of a pixel is only in the database, for the cooldown and for administrators: the dry run of a restore lists the accounts that changed the area, so that an administrator can block the vandal.

**Logs hold no e-mail addresses.** A log line names a user by the local id (`user 42`) or the Clerk id; a refused request without a session names the IP address. Bodies are never logged. Docker keeps at most 30 MB of logs, then drops the oldest.

**Deleting an account.** A person deletes their account in their Clerk profile (or an administrator does it in the Clerk Dashboard). Clerk then calls `POST /api/webhooks/clerk`, and the app sets `users.deleted_at` and closes that person's live connections. If the webhook was missed, the app finds such accounts at its next start by asking Clerk which of its users still exist. The local row is kept as it is, address and pixels included: the pixels are part of the shared picture and its history, and a block must still hold if the same address signs up again. Signing up again with the same address brings the person back to the same account.

**Open: GDPR.** Keeping the address of a deleted account has to be checked against GDPR: on which legal basis, for how long, and who is named as the data controller. The team will consult a lawyer; the answer goes into the privacy policy (FR-26, MP-168), which is not on the site yet. A request to erase a person's data is handled by hand until then. Note that a person cannot simply start again under another address: a student has only one `@vu.lt` address, so signing up again always returns to the old account, block included.

## Veiksmai incidento metu

### Svetainė neveikia

1. `curl -sI https://vu.place` from outside. A Cloudflare error page tells where: **521** Caddy refused the connection, **522** the VM did not answer, **525/526** TLS between Cloudflare and Caddy failed, **502** Caddy could not reach the app.
2. On the server, `cd /srv/mifplace-prod`, then `curl -s http://127.0.0.1:3002/health`. `"DB":{"status":"down"}` points to the volume or the disk (`df -h`).
3. `sudo docker compose ps` and `sudo docker compose logs --tail 100 app`. A container that keeps restarting shows why at the end of its log, for example a migration error or an invalid `ALLOWED_EMAIL_DOMAINS`.
4. `sudo systemctl status caddy` and `sudo journalctl -u caddy -n 50` for Caddy and its certificates.
5. If the last update caused it: roll back ([Releases, updates and rollback](#versijos-atnaujinimai-ir-grąžinimas)). Otherwise `sudo docker compose up -d` starts the container again.
6. Never run `sudo docker compose down -v`: it deletes the production database.

### Piktnaudžiavimas ar vandalizmas

1. Find the account: `sudo docker compose logs app | grep Refused` shows who hits the limits or a locked area; `GET /api/admin/users?query=` finds an account by address.
2. Block it: `POST /api/admin/users/:id/block` with a reason. The block holds at once and closes its connections.
3. Protect the area: `POST /api/admin/locks` with the rectangle; only administrators can place there until it is lifted.
4. Repair it: `POST /api/admin/restore` puts an area of up to 4096 cells back the way it was at a moment, as new events in the log.
5. In a wave of new accounts, raise the cooldown for a while: `POST /api/admin/cooldown`.
6. Under a flood from many addresses, Cloudflare's **Under Attack** mode can help, but it also challenges the Clerk webhook: add the skip rule for `/api/webhooks/clerk` first (see the runbook, "Clerk webhook").

The [Administrator guide](admin-guide.md) explains each of these calls.

### Clerk sutrikimas

Check <https://status.clerk.com>. While Clerk is down:

- nobody can sign in or sign up, and a person signing in for the first time cannot get a local account (the app cannot ask for the verified address);
- the session tokens of signed-in pages are verified without Clerk, but they are short-lived and the page renews them from Clerk, so pages drop to the sign-in screen once their token expires;
- a block still holds; revoking sessions answers `502 clerk_unavailable`, and repeating `sessions/end` later finishes it;
- the app starts even when it cannot ask Clerk for deleted accounts; it says so in the log.

The canvas, the event log and everything already stored are not affected. Nothing has to be done on our side; once Clerk is back, people sign in again.
