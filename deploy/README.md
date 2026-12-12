# Deployment

The app runs at <https://vu.place> on the team VPS (netcup), see
[Production on vu.place](#production-on-vuplace). Visitors first see the sign-in of Clerk; Clerk
is in waitlist mode, so only people approved in the Clerk Dashboard get an account. The demo at
<https://demo.vu.place>, behind a password, is going away.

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
[`compose.prod.yaml`](compose.prod.yaml) (the production container),
[`Caddyfile`](Caddyfile) (security headers and the site blocks for Caddy).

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
   sudo nano app.env               # the Clerk keys, see the comment in compose.prod.yaml
   sudo chmod 600 app.env
   sudo docker compose up -d
   curl -s http://127.0.0.1:3001/health   # {"status":"ok",...}
   ```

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
  browsers to keep files for 4 hours whatever the app says.
- **WebSocket.** Cloudflare closes a WebSocket after 100 seconds without traffic; the app pings
  an idle connection after 15 seconds, so `/api/ws` is not affected.
- **Clerk.** The `clerk`, `accounts`, `clkmail`, `clk._domainkey` and `clk2._domainkey` records
  stay **DNS only**, as Clerk requires.

**Checks.** `curl -sI https://vu.place | grep -iE '^(server|cf-ray)'` shows `server: cloudflare`
and a `cf-ray`. The app logs refused requests (rate limits, bodies above the limit) with the
client's address: `sudo docker compose logs app | grep Refused` must show the users' addresses,
never Cloudflare's (`104.16.` to `104.27.`, `172.64.` to `172.71.`, `162.158.`, `188.114.`, ...).
A Cloudflare address there means a `reverse_proxy` without `import to_app`, or a Caddyfile
without the global options block.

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

## Production on vu.place

```text
browser ── HTTPS ──> Cloudflare ──> Caddy ── 127.0.0.1:3002 ──> container "mifplace-prod" ──> SQLite in volume "data"
                                                                  └── Clerk (sign-in, waitlist, emails)
```

The production app runs the same image as the demo with its own database. Caddy forwards
everything to it. Accounts, the waitlist and every email are Clerk's: the app sends no mail.

1. **Clerk.** In the Clerk Dashboard, the production instance of the application: the domain
   `vu.place` verified (its DNS records are in Cloudflare, DNS only), Configure → Restrictions →
   Sign-up mode **Waitlist**. People join the waitlist from the sign-in screen; Waitlist in the
   Dashboard approves them, and Clerk emails them an invitation. Take the keys from API keys.

2. **The app.**

   ```sh
   sudo mkdir -p /srv/mifplace-prod && cd /srv/mifplace-prod
   sudo curl -fsSLo compose.yaml https://raw.githubusercontent.com/vu-mif-tldr/mifplace/main/deploy/compose.prod.yaml
   sudo nano app.env               # the Clerk keys, see the comment in compose.yaml
   sudo chmod 600 app.env
   sudo docker compose up -d
   curl -s http://127.0.0.1:3002/health   # {"status":"ok",...}
   ```

3. **Caddy.** The global options block, the `(to_app)` and `(security)` snippets and the
   `vu.place` and `www.vu.place` blocks from [`Caddyfile`](Caddyfile), then `caddy validate` and
   `sudo systemctl reload caddy` (as in First setup).

4. **Check.** <https://vu.place> shows the sign-in screen; "Join the waitlist" adds an address to
   the waitlist in the Clerk Dashboard. An approved person who signs in with a VU address sees the
   canvas. See also the checks in [Cloudflare proxy](#cloudflare-proxy).

**Update.** As for the demo, in `/srv/mifplace-prod`, and on port 3002. Before an update that
brings a migration, copy the database (migrations only go forward, see [Rollback](#rollback)):

```sh
cd /srv/mifplace-prod
TS=$(date +%Y%m%d-%H%M%S)
sudo docker compose exec app node -e "
  require('better-sqlite3')('/data/mifplace.db', { readonly: true })
    .backup('/data/pre-update-$TS.db').then(() => console.log('backup ok'))"
sudo mkdir -p backups && sudo docker compose cp app:/data/pre-update-$TS.db backups/
```
