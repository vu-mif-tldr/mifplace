# Requirements and traceability

VU/place delivers 10 of its 11 Must requirements still in force. The one it does not deliver is the rules and privacy policy pages (FR-26); the third original Must, sign-in through the university's Microsoft account (FR-1), was cancelled when VU IT refused to connect student projects to it. Of all 26 functional requirements, 15 are delivered, 2 partly, 3 not, and 6 were cancelled. Of the 15 non-functional ones, 10 are met by a test, a measurement, a check by hand or the bills, and 1 is not met: the daily backup outside the server (NFR-5). 2 have not been measured yet.

All statuses here were checked on 2026-12-14 against the code on `main`, its tests, the merged pull requests and the Jira project MP.

## How requirements are identified

- **IDs.** `FR-n` is a functional requirement, `NFR-n` a non-functional one. An ID is never changed or reused. A cancelled requirement stays in the list with its reason. Each requirement states one thing that can be checked.
- **Priority** follows MoSCoW: **M** Must, **S** Should, **C** Could, **W** Won't have this semester.
- **History.** The team wrote the list in Lithuanian as [`docs/requirements.md`](../../requirements.md) (v0.1, 2026-10-03). On 2026-10-13 it moved to the Confluence page "Requirements (FR, NFR)" (v0.2), which added links to the architecture decisions (ADR). Since 2026-12-14 the file only points to Confluence; the draft stays in its Git history. This chapter follows the Confluence page and translates it.
- **Status** in this chapter:
  - **Delivered**: the requirement is in `main` and an automated test or a measurement listed in the table shows it works.
  - **Partly**: part of it is delivered; the table says what is missing.
  - **Not delivered**: not in the code at hand-in. It counts as Won't have this semester.
  - **Cancelled**: the team dropped it; the reason is given.
- **Delivered by** names the pull request (`#n`, on GitHub) and its Jira issue (`MP-n`). **Verified by** names the test file or the measurement. Test files are in `backend/src`, `frontend/src` and `db/src`. Measurements are in the [Load test report](../../load-test.md).

Administrators have no screens in the page. Every administrator action is a route under `/api/admin/*`, called with an administrator's session, for example from the browser console. The [Administrator guide](admin-guide.md) shows how.

## Functional requirements

Pr. is the MoSCoW priority.

### Sign-in and access

| ID   | Requirement                                                     | Pr. | Status    | Delivered by                                                                                                                        | Verified by                                                                                                        |
| ---- | --------------------------------------------------------------- | --- | --------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| FR‑1 | Sign in with the VU account (Microsoft Entra ID)                | M   | Cancelled | Replaced by FR-2: see [Changes](#changes-to-the-original-requirements)                                                              | —                                                                                                                  |
| FR‑2 | Simple registration; the allowed email domains are configurable | M   | Delivered | [#77](https://github.com/vu-mif-tldr/mifplace/pull/77) MP-39, [#99](https://github.com/vu-mif-tldr/mifplace/pull/99)                | [clerk.test.ts](../../../backend/src/auth/clerk.test.ts), [units.test.ts](../../../backend/src/auth/units.test.ts) |
| FR‑3 | A visitor who is not signed in can view the canvas, read-only   | S   | Cancelled | Closed instead: [#79](https://github.com/vu-mif-tldr/mifplace/pull/79) MP-147                                                       | [guard.test.ts](../../../backend/src/auth/guard.test.ts)                                                           |
| FR‑4 | The user can sign out                                           | S   | Delivered | [#77](https://github.com/vu-mif-tldr/mifplace/pull/77), [#99](https://github.com/vu-mif-tldr/mifplace/pull/99) (Clerk account menu) | [CanvasPage.test.ts](../../../frontend/src/CanvasPage.test.ts)                                                     |

- **FR-2.** A person may use the canvas with a verified address in a domain of `ALLOWED_EMAIL_DOMAINS` or one of its subdomains. The default is `vu.lt`, so `@mif.stud.vu.lt` passes too. Addresses with `+` before the `@` are refused, because they reach the same mailbox. In production, Clerk runs in waitlist mode: an administrator approves every new account in the Clerk Dashboard ([#101](https://github.com/vu-mif-tldr/mifplace/pull/101)).
- **FR-3.** ADR-0007 cancelled it: the canvas routes and the WebSocket need a session, so a visitor sees only the sign-in screen. The moving pixels behind that screen are decoration, not the canvas.

### Canvas

| ID    | Requirement                                                          | Pr. | Status    | Delivered by                                                                                                                         | Verified by                                                                                                                         |
| ----- | -------------------------------------------------------------------- | --- | --------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| FR‑5  | A canvas of W×H cells and a fixed palette of K colours               | M   | Delivered | [#16](https://github.com/vu-mif-tldr/mifplace/pull/16) MP-20–22, [#39](https://github.com/vu-mif-tldr/mifplace/pull/39) MP-79        | [palette.test.ts](../../../backend/src/palette.test.ts), [canvas.test.ts](../../../backend/src/canvas.test.ts)                      |
| FR‑6  | Zoom and pan with the mouse and with touch gestures                  | M   | Delivered | [#25](https://github.com/vu-mif-tldr/mifplace/pull/25) MP-27, [#72](https://github.com/vu-mif-tldr/mifplace/pull/72) MP-29           | [view.test.ts](../../../frontend/src/view.test.ts), [CanvasView.test.ts](../../../frontend/src/components/CanvasView.test.ts)       |
| FR‑7  | The user picks a cell and a colour, then confirms                    | M   | Delivered | [#16](https://github.com/vu-mif-tldr/mifplace/pull/16), [#28](https://github.com/vu-mif-tldr/mifplace/pull/28) MP-30                 | [CanvasPage.test.ts](../../../frontend/src/CanvasPage.test.ts)                                                                      |
| FR‑8  | A cooldown of N s between pixels, enforced and changeable at runtime | M   | Delivered | [#89](https://github.com/vu-mif-tldr/mifplace/pull/89) MP-40, [#94](https://github.com/vu-mif-tldr/mifplace/pull/94) MP-150          | [cooldown.test.ts](../../../backend/src/cooldown.test.ts)                                                                           |
| FR‑9  | Other users' pixels appear without a reload                          | M   | Delivered | [#67](https://github.com/vu-mif-tldr/mifplace/pull/67) MP-35, MP-36, [#128](https://github.com/vu-mif-tldr/mifplace/pull/128) MP-163 | [live-server.test.ts](../../../backend/src/live/live-server.test.ts), [live.test.ts](../../../frontend/src/live.test.ts), load test |
| FR‑10 | After placing, the user sees a countdown to the next pixel           | S   | Delivered | [#91](https://github.com/vu-mif-tldr/mifplace/pull/91) MP-41                                                                         | [useCooldown.test.ts](../../../frontend/src/useCooldown.test.ts)                                                                    |
| FR‑11 | The coordinates of the cell under the pointer are shown              | S   | Delivered | [#62](https://github.com/vu-mif-tldr/mifplace/pull/62) MP-28, [#73](https://github.com/vu-mif-tldr/mifplace/pull/73) MP-143          | [CanvasView.test.ts](../../../frontend/src/components/CanvasView.test.ts)                                                           |
| FR‑12 | Clicking a cell shows when it last changed                           | C   | Cancelled | —                                                                                                                                    | —                                                                                                                                   |

- **FR-5.** The canvas is 128×128 cells and the palette has 16 colours (migrations [003](../../../db/migrations/003_add_colors.sql) and [004](../../../db/migrations/004_canvas_size_check.sql)).
- **FR-6.** The page also works on a phone held sideways ([#115](https://github.com/vu-mif-tldr/mifplace/pull/115), MP-155).
- **FR-8.** v0.2 changed the unit from minutes to seconds. The default is 60 s (`PIXEL_COOLDOWN_SECONDS`).
- **FR-9.** Pixels arrive over a WebSocket in batches of 100 ms. A page whose WebSocket is refused asks `GET /api/events` every 2 to 4 s instead. Measured delivery: see NFR-1.

### Moderation

| ID    | Requirement                                                      | Pr. | Status        | Delivered by                                                                                                                       | Verified by                                                                                                                  |
| ----- | ---------------------------------------------------------------- | --- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| FR‑13 | An administrator can block a user                                | M   | Delivered     | [#80](https://github.com/vu-mif-tldr/mifplace/pull/80) MP-148, [#108](https://github.com/vu-mif-tldr/mifplace/pull/108)            | [admin.test.ts](../../../backend/src/auth/admin.test.ts)                                                                     |
| FR‑14 | An administrator can change one or many cells without a cooldown | M   | Delivered     | [#89](https://github.com/vu-mif-tldr/mifplace/pull/89) MP-40                                                                       | [cooldown.test.ts](../../../backend/src/cooldown.test.ts), [canvas-admin.test.ts](../../../backend/src/canvas-admin.test.ts) |
| FR‑15 | An administrator can restore a rectangle to a past moment        | S   | Delivered     | [#95](https://github.com/vu-mif-tldr/mifplace/pull/95) MP-153                                                                      | [canvas-admin.test.ts](../../../backend/src/canvas-admin.test.ts)                                                            |
| FR‑16 | An administrator can change the cooldown without a restart       | S   | Delivered     | [#89](https://github.com/vu-mif-tldr/mifplace/pull/89) MP-40                                                                       | [cooldown.test.ts](../../../backend/src/cooldown.test.ts)                                                                    |
| FR‑17 | An admin page to block users, undo changes and lock areas        | S   | Partly        | [#80](https://github.com/vu-mif-tldr/mifplace/pull/80), [#95](https://github.com/vu-mif-tldr/mifplace/pull/95); the page is MP-152 | [admin.test.ts](../../../backend/src/auth/admin.test.ts), [canvas-admin.test.ts](../../../backend/src/canvas-admin.test.ts)  |
| FR‑18 | A user can report an inappropriate area                          | C   | Not delivered | —                                                                                                                                  | —                                                                                                                            |

- **FR-13.** A block revokes the account's Clerk sessions and closes its live connections at once. Every later request of the account gets `403`.
- **FR-14.** Administrators place pixels in the same page, with no cooldown, locked areas included. A restore (FR-15) changes many cells at once.
- **FR-15.** At most 4096 cells (64×64) per request. A dry run shows the changes and who made them. A restore deletes nothing, so it can be undone.
- **FR-17.** Missing: the page itself (MP-152, To Do). Block, restore and lock are routes under `/api/admin/*`.

### Log and timelapse

| ID    | Requirement                                                        | Pr. | Status    | Delivered by                                                                                                                | Verified by                                                                                                                                                                                                                                                            |
| ----- | ------------------------------------------------------------------ | --- | --------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR‑19 | Every placement is logged: position, colour, user, time            | M   | Delivered | [#24](https://github.com/vu-mif-tldr/mifplace/pull/24) MP-47, [#79](https://github.com/vu-mif-tldr/mifplace/pull/79) MP-147 | [canvas-log.test.ts](../../../backend/src/canvas-log.test.ts), [guard.test.ts](../../../backend/src/auth/guard.test.ts)                                                                                                                                                |
| FR‑20 | A timelapse of any period is generated from the log                | M   | Delivered | [#131](https://github.com/vu-mif-tldr/mifplace/pull/131) MP-49, MP-111                                                      | [history.test.ts](../../../backend/src/history.test.ts), [timelapse.test.ts](../../../frontend/src/timelapse.test.ts), [HistoryDock.test.ts](../../../frontend/src/components/HistoryDock.test.ts), [historyCache.test.ts](../../../frontend/src/historyCache.test.ts) |
| FR‑21 | The server stores who changed a cell and when                      | S   | Cancelled | Duplicate of FR-19                                                                                                          | —                                                                                                                                                                                                                                                                      |
| FR‑22 | On a set day the canvas freezes and no more pixels can be placed   | S   | Partly    | Locks: [#95](https://github.com/vu-mif-tldr/mifplace/pull/95) MP-153                                                        | [canvas-admin.test.ts](../../../backend/src/canvas-admin.test.ts)                                                                                                                                                                                                      |
| FR‑23 | The final canvas and the timelapse can be downloaded from the site | C   | Cancelled | Cancelled in Confluence on 2026-12-14; MP-115                                                                               | —                                                                                                                                                                                                                                                                      |

- **FR-19.** The log is append-only: no row is ever updated or deleted (ADR-0001). The canvas in memory is rebuilt from it at start.
- **FR-20.** The History mode plays the canvas back on the same page, from the event log, for any period between "Nuo" (from) and "Iki" (to). The page reads the log page by page from `GET /api/history`, which leaves out who placed each pixel (NFR-11), and keeps a copy in the browser (IndexedDB), so the next visit asks only for what is new. On a log of 1 000 000 events the 20 pages are 4.4 MB compressed, and the longest frame of the playback takes under 0.5 ms. The [User guide](user-guide.md#watching-the-history) shows how to use it.
- **FR-23.** Cancelled on 2026-12-14: the timelapse is watched on the site (FR-20), and making a video file in the browser would cost more than it gives.
- **FR-22.** Missing: the freeze on a set day. An administrator can freeze the canvas by hand with one lock over the whole canvas, `(0, 0)–(127, 127)`. Users then get `423`; administrators can still place.

### Extra features

| ID    | Requirement                                                             | Pr. | Status        | Delivered by                    | Verified by |
| ----- | ----------------------------------------------------------------------- | --- | ------------- | ------------------------------- | ----------- |
| FR‑24 | Statistics: top users, pixels today, top colours, busiest hours         | C   | Not delivered | Epic MP-139, MP-122–124 (To Do) | —           |
| FR‑25 | Teams: users form a team and draw together; statistics show team shares | C   | Cancelled     | Epic MP-141 (Won't fix)         | —           |

- **FR-24.** The page shows only live figures: the number of open pages, and a ticker of new pixels counted by colour ([#73](https://github.com/vu-mif-tldr/mifplace/pull/73), [#96](https://github.com/vu-mif-tldr/mifplace/pull/96)). Neither names a person.

### Other

| ID    | Requirement                                             | Pr. | Status        | Delivered by | Verified by |
| ----- | ------------------------------------------------------- | --- | ------------- | ------------ | ----------- |
| FR‑26 | Rules and a privacy policy, readable without signing in | M   | Not delivered | —            | —           |

The site has no rules page and no privacy policy. Clerk's consent checkbox at sign-up is off, and no policy address is set in Clerk.

The pages are planned as MP-168. They must also say what is kept after an account is deleted (see NFR-12), and a lawyer is to be consulted on the privacy policy first.

> [!TODO]
> FR-26 (MP-168) is being finished before the hand-in on 2026-12-18. Update its row and the counts when it is merged, or move it to W in Confluence.

## Non-functional requirements

p95 is the time that 95 % of the cases stay under. "Load test" is the [Load test report](../../load-test.md) (2026-12-13 and 2026-12-14): 2000 test users, the server in Docker with 1 CPU unless stated otherwise. Status: **Met**, **Partly met**, **Not met**, or **Not verified** (no measurement yet).

| ID     | Category      | Target                                                                          | Measured / how verified                                                                                                                                                                                                                                                                                                                                                             | Status       |
| ------ | ------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| NFR‑1  | Performance   | A pixel reaches other users within 5 s (p95)                                    | Delivery p95 61 ms with 2000 WebSockets; 126 ms with 50 on the VM through Cloudflare ([load test](../../load-test.md#mp-88-50-websockets)). A polling page: under 4 s                                                                                                                                                                                                               | Met          |
| NFR‑2  | Performance   | First canvas load over mobile 5G within 5 s                                     | Not measured on a phone. Transfer: app script 88 KiB and styles 14 KiB gzipped (`npm run build`, 2026-12-14), canvas 11.2 KiB gzipped, plus Clerk's script                                                                                                                                                                                                                          | Not verified |
| NFR‑3  | Scalability   | 500 connections and 30 pixels/s, proven by a load test                          | 2000 users at 32.8 pixels/s: `POST /api/pixels` p95 28.6 ms with 2000 WebSockets, none failed. Without a cooldown 3200 pixels/s (p95 51 ms): headroom about 100×                                                                                                                                                                                                                    | Met          |
| NFR‑4  | Reliability   | A confirmed pixel is never lost: logged before the answer                       | The pixel is in the database before `201` is sent; a retry with the same `requestId` gets the first pixel ([#92](https://github.com/vu-mif-tldr/mifplace/pull/92) MP-71). [canvas-log.test.ts](../../../backend/src/canvas-log.test.ts)                                                                                                                                             | Met          |
| NFR‑5  | Reliability   | Daily backup off the server; restore tested before launch                       | Only a copy on the server before each update ([runbook](../../../deploy/README.md#update)). Daily backups are MP-73 (To Do)                                                                                                                                                                                                                                                         | Not met      |
| NFR‑6  | Availability  | The service runs 24/7 for N days                                                | N = 30 days. No uptime monitoring yet: an outside check with alerts is MP-169                                                                                                                                                                                                                                                                                                       | Not verified |
| NFR‑7  | Availability  | After a dropped connection the client reconnects by itself and misses no change | Reconnects with a growing delay and catches up from its last event; 2000 of 2000 sockets missed no event in the load test. [live.test.ts](../../../frontend/src/live.test.ts), [catch-up.test.ts](../../../backend/src/live/catch-up.test.ts)                                                                                                                                       | Met          |
| NFR‑8  | Security      | Rights, cooldown and blocks checked on the client, then on the server           | The server checks session, block, role, lock and cooldown on every request; parallel requests cannot pass the cooldown. [guard.test.ts](../../../backend/src/auth/guard.test.ts), [cooldown.test.ts](../../../backend/src/cooldown.test.ts)                                                                                                                                         | Met          |
| NFR‑9  | Security      | HTTPS                                                                           | `http://` answers `308` to `https://` and HSTS is 1 year (checked with `curl` on 2026-12-14). Cloudflare to Caddy is set to Full (strict), TLS 1.2 or newer ([runbook](../../../deploy/README.md#cloudflare-proxy))                                                                                                                                                                 | Met          |
| NFR‑10 | Security      | Requests and connections limited per user                                       | A limit per minute for every endpoint, per user with a session, per IP without ([rate-limits.ts](../../../backend/src/rate-limits.ts)); at most 10 WebSockets per user. Clerk locks an account for 60 min after 10 wrong sign-ins. [rate-limit.test.ts](../../../backend/src/rate-limit.test.ts)                                                                                    | Met          |
| NFR‑11 | Privacy       | Who placed a pixel is not published                                             | The canvas, the live messages and the ticker carry no user ([API reference](../../api.md)). Only an administrator's restore dry run shows user IDs. No test checks this                                                                                                                                                                                                             | Met          |
| NFR‑12 | Privacy       | GDPR compliance                                                                 | Logs hold user IDs, never addresses. Deleting the Clerk account marks the local one deleted ([#109](https://github.com/vu-mif-tldr/mifplace/pull/109), [clerk-deleted.test.ts](../../../backend/src/auth/clerk-deleted.test.ts)). No privacy policy (FR-26)                                                                                                                         | Partly met   |
| NFR‑13 | Compatibility | Latest Chrome, Firefox and Safari, mobile included                              | Checked by hand in Safari and Chrome on desktop and phone, and in Firefox on desktop; Firefox on a phone was not checked. No automated browser tests. Fixes for Safari ([#83](https://github.com/vu-mif-tldr/mifplace/pull/83), [#116](https://github.com/vu-mif-tldr/mifplace/pull/116)), the top bar checked at 320 px ([#122](https://github.com/vu-mif-tldr/mifplace/pull/122)) | Met          |
| NFR‑14 | Localisation  | Interface in Lithuanian and English                                             | Lithuanian only: the page ([texts.ts](../../../frontend/src/texts.ts)), Clerk's windows ([#112](https://github.com/vu-mif-tldr/mifplace/pull/112)) and emails ([#113](https://github.com/vu-mif-tldr/mifplace/pull/113)). No English                                                                                                                                                | Partly met   |
| NFR‑15 | Cost          | Infrastructure at most 15 € a month                                             | About 14.17 € a month: the VPS (netcup) 10 € a month, the domain vu.place 50 € a year (4.17 € a month). Clerk Pro is free for students, Cloudflare is on its free plan                                                                                                                                                                                                              | Met          |

- **NFR-3.** v0.2 raised the target from 25 to 30 pixels/s. The first limit is not the pixels but 2000 pages loading at once: the event loop stops for 0.7 to 0.9 s, and the last page is complete after 0.9 to 1.4 s (Docker, 1 CPU). On the VM, Cloudflare accepted only about 1300 to 1480 WebSockets from one client address. Pages above that switch to polling ([MP-163](../../load-test.md#cloudflares-limit-of-websockets-mp-163)).
- **NFR-12.** A deleted account keeps its address, its pixels and any block, marked with `users.deleted_at`. So a blocked person who signs up again is still blocked. ADR-0007 had planned to empty the row instead. Which purpose and retention period cover keeping the address of a deleted account is open: the team will consult a lawyer, and the answer goes into the privacy policy (MP-168).

> [!TODO]
> NFR-2 still needs a measurement: load vu.place on a phone over mobile data with an empty cache. How many seconds until the canvas shows?

## Traceability summary

| Functional (FR) | Delivered | Partly | Not delivered | Cancelled |  Total |
| --------------- | --------: | -----: | ------------: | --------: | -----: |
| Must            |        10 |      0 |             1 |         1 |     12 |
| Should          |         5 |      2 |             0 |         2 |      9 |
| Could           |         0 |      0 |             2 |         3 |      5 |
| **All**         |    **15** |  **2** |         **3** |     **6** | **26** |

| Non-functional (NFR) | Met | Partly met | Not met | Not verified | Total |
| -------------------- | --: | ---------: | ------: | -----------: | ----: |
| All                  |  10 |          2 |       1 |            2 |    15 |

Every delivered functional requirement has at least one automated test behind it. Of the non-functional ones, NFR-1 and NFR-3 rest on the load test, NFR-9 on a check of the live site, NFR-13 on a check by hand, and NFR-11 only on a review of the API.

## Changes to the original requirements

- **FR-1: Entra ID was replaced by a verified VU address.** By 2026-10-12, VU IT had refused to connect the project to the university's single sign-on (request ITPC-174048): student projects are not connected to it. The team first built its own sign-in with an email address and a password (ADR-0007, [#77](https://github.com/vu-mif-tldr/mifplace/pull/77), 2026-11-23). On 2026-12-12 it moved accounts to Clerk ([#99](https://github.com/vu-mif-tldr/mifplace/pull/99)). People sign in with an email code, a password or a passkey. The server lets in only accounts with a verified address under `vu.lt` (FR-2).
- **FR-2: registration goes through a waitlist.** Since the launch on 2026-12-12, Clerk runs in waitlist mode ([#101](https://github.com/vu-mif-tldr/mifplace/pull/101)). A person leaves an address, an administrator approves it, and Clerk sends the invitation.
- **FR-3: cancelled.** Only signed-in members see the canvas (ADR-0007, [#79](https://github.com/vu-mif-tldr/mifplace/pull/79)).
- **FR-8: minutes became seconds** (v0.2). The default is 60 s, and an administrator can set 0 to 86 400 s while the server runs.
- **FR-12 and FR-25: cancelled** in v0.2 and in Jira (MP-141): the benefit to the users was low against the work they needed.
- **FR-20: a video became a playback on the page** (December 2026). The requirement no longer asks for a video file: the History mode plays the log back in the browser ([#131](https://github.com/vu-mif-tldr/mifplace/pull/131)).
- **FR-23: cancelled** on 2026-12-14, with nothing to download: the timelapse is watched on the site.
- **NFR-3: 25 became 30 pixels/s** (v0.2).
- **NFR-6: "the whole semester" became "N days"** (v0.2); N is now 30.
- **NFR-15: 10 € became 15 € a month** (December 2026), once the real costs were known: the VPS alone costs 10 €.
- **Launch date: mid-November became mid-December** (v0.2). vu.place opened on 2026-12-12 ([#103](https://github.com/vu-mif-tldr/mifplace/pull/103)).
- **Account deletion keeps the row.** ADR-0007 planned to empty a deleted account's row. With Clerk ([#109](https://github.com/vu-mif-tldr/mifplace/pull/109)), the row is only marked deleted, so that a block survives a new sign-up.

## Open questions of the draft

1. **Canvas size W×H and palette size K; can the layout change (FR-5)?** 128×128 cells and 16 colours. The size is one row of the `canvas` table, read at start. It can change only on a new database, because a position is stored as `y × width + x` ([development guide](../../development.md#another-canvas-size)). Larger canvases are MP-63 (To Do).
2. **The starting cooldown N (FR-8)?** 60 s, the default of `PIXEL_COOLDOWN_SECONDS`. An administrator can change it at any time (`POST /api/admin/cooldown`).
3. **Only MIF or all of VU; are teachers allowed (FR-2)?** All of VU, staff included: any verified address under `vu.lt` and its subdomains. Clerk's waitlist adds an approval by hand.
4. **Are bots and scripts allowed?** v0.2 dropped the question. The server cannot tell a script from a person. A script that uses a member's session gets the same one pixel per cooldown. The rate limits stop floods: 60 pixel requests a minute per user, 300 a minute per IP without a session. Whether the rules allow scripts is for the rules page (FR-26) to say.
5. **Do statistics (FR-24) conflict with not publishing authorship (NFR-11)?** No statistics were built. The live figures on the page count pages and colours, never people.
