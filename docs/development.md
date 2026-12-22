# Development

Everything needed to work on VU/place locally. Production: [deploy/README.md](../deploy/README.md). API contract: [api.md](api.md).

## Setup

Node 24.7 or newer (`.nvmrc`) and npm 11+. Run everything from the repository root.

```bash
nvm use
npm install
npm run setup   # .env from .env.example, creates data/mifplace.db
npm run dev     # backend on :3000, frontend on :5173
```

`npm run setup` is safe to repeat: it keeps an existing `.env` and only applies new migrations. To sign in, put the Clerk secret key of the development instance into `.env` before `npm run dev` (see [Without access to the Clerk Dashboard](#without-access-to-the-clerk-dashboard)).

After a pull that brings new files in `db/migrations/`, run `npm run setup` (or `npm run db:setup:dev -w db`) again: the backend does not migrate by itself, and with an old database it stops at start with an SQLite error such as `no such column: clerk_user_id`.

**Without a local install:** GitHub → Code → Codespaces → Create codespace on main. The dev container runs `npm ci` and `npm run setup` itself, then `npm run dev` is enough. Codespaces hours are per person, so stop a codespace you do not use.

### Updating an older checkout

Before the move to npm workspaces (pull requests #26 and #52), each package had its own `node_modules`, the settings were in `backend/.env` and the database was in `backend/data/`. After pulling:

```bash
nvm use
rm -rf node_modules backend/node_modules frontend/node_modules backend/package-lock.json frontend/package-lock.json
npm install
mv backend/.env .env && mv backend/data data   # or skip this to start with a new database
npm run setup
npm run setup:mcp -- --force                   # only if you use the MCP server
```

Then delete the `MIGRATIONS_DIR` line from `.env`. If you have a feature branch, rebase it onto `main`; the [layout](#repository-layout) shows where the files went.

## Repository layout

| Workspace  | What                                                                                      |
| ---------- | ----------------------------------------------------------------------------------------- |
| `shared`   | API schemas and types (zod), canvas geometry, see [shared/README.md](../shared/README.md) |
| `db`       | SQLite access (`MifDb`), migrations, `db:setup`, see [db/README.md](../db/README.md)      |
| `backend`  | Express server: HTTP API, serves the built frontend in production                         |
| `frontend` | Vue app                                                                                   |
| `mcp`      | Read-only MCP server for Claude Code                                                      |
| `tools`    | Development-only scripts (seed, palette export, load test), not in the Docker image       |

`scripts/` has the Node scripts behind `setup`, `setup:mcp` and `clean`; `prototypes/` holds earlier research (MP-34). `docs/assets/` keeps the QR code for https://vu.place: [qr-vu-place.svg](assets/qr-vu-place.svg) for print and slides, [qr-vu-place.png](assets/qr-vu-place.png) (1200×1200) where SVG does not work.

## Commands

From the root. Commands with `-w <workspace>` can also be run for one workspace, for example `npm test -w backend`.

| Command                                         | What it does                                                                       |
| ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| `npm run dev`                                   | Backend and frontend with reload (`dev:backend`, `dev:frontend` for one)           |
| `npm run check`                                 | Typecheck, lint, format check, tests: what CI runs                                 |
| `npm test` / `npm run test:coverage`            | Tests of all workspaces / with coverage in `<workspace>/coverage/`                 |
| `npm run format`                                | Prettier on the whole repository                                                   |
| `npm run build`                                 | Builds `shared`, `db`, `backend`, `frontend` to `dist/`                            |
| `npm start -w backend`                          | Runs the built server (`npm run build` first)                                      |
| `npm run clean` / `npm run clean:all`           | Removes build output / and `node_modules` (`npm install` again afterwards)         |
| `npm run setup`                                 | Creates `.env` and the database, applies migrations                                |
| `npm run db:setup:dev -w db`                    | Creates the database and applies pending migrations (`db:setup:prod` runs `dist/`) |
| `npm run db:palette:export -w tools -- [file]`  | Writes the palette as a `.hex` file, or to stdout                                  |
| `npm run db:seed:dev -w tools -- <picture.png>` | Fills the canvas with a PNG, see [Seed a picture](#seed-a-picture)                 |
| `npm run db:seed:demo -w tools -- [file]`       | A new database with a history to play back, see [A demo history](#a-demo-history)  |
| `npm run icons -w tools`                        | Writes the favicons, app icons and logos from the grid in `tools/src/app-icon.ts`  |
| `npm run load -- <scenario>`                    | Load test with k6 on the built backend, see [load-test.md](load-test.md)           |
| `npm run setup:mcp`                             | Creates `.mcp.json` for this checkout (`-- --force` overwrites it)                 |

Frontend tests run in Node. A test of a Vue component (`frontend/src/**/*.vue`) mounts it with `@vue/test-utils` and starts with `// @vitest-environment happy-dom` to get a DOM; happy-dom measures nothing, so stub `ResizeObserver` and `getBoundingClientRect` (see `CanvasView.test.ts`).

The picture of a link to the site in chats (`frontend/public/og-image.png`, 1200 × 630, `og:image` in `frontend/index.html`) is drawn from `tools/og-image.html` by Chrome, with the fonts from `node_modules`. On macOS, after a change:

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --user-data-dir="$(mktemp -d)" \
  --hide-scrollbars --allow-file-access-from-files --virtual-time-budget=3000 --window-size=1200,630 \
  --screenshot="$PWD/frontend/public/og-image.png" "file://$PWD/tools/og-image.html"
```

## Settings (`.env`)

There is one `.env` in the root (copy of `.env.example`). The backend, `db:setup`, the tools and the MCP server all read it. Variables from the shell, Docker or `.mcp.json` win over the file.

| Variable                  | Default     | Meaning                                                                        |
| ------------------------- | ----------- | ------------------------------------------------------------------------------ |
| `DB_PATH`                 | none        | SQLite file, required. A relative path is taken from the repository root       |
| `PORT`                    | `3000`      | Backend port                                                                   |
| `HOST`                    | `127.0.0.1` | Backend address; `0.0.0.0` in Docker                                           |
| `PIXEL_COOLDOWN_SECONDS`  | `60`        | One pixel per person per this many seconds; `0` turns the cooldown off         |
| `CANVAS_SNAPSHOT_EVENTS`  | `10000`     | Save the canvas for the next start after this many events; `0`: never by count |
| `CANVAS_SNAPSHOT_SECONDS` | `300`       | ...or this often if anything changed; `0`: never by time                       |
| `WS_*`                    | see below   | Live updates over WebSocket                                                    |

The WebSocket settings (`WS_BATCH_MS`, `WS_IDLE_PING_MS`, `WS_PONG_TIMEOUT_MS`, `WS_LIVENESS_CHECK_MS`, `WS_MAX_CONNECTIONS`, `WS_MAX_CONNECTIONS_PER_USER`, `WS_MAX_BACKLOG`, `WS_MAX_BUFFERED_BYTES`, `WS_MAX_BUFFERED_TOTAL`, `WS_ALLOWED_ORIGINS`) are described in `.env.example`; the defaults are those of [api.md](api.md), `WS_MAX_BUFFERED_BYTES` and `WS_MAX_BUFFERED_TOTAL` (256 KiB and 64 MiB) those of `.env.example`. A value that is not a positive integer stops the server at start. `PIXEL_COOLDOWN_SECONDS` takes a whole number from 0 to 86400; anything else stops the server too. It is the cooldown until an administrator sets another one (`POST /api/admin/cooldown` in [api.md](api.md)), which is stored in the database and wins from then on. `TRUST_PROXY`, `ALLOWED_EMAIL_DOMAINS`, `ADMIN_EMAILS` and the Clerk keys are described there too.

**The canvas at start** (MP-166). The server keeps the canvas in memory and builds it at start from the saved canvas in the table `canvas_snapshot` (migration 016) plus the events after it, so the start does not grow with the log. It saves the canvas after `CANVAS_SNAPSHOT_EVENTS` events or every `CANVAS_SNAPSHOT_SECONDS` if anything changed, and also at start and at shutdown (`backend/src/canvas-snapshot.ts`). Both take a whole number, `0` turns that trigger off, the seconds at most 86400. The saved canvas is only a copy of the log (ADR-0001): if there is none, its size is not the canvas's, or its last event is not in the log with the same time (a restored backup, ADR-0003), the start replays the whole log as before and says why in the log line `Canvas loaded up to event … from …` (`restoreCanvas` in `backend/src/canvas-log.ts`). Deleting the row is always safe.

**Limits.** The `RATE_LIMIT_*` settings count a signed-in request per user and one without a session per IP, so a lecture hall behind one campus address is not limited together (MP-167); the table is in [api.md](api.md). The body size limits are fixed in `backend/src/request-limits.ts`. A refused request (`429`, `413`, a refused live connection) leaves one line in the backend log, `Refused 429 POST /api/pixels: RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE, user 1`, at most once a minute per client and limit (`backend/src/rejections.ts`). A new limit gets its setting name in `limiter()` (per IP, where nobody is known yet) or `perClient()` (per user, per IP without a session) in `rate-limits.ts`, which is what the log line shows.

## Accounts

Sign-in is Clerk's: Clerk keeps the accounts, the passwords and email codes, the sessions and the waitlist, and sends every email. The backend keeps one row per person in `users` (migration 007, `clerk_user_id` since 012) for the pixels, the roles and the blocks. The code is in `backend/src/auth/`: `clerk.ts` (Clerk, the local account, `GET /api/auth/me`), `guard.ts` (`requireSession`), `admin.ts`. The `waitlist` (006) and `sessions` (007) tables were dropped in 013 and 014; `email_tokens` and `users.password_hash` are left from the password sign-in, the backend no longer uses them.

- **Keys:** `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` in `.env`, from Clerk Dashboard → API keys of the development instance (`pk_test_`/`sk_test_`). The publishable key is public and already in `.env.example`, so `npm run setup` puts it into `.env`; only the secret key has to be added. Without it the backend answers every request with "Publishable key is missing" or a Clerk error, and nobody can sign in. Never use the production keys (`pk_live_`/`sk_live_`) locally: they work only on `vu.place` and would act on the real accounts.
- **The page gets the publishable key** from the backend, `GET /api/auth/config` (`frontend/src/main.ts`), not at build time, so one Docker image works with any Clerk instance. With `npm run dev` Vite forwards `/api` to the backend, so `.env` is enough. Clerk's guides suggest `VITE_CLERK_PUBLISHABLE_KEY`; this project does not read it.
- **Try it locally:** open `http://127.0.0.1:5173` and sign in through Clerk. The development instance has its own accounts, separate from production. Whether anyone may sign up, or only people approved from the waitlist, is a setting of the instance (Clerk Dashboard → Restrictions), not of the code; an account can also be added under Users.
- **Who may use the canvas:** a Clerk account with a verified address in `ALLOWED_EMAIL_DOMAINS` (`vu.lt` and its subdomains by default), without a `+` part. On the first request of a new person the backend asks the Clerk Backend API for the verified addresses and creates the local row (`resolveSessionUser` in `clerk.ts`, `upsertClerkUser` in `db/src/db.ts`); a row that already has the address, from the password sign-in, is linked instead. Without a Clerk session the answer is `401 unauthenticated`; a signed-in person who may not use the canvas gets `403` with `email_not_verified`, `email_not_allowed` or `banned`.
- **The page** (`frontend/src/App.vue`) waits for Clerk (`@clerk/vue`), asks `GET /api/auth/me`, then shows the canvas (`CanvasPage.vue`) or `components/AuthScreen.vue`: Sign in when signed out, and next to it the button of the instance's sign-up mode: Sign up (Clerk's sign-up form) in Open mode, Join the waitlist (`openWaitlist()`) in Waitlist mode, none in Invite-only mode. Clerk has no public getter for the mode, so it is read from `__internal_environment` of the loaded Clerk; if that moves in a later clerk-js, the page shows Sign up, whose form follows the mode itself; on `email_not_allowed` or `email_not_verified` a form that adds a VU address to the Clerk account and verifies it with Clerk's email code; otherwise the refusal and Clerk's `UserButton`. The API requests carry Clerk's token as `Authorization: Bearer` (`authFetch` in `auth.ts`), the WebSocket Clerk's `__session` cookie. The Lithuanian texts are in `texts.ts` (`authTexts`). Clerk's own windows (sign-in, waitlist, user menu and profile) are in Lithuanian through `clerkLocalization.ts`, passed to `clerkPlugin` in `main.ts`: Clerk ships no `lt-LT`, so only what this instance shows is translated and any other key falls back to English. Their look (deep bordo cards, white text and button, Space Grotesk titles, `logo.svg`) is `clerkAppearance.ts`, passed there too. The same logo uploaded in the Clerk Dashboard (`logo.png`) shows in the emails and on the Account Portal. `clerkLocalization.test.ts` checks every key and placeholder against Clerk's `enUS`; after an update of `@clerk/vue` new English strings may appear in the windows until they are added. The emails (codes, waitlist, invitations) are Clerk's templates, edited in the Clerk Dashboard → Customization → Emails (our Lithuanian ones are in `deploy/clerk-emails/`).
- **Everything needs a session:** every `/api` route except `GET /api/auth/me` and `GET /api/auth/config`, and the WebSocket. A new route is closed without saying so (`requireSession`, mounted in `backend/src/app.ts`); the user of a request is `sessionUser(res)`: the local `id`, the `role` and Clerk's `sessionId`. A request that changes something must also come from the page's origin (`sameOrigin`). For `curl`, take a token in the browser console of the signed-in page, `await Clerk.session.getToken()`, and send it as `Authorization: Bearer <token>`; it is valid for a minute. An administrator can send a Clerk API key (`ak_…`) instead, which lasts: `getIdentity` in `clerk.ts` gives it no `sessionId`, and `resolveSessionUser` refuses it unless the owner is an administrator ([deploy/README.md](../deploy/README.md#api-keys-for-administrators); for the development instance the same steps with `sk_test_…`).
- **Administrators** are the accounts whose verified addresses are in `ADMIN_EMAILS`: the backend gives the role at start and takes it from everybody else, and gives it when a listed address first signs in (to try the admin routes locally: put the address of your Clerk development account there, restart the backend). The routes are `/api/admin/*` in [api.md](api.md), the code is `backend/src/auth/admin.ts`. Blocking an account and `POST /api/admin/users/:id/sessions/end` revoke its Clerk sessions and close its live connections; the session counts come from Clerk too. When Clerk fails or takes more than 5 s, revoking answers `502 clerk_unavailable` (the live connections are closed anyway) and a count is `null`. Every action goes to the table `admin_log` (migrations 008, 009, 011), and locked areas are in `canvas_locks` (011). There are no admin screens yet.
- **The cooldown** (one pixel per person per `PIXEL_COOLDOWN_SECONDS`, FR-8) is checked by the server in the transaction that stores the pixel (`appendEvent` in `db/src/db.ts`), measured from the user's last event in the log; `backend/src/cooldown.ts` has its length and the state of a user. Administrators have none (FR-14). There is no other way around the cooldown. A retry of a pixel whose answer was lost carries the same `requestId` and gets the first pixel back instead of a `429` (same transaction, column `events.request_id` of migration 010, [api.md](api.md) "Retries").
- **Production** uses the production instance of Clerk (`pk_live_`/`sk_live_` in `app.env`, [deploy/README.md](../deploy/README.md)). Its sign-up mode is Open since 2026-12-18 (Waitlist from the launch on 2026-12-12): anybody may sign up, and the canvas opens for a verified VU address. In Waitlist mode a person approved in the Clerk Dashboard gets Clerk's invitation; so does a person invited under Users. The link of an invitation leads to the page itself, not to Clerk's Account Portal (which stays in English): the instance's sign-up path is `/sign-up` on the application domain (Clerk Dashboard → Paths → Sign-up; `paths.sign_up` of the instance config), so Clerk sends the person to `https://vu.place/sign-up?__clerk_ticket=…`. Its other links to signing in, the waitlist and after signing out of all sessions lead to `/` (`paths.sign_in`, `paths.waitlist`, `paths.after_sign_out_all`, [deploy/README.md](../deploy/README.md)). The backend serves the page there too (`app.ts`), and `App.vue` shows `components/SignUpScreen.vue`, Clerk's `<SignUp />` in Lithuanian, which reads the ticket itself: the address is already verified, so it asks only for a password. `/sign-up` without a ticket, or once signed in, becomes `/` (`signUpPage.ts`).
- **The rules and the privacy policy** (FR-26) are pages of their own outside the app, like the 404 page: `frontend/public/terms.html` and `privacy.html` (Lithuanian, look in `legal.css`), served at `/terms` and `/privacy` without a session by the backend (`LEGAL_PAGES` in `shared/src/legal.ts`, `app.ts`) and by the Vite dev server (`vite.config.ts`). They are linked under the sign-in card and the sign-up form (`components/LegalLinks.vue`), from the account menu (`TopBar.vue`) and from the footer of Clerk's windows (`termsPageUrl`, `privacyPageUrl` in `clerkAppearance.ts`). Clerk's sign-up form asks to tick consent to both: Clerk Dashboard → Compliance → Legal (`compliance.legal_consent` of the instance config: `enabled`, `terms_of_service_url`, `privacy_policy_url`, full addresses: `http://127.0.0.1:5173/terms` on the development instance, `https://vu.place/terms` in production). The privacy policy describes what this code does with personal data: change it together with the code (what is stored, the logs, the processors, what is kept after an account is deleted).
- **Accounts deleted in Clerk** are marked here (`users.deleted_at`, migration 015; nothing in the row is erased, and signing up again with the address clears the mark): by the webhook `POST /api/webhooks/clerk` when `CLERK_WEBHOOK_SIGNING_SECRET` is set, and by a check against Clerk's Backend API at every start (`backend/src/auth/clerk-deleted.ts`). Clerk cannot reach `localhost`, so locally only the check at start runs; the tests sign webhook bodies themselves (`clerk-deleted.test.ts`).
- **User 0** is a system user for the seed scripts: it has no address and no Clerk account, so nobody can sign in as it.
- **No addresses in the logs:** the account code logs user ids only.

### Without access to the Clerk Dashboard

Only the owner of the Clerk application "VU/place" sees its keys. A teammate does not need the Dashboard, only the development secret key:

1. Ask the owner for `CLERK_SECRET_KEY` of the **development** instance (`sk_test_…`). It comes in a private message or a password manager, never in git, an issue or a group chat.
2. Set up as usual (`npm install`, `npm run setup`), then put the key into `.env`: `CLERK_SECRET_KEY=sk_test_…`. `CLERK_PUBLISHABLE_KEY` is already there from `.env.example`.
3. `npm run dev`, open `http://127.0.0.1:5173` and sign up with your own `@vu.lt` address. The development instance takes anybody (sign-up mode "public", as production since 2026-12-18), the code comes by email. To try the admin routes, put that address into `ADMIN_EMAILS` and restart the backend.

The development key reaches only the development instance: its test accounts, not the people on `vu.place`. Still, it is a full key to that instance, so the owner rolls it (Dashboard → API keys) when someone leaves the team, and everybody updates `.env`. The owner can also add a teammate to the workspace in the Clerk Dashboard, then they copy the keys themselves.

## Database

- **Migrations:** `db/migrations/NNN_name.sql`, rules in [db/migrations/README.md](../db/migrations/README.md). `npm run setup` applies new ones.
- **Writers:** while the backend runs, it is the only process that writes to the database (ADR-0005). Run `db:seed:dev` with the backend stopped; reading (export, MCP) is fine at any time.
- **Inspect it:** through the MCP server (below), or `sqlite3 data/mifplace.db`.

### Another canvas size

The size is stored in the `canvas` table (default 128×128) and read at start, so restart the backend and reload the page after a change. Change it only on a new database: a position is `y * width + x`, so old pixels would move.

```bash
export DB_PATH=./data/canvas-200x100.db
npm run db:setup:dev -w db
node -e "require('better-sqlite3')(process.env.DB_PATH).prepare('UPDATE canvas SET width = ?, height = ?').run(200, 100)"
npm run dev
```

`DB_PATH` from the shell wins over `.env`, so only this terminal uses the new database.

### Seed a picture

Every pixel of a PNG becomes an event of user 0. The picture is not converted, so prepare it in the palette colors:

1. `npm run db:palette:export -w tools -- palette.hex`
2. In a pixel art editor such as [Image-to-Pixel](https://tezumie.github.io/Image-to-Pixel/editor/), import `palette.hex`, set the canvas size, export a PNG at scale 1.
3. `npm run db:seed:dev -w tools -- picture.png` (backend stopped).

The picture starts at the top left corner; the part outside the canvas is skipped. A color outside the palette stops the script before anything is written. Relative file names are taken from the directory the command is typed in. Seeding again paints over; recreate the database for an empty canvas.

### A demo history

The History mode (MP-49) needs a log that changes over time; a seeded picture has every pixel at the same moment. `db:seed:demo` makes a separate database with one:

```bash
npm run db:seed:demo -w tools            # data/history-demo.db; -- --replace to make it again
DB_PATH=./data/history-demo.db npm run dev
```

About 27 000 pixels of user 0 from 09:00 four days ago to ten minutes before the script ran:

- **The picture** is painted in this order: the Lithuanian flag and the sky on the first day, the sun, then the mountains, the grass and a MIF sign, a tree and a heart, "2026" on the last day.
- **The pace** is busy in the breaks between lectures and in the evening, and nearly still at night.
- **Stray pixels** in any color are painted over within an hour or so.
- **A purple raid** covers half of the sign on the third evening and is pushed back about three hours later.

The whole log plays in about 18 s at the default speed. The script never overwrites an existing file without `--replace`, so it cannot replace the database of `.env` by mistake. The picture is drawn for 128 × 128 and the palette of migration 003 (`tools/src/demo-history.ts`).

## MCP server

A read-only MCP server for Claude Code. It reads the database through `@mifplace/db` and does not need the backend to run.

- **Set up:** `npm run setup:mcp`, then restart Claude Code or reconnect the server with `/mcp`. It takes `DB_PATH` from `.env`.
- **Tools:** `canvas_size`, `palette`, `pixel_history` (events of one cell). **Resource:** `mifplace://schema` (the SQL schema).
- **Does not start:** an `.mcp.json` from before #52 points to `backend/data/`. Run `npm run setup:mcp -- --force`.

## Editor

VS Code with the Prettier (`esbenp.prettier-vscode`), ESLint (`dbaeumer.vscode-eslint`) and Vue (`Vue.volar`) extensions. `.vscode/` recommends them and turns on format on save with Prettier.

## Pull requests and CI

`main` is protected: work on a branch and open a pull request. CI runs `npm run check`, the build and the tests with coverage on every pull request, plus `npm audit`, CodeQL and an automatic Claude code review. The Docker image is built only when a pull request changes the Dockerfile or the dependencies (see [deploy/README.md](../deploy/README.md)).

- **Coverage** goes to [Codecov](https://codecov.io/gh/vu-mif-tldr/mifplace), one flag per workspace. Components and ignored entry points are in `codecov.yml`. The checks are informational and do not block merging.
- **Test results** (JUnit) go to Codecov Test Analytics, which shows failed, flaky and slow tests.
- **`package-lock.json` conflicts:** see [troubleshooting.md](troubleshooting.md).

### Versions

Every merge to `main` publishes the image `main` and `sha-<commit>`, but makes no version. A version `X.Y.Z` is released by hand: Actions → "Release" → Run workflow on `main`, with **patch_x_y_Z** (Z goes up), **minor_x_Y_z** (Y goes up, Z back to 0) or **major_X_y_z** (X goes up, Y and Z back to 0), counted from the last tag. It releases the head of `main` once its "Docker image" run is green.

The release adds the Docker tags `X.Y.Z` and `X.Y` to the image of that commit (no rebuild) and creates a git tag `vX.Y.Z` with a GitHub release listing the pull requests since the last one. Nothing in the code holds the version: the `version` of every `package.json` stays `1.0.0`, and the image does not know it. The image knows only its commit (the first 7 characters of the hash): the `commit` field of `GET /health` (`dev` outside a Docker build).

## Further reading

- [api.md](api.md): the HTTP and WebSocket contract.
- [load-test.md](load-test.md): the load test, its results and the limits it found.
- Requirements (FR, NFR): [Confluence](https://tldr-mif.atlassian.net/wiki/spaces/MP/pages/6193154).
- Architecture decisions (ADRs): [Confluence](https://tldr-mif.atlassian.net/wiki/spaces/MP/pages/9076737).
