# Quality

Quality in VU/place rests on five things: 886 automated tests that run on every pull request, coverage measured on every run, static checks on every pull request, a review of every pull request before it is merged into `main`, and a load test that measured the limits of the one-process design instead of guessing them. This chapter gives the numbers behind each, and the defects that are still open.

The numbers below were measured on 2026-12-14 on the code of `main` at commit `44d7021` (an Apple M5 Pro, Node 26.13.1; CI uses Node 24 from `.nvmrc`).

## Tests

All tests use [Vitest](https://vitest.dev/) and live next to the code they test (`src/**/*.test.ts`). `npm test` in the repository root runs the tests of every workspace one after the other. All 886 tests in 78 files passed. The whole run took 6 s on the wall clock.

| Workspace  | What it is                                  | Test files |   Tests | Vitest duration |
| ---------- | ------------------------------------------- | ---------: | ------: | --------------: |
| `shared`   | API schemas (zod), canvas geometry          |          3 |      45 |           0.1 s |
| `db`       | SQLite access, migrations                   |          3 |      63 |           0.2 s |
| `backend`  | Express server, WebSocket, accounts, admin  |         30 |     360 |           3.0 s |
| `frontend` | Vue app                                     |         35 |     366 |           0.8 s |
| `mcp`      | Read-only MCP server for development        |          1 |       8 |           0.3 s |
| `tools`    | Load test, seed and icon scripts, this book |          6 |      44 |           0.3 s |
| **Total**  |                                             |     **78** | **886** |                 |

### Kinds of tests

The tests are small and fast on purpose: no test needs a network service, a browser or a running database server. SQLite runs in memory (`:memory:`). Clerk is replaced by a small fake account provider.

| Kind                    | How it works                                                                                                                             | Example                                                                                                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                    | A pure function, no I/O                                                                                                                  | `shared/src/position.test.ts`: "fromPosition is the reverse of toPosition for every cell"                                                                                  |
| Database and migrations | The real migrations from `db/migrations/` applied to an in-memory SQLite database                                                        | `db/src/migrate.test.ts`: "rolls back a failing migration and keeps the previous version", "refuses a database newer than the code", "detects an edited applied migration" |
| HTTP, with the real app | `createApp()` builds the same Express app as production, listens on a local port, and the test sends real HTTP requests with `fetch`     | `backend/src/pixels.test.ts`: "POST /api/pixels - a fractional position returns 400"                                                                                       |
| WebSocket               | The real HTTP server and live server, real `ws` clients connected to it                                                                  | `backend/src/live/live-server.test.ts`: "sends a stored pixel to every connected client, the sender included"                                                              |
| Acceptance of a ticket  | A whole scenario of a requirement against the real app with the production defaults                                                      | `backend/src/rate-limit.test.ts`: "serves 1000 signed-in users opening the page and placing a pixel in one minute" (MP-167)                                                |
| Component               | A Vue component mounted with `@vue/test-utils` in a [happy-dom](https://github.com/capricorn86/happy-dom) document (13 files declare it) | `frontend/src/components/PaletteDock.test.ts`: "reports the colour that was clicked"                                                                                       |
| Client logic            | The page's API client and live connection with a fake `fetch` and a fake WebSocket                                                       | `frontend/src/live.test.ts`, `frontend/src/api.test.ts`                                                                                                                    |
| Tools                   | The measurements of the load test, checked on recorded samples                                                                           | `tools/src/load/summary.test.ts`                                                                                                                                           |

A test of an HTTP route is short. This one, from `backend/src/pixels.test.ts`, checks that the server refuses a position that is not a whole number:

```ts
test('POST /api/pixels - a fractional position returns 400', async () => {
  const response = await fetch(`${BASE_URL}/api/pixels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pos: 1.5, colorIndex: 0 }),
  });
  assert.strictEqual(response.status, 400);
});
```

There are no end-to-end tests in a real browser, and no test signs in through the real Clerk: both would need Clerk test accounts and a browser in CI. Testing on real phones is still open (MP-144, see [Known limitations](#known-limitations)).

## Coverage

Line coverage is 94.6 % in the product code that Codecov counts, and every workspace reports it on every CI run. `npm run test:coverage` runs the same tests with V8 coverage and writes `<workspace>/coverage/lcov.info`; CI uploads one report per workspace to [Codecov](https://codecov.io/gh/vu-mif-tldr/mifplace), each with its own flag. The badge in `README.md` shows the total.

| Workspace  | Lines, all files | Branches, all files | Lines, as Codecov counts | Branches, as Codecov counts |
| ---------- | ---------------: | ------------------: | -----------------------: | --------------------------: |
| `shared`   |           94.6 % |              80.0 % |                   94.6 % |                      80.0 % |
| `db`       |           93.7 % |              94.2 % |                   97.9 % |                      96.4 % |
| `backend`  |           84.4 % |              81.4 % |                   93.6 % |                      88.4 % |
| `frontend` |           93.8 % |              89.7 % |                   94.5 % |                      90.1 % |
| `mcp`      |           76.2 % |             100.0 % |                  100.0 % |                     100.0 % |
| `tools`    |           34.6 % |              25.0 % |                   54.0 % |                      47.4 % |

"As Codecov counts" leaves out the files listed under `ignore` in `codecov.yml`: the entry points (`backend/src/server.ts`, `backend/src/boot.ts`, `frontend/src/main.ts`, `mcp/src/server.ts`) and the scripts run by hand (`tools/src/load/run.ts`, `seed-png.ts` and others). They only wire parts together or start a process, and no unit test loads them. Across the five product workspaces (`shared`, `db`, `backend`, `frontend`, `mcp`) that gives 94.6 % of lines and 90.1 % of branches; with every file counted, 90.1 % and 86.7 %. `tools` is low because its command-line runners (the load test runner, the build of this book) are tested by running them, not by unit tests.

Codecov also splits the coverage by part of the system (`component_management` in `codecov.yml`: HTTP API, live updates, storage, accounts, canvas UI, API client, MCP server, dev tools). It comments on every pull request with the coverage of the changed lines; the target for them is 70 %. The Codecov checks are informational: they do not block a merge. CI also uploads JUnit reports to Codecov Test Analytics, which lists failed, flaky and slow tests.

## Continuous integration

Every pull request runs the same checks as a developer's `npm run check`, plus the build, the coverage, a dependency audit, a code scan and an automatic code review. Four GitHub Actions workflows are in `.github/workflows/`; CodeQL runs as GitHub's default setup.

```mermaid
%%{init: {"flowchart": {"rankSpacing": 30, "nodeSpacing": 18, "padding": 6}, "themeVariables": {"fontSize": "17px"}}}%%
flowchart LR
    PR(["Pull<br/>request"]) --> CHK["CI: checks,<br/>build, tests"]
    PR --> SEC["Audit,<br/>CodeQL"]
    PR --> AI["Claude<br/>review"]
    CHK --> HUM("Team<br/>review")
    SEC --> HUM
    AI --> HUM
    HUM -->|"merge"| MAIN[("main")]
    MAIN --> IMG["Image<br/>published"]
    IMG -.->|"by hand"| REL["Release<br/>X.Y.Z"]
```

| Workflow                                      | Runs on                                                                        | What it does                                                                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| CI (`ci.yml`), job "Typecheck, lint, …"       | every pull request, every push to `main`                                       | `npm ci`, typecheck, lint, format check, build, tests with coverage, Codecov uploads (coverage and JUnit). Time limit 10 min.    |
| CI (`ci.yml`), job "Dependency audit"         | the same                                                                       | `npm audit --audit-level=high`: fails on a known vulnerability of high or critical severity                                      |
| Docker image (`docker.yml`)                   | pull requests that change the Dockerfile or dependencies; every push to `main` | Builds the production image for `linux/amd64`; on `main` publishes it to GitHub Container Registry as `main` and `sha-<commit>`  |
| Release (`release.yml`)                       | by hand, on `main`                                                             | Tags the already published image of the head of `main` as `X.Y.Z` and `X.Y` (no rebuild) and creates the GitHub release `vX.Y.Z` |
| Claude Code Review (`claude-code-review.yml`) | every pull request opened, updated or reopened                                 | Runs the `code-review` plugin of Claude Code on the whole pull request and posts its findings as inline comments                 |
| CodeQL (GitHub default setup)                 | every pull request, every push to `main`, weekly                               | Static security analysis of the JavaScript, TypeScript and workflow files                                                        |

The ten CI runs on `main` before 2026-12-14 took between 1.5 and 2.3 minutes each; a Docker image build took about 1 minute.

## Code review and branching

No change reaches `main` without a pull request and an approving review. `main` is protected on GitHub with these rules:

- a pull request is required, with **one approving review**; a new push dismisses an earlier approval;
- every review conversation must be resolved before the merge;
- force pushes and deleting `main` are not allowed;
- the rules apply to repository administrators too; one maintainer account may bypass the review requirement.

Every task gets its own short-lived branch (`feature/…`, `fix/…`, `docs/…`, usually with its Jira key, such as `…/MP-164-ws-buffer-memory`) and one pull request; the branch is deleted after the merge. By 2026-12-14, 122 pull requests had been merged. The reviewer sees the result of CI, the Codecov comment and the inline comments of the automatic review in the pull request. The workflow for developers is in [Development](../../development.md#pull-requests-and-ci).

## Static checks

Three tools check the code before any test runs. Each runs for every workspace, and CI fails if any of them fails.

| Check      | Tool and settings                                                                                                                                                                           | Command                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Types      | TypeScript 6 with `"strict": true` (`tsconfig.base.json`), `vue-tsc` for the Vue files. The API types come from the zod schemas in `shared`, so the backend and the page share one contract | `npm run typecheck`    |
| Lint       | ESLint 10 with the recommended rules of ESLint and of `typescript-eslint`; unused variables and `any` are warnings (`eslint.shared.mjs`)                                                    | `npm run lint`         |
| Formatting | Prettier 3 (`.prettierrc`: single quotes, 100 characters a line), for code and Markdown alike                                                                                               | `npm run format:check` |

On 2026-12-14 all three passed with no error and no warning. Typecheck of all six workspaces took 4 s.

## Performance

The load test showed that one Node process on one CPU serves 2000 users with a wide margin. It found one bottleneck, the page load of all users at once, which was then halved (MP-165). The full report is [Load test report](../../load-test.md) (Appendix B); this section is its summary.

**The load model** (MP-66): 2000 users, each placing one pixel a minute (the cooldown), 32.8 pixels a second. Every user loads the page once; all 2000 reload at the same moment, as after a deploy; all 2000 pages hold the WebSocket open. That is four times the 500 connections and above the 25 pixels a second of NFR-3. The tool is [k6](https://grafana.com/docs/k6/latest/); the server is the production build with the production limits. The runs used a local process, Docker limited to 1 CPU and 1 GiB, and the production VM reached through Cloudflare and Caddy.

| Measure                                      | Target            | Measured                                                         |
| -------------------------------------------- | ----------------- | ---------------------------------------------------------------- |
| `POST /api/pixels` p95, 2000 users, 1 CPU    | under 100 ms      | 2.5 ms; 28.6 ms with 2000 WebSockets open                        |
| `POST /api/pixels` p95 on the VM, end to end | under 100 ms      | 48.2 ms, about 40 ms of it the network to the VM                 |
| Failed requests, steady load                 | none              | none                                                             |
| Delivery of a pixel to other pages, p95      | under 5 s (NFR‑1) | 61 ms with 2000 sockets in 1 CPU                                 |
| CPU for the steady load                      | not set           | 8 % of one core; 22 % with the 2000 sockets                      |
| Headroom of the pixel path                   | not set           | 3200 pixels a second with 2000 sockets, about 100 times the load |

The latency of a pixel stays far below the target in every setting:

```mermaid
%%{init: {"xyChart": {"width": 760, "height": 340}, "themeVariables": {"xyChart": {"plotColorPalette": "#7a003f, #e0a100", "backgroundColor": "#ffffff"}}}}%%
xychart-beta
    title "POST /api/pixels p95 (ms), target 100 ms"
    x-axis ["Docker, steady", "Docker, 2000 sockets", "VM, steady", "VM, 1400 sockets"]
    y-axis "p95 latency (ms)" 0 --> 120
    bar [2.5, 28.6, 48.2, 87.1]
    line [100, 100, 100, 100]
```

The bars are the measured p95, the line is the target. The VM figures include about 40 ms of network between the test machine and the VM.

**The bottleneck: all pages at once (MP-165).** When all 2000 pages load at the same moment, the single event loop is busy for about a second. Before MP-165 most of that time went into `GET /api/canvas`, which built and serialized the 16 384 cells again for every request. Since MP-165 the server serializes and gzips the snapshot once per change and sends the same bytes to every request. In the same spike (Docker, 1 CPU, two runs each) the pages were complete about twice as fast and the loop was blocked half as long:

```mermaid
%%{init: {"xyChart": {"width": 760, "height": 340}, "themeVariables": {"xyChart": {"plotColorPalette": "#7a003f, #e0a100", "backgroundColor": "#ffffff"}}}}%%
xychart-beta
    title "2000 page loads at once, Docker 1 CPU (ms)"
    x-axis ["Before, run 1", "Before, run 2", "MP-165, run 1", "MP-165, run 2"]
    y-axis "Milliseconds" 0 --> 1600
    bar [1452, 1560, 741, 986]
    line [1378, 1548, 679, 932]
```

The bars are the page load p95, the line is how long the event loop was blocked.

**Memory of the WebSocket queues (MP-164).** With slow clients, each of the 2000 sockets kept its own copy of every queued batch, three bytes reserved per character. In a reproducible test that took 606 to 741 MiB of Buffers. Since MP-164 the server turns each batch into one Buffer and sends that to every socket: 1 to 4 MiB of Buffers in the same test, RSS 119 to 139 MiB instead of 413 to 731 MiB. A budget, `WS_MAX_BUFFERED_TOTAL` (64 MiB), now bounds all the queues together. The container limit went from 1 to 2 GiB to leave room for the kernel's TCP buffers.

**Cloudflare's limit and the polling fallback (MP-163).** On the VM, Cloudflare accepted only about 1300 to 1480 WebSockets from one client address and answered the rest with `503` itself. A lecture hall behind one campus NAT address could meet that. Since MP-163 a page whose socket is refused three times polls `GET /api/events` every 2 to 4 s instead and tries the socket again every 30 to 60 s. In a local test with 600 of 2000 users refused, every user was served and no event was missed; the oldest polled event was at most 4.0 s old, within the 5 s of NFR-1.

## Known limitations

These defects and gaps are known and not yet fixed. Each has a ticket in Jira (project MP); GitHub Issues are not used, and none is open there.

| Ticket | Limitation                                                                                                                                                    | Effect                                                                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| MP‑73  | No regular backup outside the server. The database is copied by hand before every update ([Operations](operations.md#backups-and-restore))                    | NFR-5 (a daily backup kept off the server) is not met                                  |
| MP‑163 | How many public addresses eduroam at VU uses, and whether it gives IPv6, is not known. The polling fallback has not been run through Cloudflare on the VM yet | A full lecture hall may be served by polling (up to 4 s late) instead of the WebSocket |
| MP‑159 | The canvas cannot be reached and used with the keyboard alone                                                                                                 | Not accessible without a pointer                                                       |
| MP‑157 | On small phones the loupe covers the chosen cell; a second tap picks a neighbouring cell instead of placing                                                   | A pixel can land one cell off on small screens                                         |
| MP‑160 | Some tap targets on phones (the colour swatches, sign-out) are smaller than 44 px                                                                             | Harder to hit on a phone                                                               |
| MP‑144 | The page has not yet been tested on a real iPhone and a real Android phone                                                                                    | Phone-only defects may remain                                                          |
| MP‑152 | There is no administration page: administrators call `/api/admin` from the browser console ([Administrator guide](admin-guide.md))                            | Administration needs some technical skill                                              |
| MP‑46  | No error monitoring or alerting beyond the container's health check and the logs                                                                              | An outage is noticed by people, not by an alert                                        |
| MP‑45  | Deploying is a manual step on the server after the image is published                                                                                         | A release needs the server owner                                                       |
| MP‑63  | `GET /api/canvas` sends every cell as JSON: 38 KiB for 128×128, about 244 times more for 2000×2000                                                            | A much larger canvas needs a compact format first                                      |
| none   | The Content-Security-Policy only forbids framing (`frame-ancestors 'none'`); a full policy needs testing with the frontend first (`deploy/Caddyfile`)         | A cross-site scripting bug, if one existed, would not be contained by CSP              |
| none   | Branch protection requires a review but no status check: a red CI shows in the pull request but does not lock the merge button                                | The reviewer must look at CI before approving                                          |
