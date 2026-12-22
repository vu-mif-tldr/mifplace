# Deployment

The app runs at <https://vu.place> on the team VPS (netcup). Visitors first see the sign-in of
Clerk. Anybody may sign up (sign-up mode Open since 2026-12-18; from the launch on 2026-12-12 it
was Waitlist), but only a verified VU address opens the canvas.

```text
browser ── HTTPS ──> Cloudflare ──> Caddy on the host ── 127.0.0.1:3002 ──> container "app" ──> SQLite in volume "data"
                     proxy          TLS, compression                         Node: /api, /health
                                                                             and the built frontend
                                                                               └── Clerk (sign-in, waitlist, emails)
```

- **Image.** [`Dockerfile`](../Dockerfile) in the repository root. The backend serves the built
  frontend itself, so there is one container and one port; the Vite dev server (5173) is for local
  development only.
- **Build.** [`docker.yml`](../.github/workflows/docker.yml) publishes the image on every merge to
  `main` as `ghcr.io/vu-mif-tldr/mifplace:main` and `:sha-<commit>`. A release
  ([`release.yml`](../.github/workflows/release.yml), by hand) adds the version tags to one of them. Pull requests only build it, and
  only when they change the Dockerfile or the dependencies. A rebuild by hand: Actions → "Docker
  image" → Run workflow on `main`. The server only pulls images, it never builds them.
- **Database.** The SQLite file lives in the named volume `data`. The container creates it on the
  first start and applies pending migrations on every start.
- **Accounts and email** are Clerk's: sign-in, the waitlist and every email. The app sends no mail.
  Our Lithuanian email templates are in [`clerk-emails/`](clerk-emails/README.md).
- **Caddy** runs on the host as a system service. The same server also serves other sites, so
  only add to `/etc/caddy/Caddyfile`, do not replace it.

Files in this directory: [`compose.prod.yaml`](compose.prod.yaml) (the app container, saved on the
server as `/srv/mifplace-prod/compose.yaml`) and [`Caddyfile`](Caddyfile) (the global options,
the security headers and the site blocks for Caddy).

## First setup

Needs SSH access to the server with `sudo`.

1. **DNS.** The domain is registered at Spaceship, its DNS is on Cloudflare (Free plan). In
   Cloudflare → `vu.place` → DNS → Records: `A` `vu.place` with the server address and `CNAME`
   `www` → `vu.place`, both proxied (orange cloud); the zone settings are in
   [Cloudflare proxy](#cloudflare-proxy).

2. **Clerk.** In the Clerk Dashboard, the production instance of the application: add the domain
   `vu.place` and its DNS records in Cloudflare, **DNS only** (grey cloud), until Clerk shows them
   verified. Configure → Restrictions → Sign-up mode **Open**, or **Waitlist** to let people in
   by hand: the button under Sign in follows the mode, the code does not change. Paths, all on the
   application domain: Sign-up `/sign-up`, Sign-in `/`, Waitlist `/`, After sign-out of all
   sessions `/` (`paths` of the instance config: `sign_up`, `sign_in`, `waitlist`,
   `after_sign_out_all`). Clerk's links (invitations, the waitlist, signing out) then lead to the
   page in Lithuanian, not to the Account Portal, which stays in English; the user profile and
   the features that are off still have their pages there. Compliance → Legal: require consent,
   Terms of service `https://vu.place/terms`, Privacy policy `https://vu.place/privacy`
   (`compliance.legal_consent`), so the sign-up form asks to accept both. Take the keys from
   API keys.
   Add the webhook endpoint as described in [Clerk webhook](#clerk-webhook). Put in the email
   templates from [`clerk-emails/`](clerk-emails/README.md).

3. **Firewall.** Only SSH, HTTP and HTTPS are open:

   ```sh
   sudo ufw allow OpenSSH
   sudo ufw allow 80,443/tcp
   sudo ufw allow 443/udp   # HTTP/3, browsers fall back to HTTP/2 without it
   sudo ufw enable
   ```

   Docker writes its own iptables rules and bypasses ufw: a port published as `3002:3000` would be
   open to the internet. That is why `compose.prod.yaml` publishes it on `127.0.0.1` only.

4. **Docker.** Install Docker Engine with the Compose plugin following
   <https://docs.docker.com/engine/install/> (the page for the server's distribution).
   Check: `docker compose version`.

5. **The app.**

   ```sh
   sudo mkdir -p /srv/mifplace-prod && cd /srv/mifplace-prod
   sudo curl -fsSLo compose.yaml https://raw.githubusercontent.com/vu-mif-tldr/mifplace/main/deploy/compose.prod.yaml
   sudo nano app.env               # the Clerk keys and the webhook secret, see the comment in compose.yaml
   sudo chmod 600 app.env
   sudo docker compose up -d
   curl -s http://127.0.0.1:3002/health   # {"status":"ok",...}
   ```

   If the pull fails with `denied` or `unauthorized`, the package is private: make it public in
   GitHub → organization `vu-mif-tldr` → Packages → `mifplace` → Package settings → Change
   visibility. The repository is public, so there is nothing secret in the image.

6. **Caddy.** Add to `/etc/caddy/Caddyfile` following [`Caddyfile`](Caddyfile): the global
   options block first (merge its `servers` block into an existing one), then the `(to_app)` and
   `(security)` snippets and the `vu.place` and `www.vu.place` blocks:

   ```sh
   sudo nano /etc/caddy/Caddyfile
   caddy validate --config /etc/caddy/Caddyfile
   sudo systemctl reload caddy
   ```

7. **Check.** <https://vu.place> shows the sign-in screen; "Registruotis" opens Clerk's sign-up
   form in Lithuanian, and a person who signs up with a VU address sees the canvas. In Waitlist
   mode the button is "Užsirašyti į laukimo sąrašą" and adds an address to the waitlist in the
   Clerk Dashboard (Waitlist), where it can be approved: Clerk then emails an invitation, whose
   link opens `https://vu.place/sign-up?__clerk_ticket=…` with the sign-up form in Lithuanian. If the page
   does not open, `sudo journalctl -u caddy -n 50` shows whether the certificate was issued. See
   also the checks in [Cloudflare proxy](#cloudflare-proxy).

## Clerk webhook

When a person deletes their account in Clerk (or an administrator deletes it in the Clerk
Dashboard), Clerk calls `POST https://vu.place/api/webhooks/clerk` and the app marks the local account
deleted and closes its live connections. The row keeps its address, its pixels and a block
([docs/api.md](../docs/api.md#clerk-webhook-post-apiwebhooksclerk)). The first start of this
version adds the column (migration 015), so copy the database first (see [Update](#update)).
Without the webhook the app finds such accounts only at its next start.

1. Clerk Dashboard → the production instance → Configure → **Webhooks** → Add Endpoint. Endpoint
   URL `https://vu.place/api/webhooks/clerk`, subscribe to the event **`user.deleted`** only, Create.
2. On the page of the new endpoint, copy the **Signing Secret** (`whsec_...`) into `app.env`:

   ```sh
   cd /srv/mifplace-prod
   sudo nano app.env               # CLERK_WEBHOOK_SIGNING_SECRET=whsec_...
   sudo docker compose up -d       # re-creates the container with the new setting
   sudo docker compose logs app | grep 'Clerk webhook'
   ```

   The log must say `Clerk webhook: POST /api/webhooks/clerk (user.deleted)`, not
   `Clerk webhook: off`.

3. **Check.** On the endpoint page → Testing, send the example `user.deleted`. Its Message
   Attempts must show `200`, and the app log the line
   `Clerk webhook: user.deleted for a user without an account here (or marked already), nothing to do`
   (the example user does not exist here). A `400` means a secret that does not belong to this
   endpoint: the app logs `Refused 400 POST /api/webhooks/clerk: webhook signature`. Clerk
   retries a failed event for some days, so a fixed secret still gets it.

**Cloudflare must not challenge this path.** Clerk's sender (Svix) is a server: it cannot solve a
challenge, it only sees a `403` and retries until it gives up. Checked on 2026-12-13: Bot Fight
Mode is off, the zone has no custom WAF rules, Security Level is Medium, and a `POST` to the path
reaches the app (`401` from the app, no `cf-mitigated` header). Keep it that way:

- **Bot Fight Mode** (Security → Settings → Bot traffic) stays **off**. On the Free plan it cannot
  be switched off for one path: no WAF rule can skip it.
- **Under Attack mode**, or a raised Security Level, challenges every request, the webhook too.
  If either is ever needed, add a custom rule first (Security → WAF → Custom rules): field URI
  Path, equals `/api/webhooks/clerk`, action **Skip** with "All remaining custom rules" and
  "Security Level" (and "Browser Integrity Check" if Clerk's attempts show `403`).
- After a change there, send a test event again (step 3); Security → Events shows any request
  Cloudflare challenged or blocked.

At every start the app also asks Clerk which of its linked users still exist (Backend API, 100
per request) and marks the accounts of the deleted ones: `sudo docker compose logs app | grep
'Clerk accounts'`. If Clerk cannot be asked, that line says so and the app starts anyway. If not a
single user is found (the keys of another Clerk instance in `app.env`), nothing is changed.

## API keys for administrators

A session token from the browser lives a minute. For `curl` and [Bruno](../bruno/README.md) an
administrator can have a Clerk API key instead (`ak_...`), sent the same way, as `Authorization:
Bearer`. The app takes a key only while its owner is an administrator (`ADMIN_EMAILS`).

Once: Clerk Dashboard → the production instance → Configure → **API keys** → **Enable API keys**.
Leave **User API keys** and **Organization API keys** off: with them everybody would get an "API
keys" tab in their profile, and the keys made there would be refused.

1. Clerk Dashboard → **Users** → the administrator: copy the User ID (`user_...`).
2. On the server, make a key for 30 days (without `seconds_until_expiration` it never expires):

   ```sh
   cd /srv/mifplace-prod
   SK=$(sudo grep '^CLERK_SECRET_KEY=' app.env | cut -d= -f2-)
   curl -s https://api.clerk.com/v1/api_keys \
     -H "Authorization: Bearer $SK" -H 'Content-Type: application/json' \
     -d '{"name":"bruno","subject":"user_...","seconds_until_expiration":2592000}'
   ```

   `secret` in the answer is the key. Clerk shows it only this once: put it into a password
   manager. `id` is what revokes it.

3. **Check.** `curl -s -H 'Authorization: Bearer ak_...' https://vu.place/api/admin/cooldown`
   answers `"success":true`. `401`: the key is wrong, expired or revoked, or API keys are off in
   Clerk. `403 forbidden`: the owner is not an administrator.

A key does everything its owner can, so revoke one that is lost or no longer needed. It stops at
once. Ending the owner's sessions does not revoke it:

```sh
curl -s "https://api.clerk.com/v1/api_keys?subject=user_..." -H "Authorization: Bearer $SK"   # the ids
curl -s -X POST https://api.clerk.com/v1/api_keys/<id>/revoke \
  -H "Authorization: Bearer $SK" -H 'Content-Type: application/json' -d '{}'
```

## Cloudflare proxy

With the proxy on (orange cloud), browsers connect to Cloudflare and Cloudflare connects to
Caddy: attacks and bots are filtered before they reach the VPS.

```text
browser ── HTTPS ──> Cloudflare ── HTTPS ──> Caddy on the host ──> container
                     CF-Connecting-IP:        {client_ip} from CF-Connecting-IP,
                     the user's address       passed on as X-Forwarded-For
```

- **The users' addresses.** Requests now come from Cloudflare's addresses. The global options
  block of [`Caddyfile`](Caddyfile) trusts Cloudflare's ranges and takes the user's address from
  `CF-Connecting-IP`, and every `reverse_proxy` sends the app exactly that address in
  `X-Forwarded-For` (`import to_app`), so `TRUST_PROXY=uniquelocal` stays as it is. A request
  that bypasses Cloudflare keeps its own address; its headers are not believed. Cloudflare's
  ranges rarely change; compare them with <https://www.cloudflare.com/ips/> now and then.
- **Certificates.** Caddy keeps getting them from Let's Encrypt itself. Behind the proxy the
  TLS-ALPN challenge fails and Caddy uses the HTTP challenge on port 80, which Cloudflare passes
  through. So in Cloudflare → SSL/TLS → Edge Certificates, **Always Use HTTPS stays off**: Caddy
  redirects HTTP to HTTPS itself, except the challenge. SSL/TLS → Overview: **Full (strict)**,
  since Caddy's certificates are valid ones.
- **Other zone settings.** SSL/TLS → Edge Certificates → Minimum TLS Version: 1.2. Caching →
  Configuration → Browser Cache TTL: **Respect Existing Headers**, otherwise Cloudflare tells
  browsers to keep files for 4 hours whatever the app says.
- **Caching.** The app answers the bundle (`/assets/*`, names with a hash of the content) with
  `Cache-Control: public, max-age=31536000, immutable`, so Cloudflare and browsers keep those
  files for a year and only the first request per Cloudflare server reaches the app (MP-64). The
  page, the icons and the legal pages come with `max-age=0`, so a release is seen on the next
  visit; Cloudflare checks them with the app every time (`cf-cache-status: REVALIDATED`). No
  Cloudflare cache rule is needed, and the cache need not be purged after an update.
- **WebSocket.** Cloudflare closes a WebSocket after 100 seconds without traffic; the app pings
  an idle connection after 15 seconds, so `/api/ws` is not affected.
- **Clerk.** The `clerk`, `accounts`, `clkmail`, `clkmail2`, `track.clkmail2`, `clk._domainkey`,
  `clk2._domainkey`, `pdk1._domainkey.clkmail2` and `pdk2._domainkey.clkmail2` records stay
  **DNS only**, as Clerk requires.
- **Mail.** Clerk sends mail for the domain, from the `clkmail*` subdomains with its own DKIM
  keys. Mail to `vu.place` is received by Cloudflare Email Routing (Email → Email Routing, since
  2026-12-15): `privacy@vu.place`, the contact of the rules and the privacy policy, is forwarded to
  the coordinator's verified address; other addresses are refused (the catch-all is off). Email
  Routing added and locked the MX records (`route1..3.mx.cloudflare.net`) and the DKIM key
  `cf2024-1._domainkey`, and `vu.place` has the SPF record `v=spf1 include:_spf.mx.cloudflare.net ~all` (it was
  `v=spf1 -all` before); `_dmarc` has `v=DMARC1; p=none;`. A new mail sender for `vu.place` needs
  its SPF include added to that record.

**Checks.** `curl -sI https://vu.place | grep -iE '^(server|cf-ray)'` shows `server: cloudflare`
and a `cf-ray`. The app logs refused requests (rate limits, bodies above the limit) with the
client's address: `sudo docker compose logs app | grep Refused` must show the users' addresses,
never Cloudflare's (`104.16.` to `104.27.`, `172.64.` to `172.71.`, `162.158.`, `188.114.`, ...).
A Cloudflare address there means a `reverse_proxy` without `import to_app`, or a Caddyfile
without the global options block.

## Update

After a merge to `main` and a green "Docker image" run. If the update brings a migration, copy
the database first: migrations only go forward (see [Rollback](#rollback)).

```sh
cd /srv/mifplace-prod
TS=$(date +%Y%m%d-%H%M%S)
sudo docker compose exec app node -e "
  require('better-sqlite3')('/data/mifplace.db', { readonly: true })
    .backup('/data/pre-update-$TS.db').then(() => console.log('backup ok'))"
sudo mkdir -p backups && sudo docker compose cp app:/data/pre-update-$TS.db backups/

sudo docker compose pull
sudo docker compose up -d

curl -s http://127.0.0.1:3002/health
```

The old container is stopped before the new one starts, so the site is down for a few seconds.
Never run two containers on the same database file.

Which build runs: `curl -s http://127.0.0.1:3002/health` shows its commit in `commit`.

## Rollback

Every image is also tagged with its commit (`sha-` and the first 7 characters of the hash), and a
released one with its version (`0.4.1`, see [Versions](../docs/development.md#versions)); GitHub →
repository → Packages → `mifplace` lists them. Pin the version in `.env` next
to `compose.yaml`, so that a later `up -d` keeps it:

```sh
cd /srv/mifplace-prod
echo MIFPLACE_TAG=0.4.1 | sudo tee .env
sudo docker compose up -d
```

Back to the latest `main`: delete `.env`, then `pull` and `up -d`.

Migrations only go forward. If the newer version has already applied a migration, the older image
refuses to start with "Database schema version N is newer than the code supports": restore the
copy made before the update. With the container stopped, replace the file in the volume and
delete its `-wal` and `-shm` files:

```sh
cd /srv/mifplace-prod
sudo docker compose stop app
VOL=$(sudo docker volume inspect mifplace-prod_data --format '{{.Mountpoint}}')
sudo rm -f "$VOL/mifplace.db-wal" "$VOL/mifplace.db-shm"
sudo cp backups/pre-update-<time>.db "$VOL/mifplace.db"   # into the existing file: keeps its owner
sudo docker compose up -d
```

## Operations

```sh
cd /srv/mifplace-prod
sudo docker compose ps          # state and health
sudo docker compose logs -f     # app logs (rotated, at most 30 MB)
```

`sudo docker compose down -v` stops the app and **deletes the production database**. Never run it
without a copy.

Regular backups are not set up yet (MP-73).
