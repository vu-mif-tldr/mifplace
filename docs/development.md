# Development

Everything needed to work on mifplace locally. Production: [deploy/README.md](../deploy/README.md). API contract: [api.md](api.md).

## Setup

Node 24.7 or newer (`.nvmrc`; the accounts use `crypto.argon2`) and npm 11+. Run everything from the repository root.

```bash
nvm use
npm install
npm run setup   # .env from .env.example, creates data/mifplace.db
npm run dev     # backend on :3000, frontend on :5173
```

`npm run setup` is safe to repeat: it keeps an existing `.env` and only applies new migrations.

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
| `tools`    | Development-only scripts (seed, palette export, pixel rain), not in the Docker image      |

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
| `npm run dev:pixel-rain -w tools -- [n] [s]`    | `n` random pixels a second for `s` s through the running backend (8 and 30)        |
| `npm run icons -w tools`                        | Writes the favicons and app icons from the grid in `tools/src/app-icon.ts`         |
| `npm run setup:mcp`                             | Creates `.mcp.json` for this checkout (`-- --force` overwrites it)                 |

Frontend tests run in Node. A test of a Vue component (`frontend/src/**/*.vue`) mounts it with `@vue/test-utils` and starts with `// @vitest-environment happy-dom` to get a DOM; happy-dom measures nothing, so stub `ResizeObserver` and `getBoundingClientRect` (see `CanvasView.test.ts`).

## Settings (`.env`)

There is one `.env` in the root (copy of `.env.example`). The backend, `db:setup`, the tools and the MCP server all read it. Variables from the shell, Docker or `.mcp.json` win over the file.

| Variable                 | Default     | Meaning                                                                  |
| ------------------------ | ----------- | ------------------------------------------------------------------------ |
| `DB_PATH`                | none        | SQLite file, required. A relative path is taken from the repository root |
| `PORT`                   | `3000`      | Backend port                                                             |
| `HOST`                   | `127.0.0.1` | Backend address; `0.0.0.0` in Docker                                     |
| `PIXEL_COOLDOWN_SECONDS` | `60`        | One pixel per person per this many seconds; `0` turns the cooldown off   |
| `WS_*`                   | see below   | Live updates over WebSocket                                              |

The WebSocket settings (`WS_BATCH_MS`, `WS_IDLE_PING_MS`, `WS_PONG_TIMEOUT_MS`, `WS_LIVENESS_CHECK_MS`, `WS_MAX_CONNECTIONS`, `WS_MAX_CONNECTIONS_PER_USER`, `WS_MAX_BACKLOG`, `WS_MAX_BUFFERED_BYTES`, `WS_ALLOWED_ORIGINS`) are described in `.env.example`; the defaults are those of [api.md](api.md). A value that is not a positive integer stops the server at start. `PIXEL_COOLDOWN_SECONDS` takes a whole number from 0 to 86400; anything else stops the server too. It is the cooldown until an administrator sets another one (`POST /api/admin/cooldown` in [api.md](api.md)), which is stored in the database and wins from then on. `TRUST_PROXY`, `PUBLIC_URL`, `ALLOWED_EMAIL_DOMAINS`, `MAIL_PER_HOUR` and the SMTP settings are described there too.

**Limits.** The `RATE_LIMIT_*` settings count requests per IP and, for the routes with a session, per user (`*_PER_USER_*`); the table is in [api.md](api.md). The body size limits are fixed in `backend/src/request-limits.ts`. A refused request (`429`, `413`, a refused live connection) leaves one line in the backend log, `Refused 429 POST /api/pixels: RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE, user 1`, at most once a minute per client and limit (`backend/src/rejections.ts`). A new limit gets its setting name as the first argument of `limiter()` or `perUser()` in `rate-limits.ts`, which is what the log line shows. To place many pixels locally (`dev:pixel-rain`), raise `RATE_LIMIT_PIXELS_PER_MINUTE` and `RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE` in `.env`, besides taking away the cooldown (below).

## Accounts

Sign-in with an email address and a password, `/api/auth/*` in [api.md](api.md). The code is in `backend/src/auth/`, the tables (`users`, `sessions`, `email_tokens`) in migration 007.

- **Sign in locally:** with the development account, `DEV_USER_EMAIL` and `DEV_USER_PASSWORD` in `.env` (the values of `.env.example` work). The backend creates it at start, already confirmed. A checkout with an older `.env` needs these two lines copied from `.env.example`. Production refuses to start with them.
- **Try the registration:** open the page and register any `@vu.lt` address. Without `SMTP_HOST` the email is printed in the backend console; open its link to confirm the address, then sign in.
- **The link points to the backend** (`http://localhost:3000/#/verify/...`), which serves the built frontend. With `npm run dev` either open the same address on port 5173, or set `PUBLIC_URL=http://127.0.0.1:5173` in `.env`.
- **The page** (`frontend/src/App.vue`) asks `GET /api/auth/me` and shows the sign-in screens (`components/AuthScreen.vue`) or the canvas (`CanvasPage.vue`). The request code is in `auth.ts`, the links of the emails in `route.ts`, the Lithuanian texts in `texts.ts`.
- **Everything needs a session:** every `/api` route except `/api/auth/*`, and the WebSocket. A new route is closed without saying so (`requireSession` in `backend/src/app.ts`); the user of a request is `sessionUser(res)`. `curl` and scripts sign in first, as `tools/src/pixel-rain.ts` does.
- **Administrators** are the verified accounts whose addresses are in `ADMIN_EMAILS` (to try the admin routes locally: `ADMIN_EMAILS=dev@vu.lt`, restart the backend). The routes are `/api/admin/*` in [api.md](api.md), the code is `backend/src/auth/admin.ts`, every action goes to the table `admin_log` (migrations 008, 009, 011), and locked areas are in `canvas_locks` (011). There are no admin screens yet.
- **The cooldown** (one pixel per person per `PIXEL_COOLDOWN_SECONDS`, FR-8) is checked by the server in the transaction that stores the pixel (`appendEvent` in `db/src/db.ts`), measured from the user's last event in the log; `backend/src/cooldown.ts` has its length and the state of a user. Administrators have none (FR-14). `dev:pixel-rain` places many pixels a second, so it needs the development account to be an administrator (`ADMIN_EMAILS=dev@vu.lt`) or `PIXEL_COOLDOWN_SECONDS=0`, then a restart of the backend; it checks this and stops with a hint otherwise. There is no other way around the cooldown. A retry of a pixel whose answer was lost carries the same `requestId` and gets the first pixel back instead of a `429` (same transaction, column `events.request_id` of migration 010, [api.md](api.md) "Retries").
- **Production** needs `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` (pk_live_/sk_live_). Sign-ups are in Clerk's waitlist mode: the page offers "Join the waitlist" (`openWaitlist()` of Clerk), and an approved person gets Clerk's invitation.
- **Accounts deleted in Clerk** are emptied here (address and Clerk link gone, pixels kept): by the webhook `POST /api/webhooks/clerk` when `CLERK_WEBHOOK_SIGNING_SECRET` is set, and by a check against Clerk's Backend API at every start (`backend/src/auth/clerk-deleted.ts`). Clerk cannot reach `localhost`, so locally only the check at start runs; the tests sign webhook bodies themselves (`clerk-deleted.test.ts`).
- **User 0** is a system user for the seed scripts: it has no email and no password, so nobody can sign in as it.
- **No addresses in the logs:** the account code logs user ids only.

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

Every merge to `main` publishes the image `main` and `sha-<commit>`, but makes no version. A version `X.Y.Z` is released by hand: Actions → "Release" → Run workflow on `main`, with **patch** (Z goes up), **minor** (Y goes up, Z back to 0) or **major** (X goes up, Y and Z back to 0), counted from the last tag. It releases the head of `main` once its "Docker image" run is green.

The release adds the Docker tags `X.Y.Z` and `X.Y` to the image of that commit (no rebuild) and creates a git tag `vX.Y.Z` with a GitHub release listing the pull requests since the last one. Nothing in the code holds the version: the `version` of every `package.json` stays `1.0.0`, and the image does not know it. The image knows only its commit (the first 7 characters of the hash): the `commit` field of `GET /health` (`dev` outside a Docker build).

## Further reading

- [api.md](api.md): the HTTP and WebSocket contract.
- [requirements.md](requirements.md): FR and NFR.
- Architecture decisions (ADRs): [Confluence](https://tldr-mif.atlassian.net/wiki/spaces/MP/pages/9076737).
