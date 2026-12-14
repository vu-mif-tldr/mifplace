# Projektas

VU/place was built by six first-year students of the Faculty of Mathematics and Informatics in 76 days: from the first commit on 2026-10-03 to the hand-in on 2026-12-18. It went live at https://vu.place on 2026-12-12. This chapter covers who did what, the timeline, how the team worked, the numbers, what was left out and what the team learned.

## Komanda ir vaidmenys

Six people built VU/place. The table gives the main area of each person and what they answered for.

| Member              | Role                            | Responsible for                                              |
| ------------------- | ------------------------------- | ------------------------------------------------------------ |
| Titas Mockevičius   | Product Owner, frontend         | The requirements, and that what is built meets them          |
| Renatas Podberiozko | Frontend                        | That the frontend and the backend work together              |
| Lukas Vielius       | Backend                         | Programming and ideas for the product                        |
| Rokas Petronis      | Backend                         | Programming and ideas for the product                        |
| Lukas Petkevičius   | Backend, documentation          | Documenting the project                                      |
| Dmitrij Kosmakov    | Project coordinator, full stack | Communication in the team, the deadlines, the infrastructure |

Two AI assistants are also listed in the README; they are described in [How we worked](#kaip-dirbome).

## Laiko juosta

Work ran from a requirements draft on 2026-10-03 to a public launch on 2026-12-12, then a load test and documentation until the hand-in on 2026-12-18. The table and the chart are built from the merge dates of the pull requests on GitHub, the Jira sprints and the dates on the Confluence pages.

| Phase                     | Dates (2026)    | What happened                                                                                                                                             | Source                         |
| ------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Requirements and kick-off | 2–9 Oct         | Requirements draft v0.1 (26 FR, 15 NFR), repository, Jira project with 8 epics, Git workflow and Definition of Done (MP-17)                               | Git, Jira Sprint 0, Confluence |
| Walking skeleton          | 9–15 Oct        | Backend and frontend skeletons (MP-52, MP-53), CI (MP-19), SQLite data model (MP-24), Express (MP-65), palette and click to paint (MP-20 to MP-22)        | Pull requests #9 to #17        |
| Research and prototypes   | 11–22 Oct       | Working prototype on 2026-10-16; four transports prototyped and load-tested (MP-34); WebSocket chosen (ADR-0003); VU IT refused the VU sign-in            | #27, Confluence ADR-0002, 0003 |
| Canvas from the server    | 15–23 Oct       | Canvas and pixel API (MP-31, MP-32), history log (MP-47), zoom and pan (MP-27), npm workspaces, Docker image and a demo deployment (MP-56)                | #18 to #31                     |
| Contract and foundations  | 25–30 Oct       | API contract (MP-74), MCP server (MP-102), shared zod schemas (MP-103), palette and canvas size from the server, canvas snapshot in memory (MP-85)        | #36 to #56                     |
| Live updates              | 30 Oct – 12 Nov | WebSocket gateway and liveness (MP-96), broadcast, catch-up after a drop and reconnect (MP-35, MP-36)                                                     | #57, #61, #67                  |
| Look and feel             | 11–19 Nov       | Landing page with a waitlist on vu.place (MP-106), new canvas page (MP-77), loupe, touch gestures (MP-29), VU bordo design (MP-149); v0.4.0 and v0.4.1    | #63 to #76, #81, releases      |
| Own sign-in               | 17–27 Nov       | E-mail and password accounts (ADR-0007, MP-39), sign-in screens, a session for every route, admin blocking (MP-148); four pull requests in `feature/auth` | #77 to #80, #82                |
| MVP                       | 1–8 Dec         | Cooldown enforced by the server (MP-40), countdown (MP-41), abuse limits (MP-42), safe retries (MP-71); six pull requests in `feature/mvp`                | #87 to #93                     |
| Admin API                 | 9–10 Dec        | Lock areas and restore an area to a past moment (MP-153)                                                                                                  | #95                            |
| Launch                    | 12 Dec          | Sign-in moved to Clerk (#99); `feature/launch`: Cloudflare proxy, Clerk's waitlist instead of the landing page, demo removed                              | #99 to #103                    |
| Brand and polish          | 12–13 Dec       | Own icon and sign, Clerk windows and e-mails in Lithuanian, phone held sideways (MP-155)                                                                  | #98, #105 to #122              |
| Load test and follow-ups  | 13–14 Dec       | 2000 users measured locally and on the production VM (MP-66); fixes MP-165, MP-166, MP-151, MP-167, MP-163, MP-164                                        | #123 to #129, Confluence       |
| History mode, v0.5.0      | 14 Dec          | The timelapse played back on the page from the event log (FR-20, MP-49, MP-111); release v0.5.0 deployed the same evening                                 | #130, #131, release v0.5.0     |
| Documentation             | 14–18 Dec       | This book                                                                                                                                                 | Git                            |

```mermaid
---
config:
  gantt:
    fontSize: 14
    sectionFontSize: 14
    barHeight: 20
    barGap: 4
    leftPadding: 95
    rightPadding: 40
---
gantt
  todayMarker off
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  tickInterval 1week
  section Start
  Requirements, Sprint 0            :s0, 2026-10-02, 2026-10-09
  Walking skeleton, Sprint 1        :s1, 2026-10-09, 2026-10-15
  section Foundations
  Prototypes, transport (MP-34)     :p1, 2026-10-11, 2026-10-22
  Canvas from the server, Docker    :p2, 2026-10-15, 2026-10-23
  API contract, shared types, MCP   :p3, 2026-10-25, 2026-10-30
  section Features
  Live updates over WebSocket       :f1, 2026-10-30, 2026-11-12
  New look, phone gestures, v0.4    :f2, 2026-11-15, 2026-11-19
  Own sign-in (feature/auth)        :f3, 2026-11-17, 2026-11-27
  Cooldown, limits (feature/mvp)    :f4, 2026-12-01, 2026-12-08
  Admin API, lock and restore       :f5, 2026-12-09, 2026-12-10
  section Launch
  Launch on vu.place                :milestone, m1, 2026-12-12, 0d
  Brand, Lithuanian Clerk, phones   :l2, 2026-12-12, 2026-12-14
  Load test MP-66 and fixes         :l3, 2026-12-13, 2026-12-15
  History mode, v0.5.0              :milestone, m3, 2026-12-14, 0d
  Documentation                     :l4, 2026-12-14, 2026-12-18
  Hand-in                           :milestone, m2, 2026-12-18, 0d
```

### Planas ir tikrovė

The plan existed in three places: the requirements draft, the Confluence home page of the project and the Jira sprints. The table compares them with what happened.

| Plan (dates in 2026)                             | Planned        | Actual                               | Difference                             |
| ------------------------------------------------ | -------------- | ------------------------------------ | -------------------------------------- |
| Public launch (requirements v0.1, "Apribojimai") | Mid-November   | 12 Dec                               | About 4 weeks late                     |
| Prototype (Confluence home)                      | 16 Oct         | 16 Oct                               | On time                                |
| Soft deadline (Confluence home)                  | 8 Dec          | MVP merged into `main` 8 Dec         | On time for the MVP                    |
| Hard deadline (Confluence home)                  | 22 Dec         | Launch 12 Dec                        | 10 days early                          |
| Sprint 0, kick-off                               | 2–9 Oct        | Closed 9 Oct                         | On time                                |
| Sprint 1, "Walking skeleton"                     | 9–15 Oct       | Closed 15 Oct                        | On time                                |
| Sprint 2                                         | 15–22 Oct      | Closed 23 Oct                        | 1 day late                             |
| Sprint 3, "Realtime updates"                     | 23–30 Oct      | Goal merged 12 Nov, closed 29 Nov    | Goal 13 days late, sprint open 5 weeks |
| Sprint 4, "Cooldown + rate limit"                | 29 Nov – 6 Dec | Goal merged 8 Dec, sprint still open | Goal 2 days late                       |

Sprints lasted one week. Sprint 3 is the outlier: its goal, live updates, took a snapshot with a checkpoint, a gateway, broadcast, catch-up and reconnect (pull requests #56, #57, #61 and #67), merged over three weeks. It stayed open five weeks because the team had to pause the project for other university work. Sprint 4 started on the day Sprint 3 closed, and no sprint was started after it.

## Kaip dirbome

Every change started as a Jira task, went through a branch and a reviewed pull request, and reached the server as a Docker image built from `main`.

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart LR
  subgraph work["1. Work"]
    direction TB
    J["Jira task<br/>MP-nn"] --> B["One branch<br/>per task"] --> PR["Pull<br/>request"]
  end
  subgraph check["2. Checks"]
    direction TB
    CI["CI: types, lint,<br/>build, tests,<br/>audit, CodeQL"] ~~~ R["Claude code<br/>review, a<br/>teammate's<br/>approval"]
  end
  subgraph merge["3. Merge"]
    direction TB
    I["Integration<br/>branch for a<br/>larger feature"] -.-> M["Protected<br/>main"]
  end
  subgraph ship["4. Ship"]
    direction TB
    D["Docker image<br/>on GHCR"] --> S["Deploy by<br/>hand on<br/>the VPS"] --> V["vu.place"]
  end
  work --> check --> merge --> ship
```

### Jira

The backlog lived in the Jira project MP. It started on 2026-10-07 with 8 epics (setup, canvas UI, backend, real-time updates, authentication and cooldown, deployment, history and timelapse, documentation) and got 9 more on 2026-11-15 for ideas after the launch, such as a time machine, a heat map and a faculty display. Stories are written from the user's side ("As a student, I can zoom and pan the canvas"). Branches, commits and pull requests name their task, for example `MP-40: One pixel per person per cooldown`. Changes without a task are marked `[nojira]`.

### Confluence

Confluence held what had to be decided and kept: the course task, the tech stack, the Git and Jira workflow with the Definition of Done (merged into `main`, checks green, acceptance criteria met), the requirements from v0.2 on, and eight architecture decision records (ADR-0001 to ADR-0008). The results of the load test have their own page with recommendations; the full report is the appendix [Load test report](../../load-test.md). Documents that change with the code (API, setup, runbook) live as Markdown in the repository instead.

### GitHub

- **One branch per task**, named after the Jira key: `feature/MP-40-cooldown`, `fix/...` for bugs, `docs/...` for documentation.
- **`main` is protected.** No direct pushes; a pull request needs one approving review.
- **Integration branches** collected a larger feature before it reached `main`: `feature/auth` (4 pull requests, merged on 2026-11-27), `feature/mvp` (6, on 2026-12-08) and `feature/launch` (3, on 2026-12-12). Each could be reviewed in small steps, and `main` got the feature in one piece.
- **CI** (GitHub Actions) runs on every pull request: typecheck, lint, Prettier, the build and all tests with coverage to Codecov, plus `npm audit` and CodeQL. The Docker image is built in a pull request only when the Dockerfile or the dependencies change.
- **Automated code review.** Since 2026-10-21 (#23) every pull request also gets a review by Claude through `anthropics/claude-code-action`, posted as comments.
- **Images and releases.** Every merge to `main` publishes the image `ghcr.io/vu-mif-tldr/mifplace:main`. A version is released by hand from the Actions tab. The server only pulls images; the update steps are in the [Deployment runbook](../../../deploy/README.md).

### Komunikacija

The team met in person and talked in the university's Microsoft Teams. Tasks, their discussion and their state lived in Jira; decisions and requirements in Confluence; code discussions in the pull requests on GitHub.

### DI asistentai

The README lists two more team members: Klaudija Antropikienė and Gėpėtė Openaitytė. These are the team's names for Claude (Anthropic) and ChatGPT (OpenAI). They were tools, not members.

- **Claude Code** wrote and changed code from a Jira task. Several agents could work at the same time, each in its own Git worktree on its own branch, so their changes did not mix. This book was also drafted that way, one chapter per agent.
- **The code review on GitHub** is Claude too (see above): it reads every pull request and comments on it.
- **An MCP server** (`mcp/`, MP-102, 2026-10-28) lets an assistant look into the SQLite database of a developer's checkout. It opens the file read-only, so it can never change the event log, and offers the tools `canvas_size`, `palette` and `pixel_history` (the events of one cell) and the SQL schema as a resource. A question such as "who painted cell (12, 40) and when" is answered without writing SQL.

Beyond the code, the team used assistants for consultations, for learning and advice, and to automate routine tasks. The models came from OpenAI (ChatGPT), GitHub Copilot, Anthropic (Claude) and Hermes. Whatever an assistant wrote went through the same pull request, review and CI checks as any other change.

## Skaičiais

The numbers are for the whole team and were taken on 2026-12-14, on `main` at commit `44d7021` unless stated otherwise.

| Measure                                   | Value                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------- |
| Days from the first commit to the launch  | 70 (2026-10-03 to 2026-12-12)                                              |
| Days from the first commit to the hand-in | 76                                                                         |
| Commits                                   | 581 on all branches (464 without merge commits); 341 reachable from `main` |
| Pull requests                             | 129 opened, 122 merged (109 into `main`, 13 into integration branches)     |
| Jira issues                               | 158, of them 17 epics; 103 closed (22 as Won't fix), 55 open               |
| Confluence pages                          | 23, of them 8 ADRs                                                         |
| Automated tests                           | 886 tests in 78 files, all passing (Vitest)                                |
| Database migrations                       | 16                                                                         |
| Tagged releases                           | 3 (v0.4.0 on 2026-11-15, v0.4.1 on 2026-11-16, v0.5.0 on 2026-12-14)       |

Lines of code by workspace: files `.ts`, `.vue`, `.css`, `.sql`, `.js`, `.mjs` and `.html` tracked in Git, without `package-lock.json`. Tests are the `*.test.ts` files.

| Workspace  | What                                | Code lines | Test lines |
| ---------- | ----------------------------------- | ---------: | ---------: |
| `frontend` | Vue app                             |      6 372 |      4 741 |
| `backend`  | Express server, HTTP API, WebSocket |      3 992 |      6 820 |
| `tools`    | Seeding, palette export, load test  |      2 554 |        663 |
| `db`       | SQLite access and the 16 migrations |      1 519 |      1 440 |
| `shared`   | API schemas and canvas geometry     |        556 |        344 |
| `mcp`      | Read-only MCP server                |        128 |        149 |
| **Total**  |                                     | **15 121** | **14 157** |

The backend has more lines of tests than of code. The prototypes of the transport research (`prototypes/`, 3 030 lines) are not counted: they are not part of the product.

## Ko nepadarėme

Five Must and Should requirements of the draft are not in the product, nor are two non-functional ones. The requirement IDs are those of [Requirements](requirements.md).

| Requirement                                  | Priority | State on 2026-12-14                                      | Why                                                                                                    |
| -------------------------------------------- | -------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| FR-1: sign in with the VU account (Entra ID) | Must     | Replaced: Clerk accounts with a verified `vu.lt` address | VU IT does not connect student projects to the university sign-in (request ITPC-174048, ADR-0002)      |
| FR-26: rules and privacy policy on the site  | Must     | No page on vu.place                                      | Its Jira task (MP-168) was opened only on 2026-12-14; the privacy policy needs a lawyer's advice first |
| FR-3: canvas visible without signing in      | Should   | Not built: every route needs a session                   | Routes were made "closed by default" with the sign-in (MP-147, ADR-0007)                               |
| FR-17: an admin page                         | Should   | API only, no screens (MP-152)                            | The admin API was finished on 2026-12-10, two days before the launch                                   |
| FR-22: freeze the canvas on a set day        | Should   | Not built                                                | Not needed yet: an administrator can lock the whole canvas instead (`POST /api/admin/locks`)           |
| NFR-5: daily backup off the server           | –        | Only a copy before each update (MP-73)                   | Not planned: an automatic backup would stay on the same VM                                             |
| NFR-14: Lithuanian and English               | –        | Lithuanian only                                          | All texts are in one file (`frontend/src/texts.ts`) so English can be added next to them               |

> [!TODO]
> FR-26 (MP-168) is being finished before the hand-in: update its row when it is merged.

### Kas toliau

1. An outside uptime check with alerts to the team (MP-169), then automatic deploys on merge to `main` (MP-45).
2. An admin page on top of the existing admin API (MP-152).
3. The post-launch epics: heat map (MP-135) and faculty display (MP-138). The History mode already does what the time-machine epic (MP-134) described: the whole history replayed in the browser.
4. Accessibility found in testing: keyboard access to the canvas (MP-159) and 44 px tap targets on phones (MP-160); a test on real phones (MP-144).
5. English texts (NFR-14) and the rules and privacy pages (FR-26, MP-168), after a consultation on GDPR.
6. The open part of MP-163: how many addresses eduroam uses, and the polling fallback measured through Cloudflare.

## Ko išmokome

> [!TODO]
> These lessons are drawn from the commits, Jira and Confluence. The team should review them, add its own words and say which of them it agrees with.

**Measure instead of estimating.** The requirements set the load as connections and pixels a second (NFR-3: 500 connections, 25 pixels a second), and the load test (MP-66) was built around 2000 users placing a pixel a minute. The measurement on 2026-12-13 showed the pixel path had about 100 times the needed headroom, and that the real limit was a reload of all 2000 pages at once: the server built and serialized the 16 384 cells again for every request. No requirement had pointed at that. The fix (MP-165) took less than a day and made the pages complete about twice as fast.

**Test the real path, not only the local one.** The local load test passed. The same test on the production VM through Cloudflare, on 2026-12-14, found that Cloudflare accepted only about 1300 to 1480 WebSockets from one client address and answered the rest with `503`. The limit is not documented by Cloudflare; it was measured. A lecture hall behind one campus NAT address could reach that. The same day showed that the app's own per-IP rate limits would refuse such a hall even earlier. Both were fixed (MP-163 polling fallback, MP-167 limits per user), but only because the test ran on the real path.

**Do not build what a service already does well.** After VU IT refused the university sign-in, the team built its own accounts: e-mail and password, sessions, password reset, a mail server question (MP-67) and a waitlist with double opt-in (MP-106). That took from 2026-11-10 to 2026-11-27. On 2026-12-12 it was replaced by Clerk in one pull request (#99), and the password code was deleted the same day (#107). Clerk also brought the waitlist, the e-mails and account deletion.

**Keep a sprint goal small enough for one week.** Sprint 3, "Realtime updates", was planned for one week and stayed open for five. Live updates were one goal but several pieces of work: protocol, gateway, catch-up, reconnect. Split into those pieces, the sprints could have shown progress every week. The plan of a launch in mid-November did not survive this either: the launch came on 2026-12-12.

**Let the data model carry the features.** ADR-0001 (2026-10-13) made the event log the only source of truth: a pixel is never overwritten, only added. Two months later, restoring an area to a past moment (MP-153) needed no new storage: it adds new pixels, and the history keeps both. The same log is what a timelapse will be built from.

**Research before committing to a design.** For MP-34 the team built prototypes of four transports (WebSocket, SSE, long polling, short polling) on one protocol and load-tested them with up to 2000 viewers before choosing WebSocket (ADR-0003, 2026-10-22). The choice held through the launch and the 2000-user test; only the fallback for refused sockets was added later.
