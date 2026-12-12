# Deployment

The demo runs at <https://demo.vu.place> on the team VPS (netcup), behind a password.
Before launch <https://vu.place> is a static landing page with the waitlist form; only
`/api/waitlist*` goes to a separate production container (see [Waitlist on vu.place](#waitlist-on-vuplace)).

```text
browser ── HTTPS ──> Caddy on the host ── 127.0.0.1:3001 ──> container "app" ──> SQLite in volume "data"
                     TLS, password,                          Node: /api, /health
                     compression                             and the built frontend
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
- **Caddy** runs on the host as a system service, the same one that serves `vu.place`.

Files in this directory: [`compose.yaml`](compose.yaml) (the demo container),
[`compose.prod.yaml`](compose.prod.yaml) (the production container, waitlist only for now),
[`Caddyfile`](Caddyfile) (security headers and the site blocks for Caddy),
[`landing/`](landing/) (the static pages of vu.place).

## First setup

Needs SSH access to the server with `sudo`.

1. **DNS.** The domain is registered at Spaceship, its DNS is on Cloudflare (Free plan). In
   Cloudflare: `vu.place` → DNS → Records, add `CNAME`, name `demo`, target `vu.place`, proxy
   status **DNS only** (grey cloud) for now. Check: `dig +short demo.vu.place` prints the server
   address. Once Caddy has the certificate, the proxy can be turned on, see
   [Cloudflare proxy](#cloudflare-proxy).

2. **Firewall.** Only SSH, HTTP and HTTPS are open:

   ```sh
   sudo ufw allow OpenSSH
   sudo ufw allow 80,443/tcp
   sudo ufw allow 443/udp   # HTTP/3, browsers fall back to HTTP/2 without it
   sudo ufw enable
   ```

   Docker writes its own iptables rules and bypasses ufw: a port published as `3001:3000` would be
   open to the internet. That is why `compose.yaml` publishes it on `127.0.0.1` only.

3. **Docker.** Install Docker Engine with the Compose plugin following
   <https://docs.docker.com/engine/install/> (the page for the server's distribution).
   Check: `docker compose version`.

4. **The app.**

   ```sh
   sudo mkdir -p /srv/mifplace-demo && cd /srv/mifplace-demo
   sudo curl -fsSLo compose.yaml https://raw.githubusercontent.com/vu-mif-tldr/mifplace/main/deploy/compose.yaml
   sudo nano app.env               # SMTP_* and MAIL_FROM, see the comment in compose.yaml
   sudo chmod 600 app.env
   sudo docker compose up -d
   curl -s http://127.0.0.1:3001/health   # {"status":"ok",...}
   ```

   The app needs the mail settings: people register with an email address and confirm it by a
   link. Without `PUBLIC_URL` (set in `compose.yaml`) or `SMTP_HOST` (in `app.env`) the
   container stops at start and `sudo docker compose logs app` says which one is missing. The
   values are the same as for production, see [Waitlist on vu.place](#waitlist-on-vuplace).

   If the pull fails with `denied` or `unauthorized`, the package is private: make it public in
   GitHub → organization `vu-mif-tldr` → Packages → `mifplace` → Package settings → Change
   visibility. The repository is public, so there is nothing secret in the image.

5. **Caddy.** Make a password hash, then edit `/etc/caddy/Caddyfile` following
   [`Caddyfile`](Caddyfile): the `(security)` snippet at the top, `import security` as the first
   line of the existing `vu.place` block, and the `demo.vu.place` block with the hash instead of
   the placeholder:

   ```sh
   caddy hash-password             # asks for the password, prints the hash
   sudo nano /etc/caddy/Caddyfile
   caddy validate --config /etc/caddy/Caddyfile
   sudo systemctl reload caddy
   ```

   Share the password with the team outside the repository.

6. **Check.** <https://demo.vu.place> asks for the password and shows the sign-in screen;
   after registering with a VU address and confirming it, the canvas. If the page does
   not open, `sudo journalctl -u caddy -n 50` shows whether the certificate was issued.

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
  browsers to keep `style.css` and `waitlist.js` for 4 hours after the landing page changes.
- **WebSocket.** Cloudflare closes a WebSocket after 100 seconds without traffic; the app pings
  an idle connection after 15 seconds, so `/api/ws` is not affected.
- **Clerk.** The `clerk`, `accounts`, `clkmail`, `clk._domainkey` and `clk2._domainkey` records
  stay **DNS only**, as Clerk requires.

**Turning it on.**

1. Put the global options block and the `(to_app)` snippet at the top of `/etc/caddy/Caddyfile`,
   add `import to_app` to every `reverse_proxy`, then `caddy validate` and
   `sudo systemctl reload caddy` (as in First setup). Safe before the proxy is on: nobody else
   is trusted, so direct requests keep their own address.
2. Turn the proxy on for `vu.place` (and `www`, if it has a record). The demo is going away, so
   it stays DNS only. Check that the landing page and the waitlist form work, then that the app
   sees your own address. A body above the size limit is refused and logged with the address:

   ```sh
   head -c 1000000 /dev/zero | curl -s -o /dev/null -w '%{http_code}\n' \
     -H 'Content-Type: application/json' --data-binary @- https://vu.place/api/waitlist/confirm
   # 413; on the server:
   cd /srv/mifplace-prod && sudo docker compose logs app | grep 'Refused 413'   # "..., ip <your address>"
   ```

   A Cloudflare address there (`104.16.` to `104.27.`, `172.64.` to `172.71.`, `162.158.`, ...)
   means the Caddy part is missing.

3. SSL/TLS → Overview → **Full (strict)**.

At launch, when the `vu.place` block becomes a full `reverse_proxy` to the app, it keeps
`import to_app`.

## Update

After a merge to `main` and a green "Docker image" run:

```sh
cd /srv/mifplace-demo
sudo docker compose pull
sudo docker compose up -d
```

The old container is stopped before the new one starts, so the demo is down for a few seconds.
Never run two containers on the same database file.

**The first update to a version with sign-in** needs two things before `up -d`, or the container
will not start: download the new `compose.yaml` (it sets `PUBLIC_URL` and reads `app.env`) and
create `app.env` as in step 4 of the setup. The pixels placed before stay; they belong to
user 0, which nobody can sign in as.

Which build runs: `curl -s http://127.0.0.1:3001/health` shows its commit in `commit`.

## Rollback

Every image is also tagged with its commit (`sha-` and the first 7 characters of the hash), and a
released one with its version (`0.4.1`, see [Versions](../docs/development.md#versions)); GitHub →
repository → Packages → `mifplace` lists them. Pin the version in `.env` next
to `compose.yaml`, so that a later `up -d` keeps it:

```sh
cd /srv/mifplace-demo
echo MIFPLACE_TAG=0.4.1 | sudo tee .env
sudo docker compose up -d
```

Back to the latest `main`: delete `.env`, then `pull` and `up -d`.

Migrations only go forward. If the newer version has already applied a migration, the older image
refuses to start with "Database schema version N is newer than the code supports": restore a
backup made before the update, or reset the database (below).

## Operations

```sh
cd /srv/mifplace-demo
sudo docker compose ps          # state and health
sudo docker compose logs -f     # app logs (rotated, at most 30 MB)
sudo docker compose down -v     # stop and DELETE the database: an empty canvas on the next up -d
```

Backups are not set up yet (MP-73).

## Waitlist on vu.place

```text
browser ── HTTPS ──> Caddy ── /api/waitlist* ── 127.0.0.1:3002 ──> container "mifplace-prod" ──> SMTP (SendPulse)
                       └──── everything else ──> /var/www/vu.place (landing/)
```

The production app runs the same image as the demo with its own database. Caddy forwards only the
waitlist API to it: the app has no sign-in yet, so `/api/pixels` must not be reachable. At launch
the `vu.place` block becomes a full `reverse_proxy` and the waitlist is already in the right
database.

1. **Mail sender (do this first, DNS takes time).** SendPulse → SMTP → Settings: add the sender
   domain `vu.place` and the sender address (e.g. `noreply@vu.place`). Add the SPF and DKIM records
   SendPulse shows in Cloudflare → DNS, and a DMARC record: `TXT`, name `_dmarc`,
   `v=DMARC1; p=none`. Wait until SendPulse shows the domain as verified. Take the SMTP login and
   password from the same page. The free plan sends at most 50 emails per hour; the app stops at 40
   (`MAIL_PER_HOUR`, raise it with the plan).
   Use port **2525** (STARTTLS): outgoing connections to 25, 465 and 587 are dropped outside the
   VPS, most likely by netcup (ufw allows all outgoing traffic, nftables has no rules for these
   ports), with any mail provider. Check from the server: `timeout 6 bash -c '</dev/tcp/smtp-pulse.com/2525' && echo open`.

2. **The app.**

   ```sh
   sudo mkdir -p /srv/mifplace-prod && cd /srv/mifplace-prod
   sudo curl -fsSLo compose.yaml https://raw.githubusercontent.com/vu-mif-tldr/mifplace/main/deploy/compose.prod.yaml
   sudo nano app.env               # SMTP_* and MAIL_FROM, see the comment in compose.yaml
   sudo chmod 600 app.env
   sudo docker compose up -d
   sudo docker compose logs | grep Waitlist   # "Waitlist: on, email links point to https://vu.place"
   ```

3. **Landing pages.** On the server, straight from `main` (no checkout needed; the server has no
   `rsync`, `install` is always there and leaves the files owned by root):

   ```sh
   rm -rf /tmp/landing && mkdir /tmp/landing
   curl -fsSL https://codeload.github.com/vu-mif-tldr/mifplace/tar.gz/refs/heads/main \
     | tar -xz -C /tmp/landing --strip-components=3 mifplace-main/deploy/landing
   sudo install -d -m 755 /var/www/vu.place
   sudo install -m 644 /tmp/landing/* /var/www/vu.place/
   rm -rf /tmp/landing
   ```

   Repeat after a merge that changes `deploy/landing/`. `install` does not delete anything: when a
   page is removed from the repository, delete it from `/var/www/vu.place` by hand.

4. **Caddy.** Replace the `vu.place` block in `/etc/caddy/Caddyfile` with the one from
   [`Caddyfile`](Caddyfile) (it adds `import security` and the waitlist route; the server already
   has the `www.vu.place` redirect), then `caddy validate` and `sudo systemctl reload caddy` (as in First setup).

5. **Check.** Sign up on <https://vu.place> with your VU address: the email arrives in Inbox, not
   Junk, the confirm button answers "Done!", the unsubscribe link removes the address.
   `curl -si -X POST https://vu.place/api/pixels` must not reach the app (Caddy answers, not Express).
   Signups from two networks show two different addresses in
   `sudo docker compose logs | grep "Waitlist signup"`; one address for all means `TRUST_PROXY` is wrong.

**The first update to a version with sign-in.** In that version the waitlist is on only with
`WAITLIST_ENABLED=true`, which the new [`compose.prod.yaml`](compose.prod.yaml) sets. With the
old file the container starts, but the form on the landing page gets `401` and no address is
stored. So download the new file first, then update the image:

```sh
cd /srv/mifplace-prod
sudo curl -fsSLo compose.yaml https://raw.githubusercontent.com/vu-mif-tldr/mifplace/main/deploy/compose.prod.yaml
sudo docker compose pull
sudo docker compose up -d
sudo docker compose logs app | grep Waitlist    # "Waitlist: on, email links point to https://vu.place"
```

Then sign up on <https://vu.place> once more, as in step 5.

**Reading the list** (read-only, safe while the app runs). How many:

```sh
cd /srv/mifplace-prod
sudo docker compose exec app node -e "
  const db = require('better-sqlite3')('/data/mifplace.db', { readonly: true });
  console.log(db.prepare('SELECT count(*) AS all_, count(confirmed_at) AS confirmed FROM waitlist').get());"
```

Who, with the times in UTC (`null` in `confirmed` is still pending):

```sh
cd /srv/mifplace-prod
sudo docker compose exec app node -e "
  const db = require('better-sqlite3')('/data/mifplace.db', { readonly: true });
  const sql = \"SELECT email, datetime(created_at/1000,'unixepoch') AS signed_up, \" +
    \"datetime(confirmed_at/1000,'unixepoch') AS confirmed FROM waitlist ORDER BY id\";
  console.table(db.prepare(sql).all());"
```

The list is personal data: export it only to send the launch email, and drop the table one month
after launch, as the landing page promises.
