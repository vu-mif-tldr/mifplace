# Architektūra

VU/place is one Node.js process on one virtual machine. It keeps the whole canvas in memory, writes every pixel to an append-only event log in SQLite before it answers, and sends every change to every open page in batches of 100 ms. Clerk signs people in; Cloudflare and Caddy stand in front of the process. The design was chosen for a faculty-sized event of 2000 people and was measured against it: one CPU core serves 2000 users placing a pixel a minute with `POST /api/pixels` p95 at 2.5 ms, a fortieth of the 100 ms allowed ([Load test report](../../load-test.md#in-short)).

## Trumpai

Everything a visitor does goes through Cloudflare and Caddy to the one Node process; only the sign-in itself goes to Clerk.

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart TB
    user(["VU member<br/>browser or phone"])
    subgraph laptop["Developer machine"]
        direction LR
        mcp["MCP server<br/>read-only"] -->|"reads"| local[("local SQLite")]
    end
    cf["Cloudflare<br/>DNS, proxy"]
    clerk["Clerk<br/>sign-in, e-mail"]
    subgraph vm["VM: 4 vCPU, 8 GB"]
        direction LR
        caddy["Caddy<br/>TLS, compression"] --> node["Node 24 in Docker<br/>Express, ws,<br/>canvas in memory"]
        node -->|"only writer"| db[("SQLite, WAL")]
    end
    user -->|"HTTPS: page, /api, /api/ws"| cf
    user -->|"sign-in form"| clerk
    cf --> vm
    clerk <-.->|"session check, webhook"| vm
```

| Part            | What it is                                                                                           | Where it is defined                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Page            | A Vue 3 single-page app, served by the backend itself                                                | [`frontend/src/`](../../../frontend/src/App.vue)                                            |
| Server          | Node 24, Express 5, `ws`, `better-sqlite3`: HTTP API, WebSocket, static files                        | [`backend/src/boot.ts`](../../../backend/src/boot.ts)                                       |
| Database        | One SQLite file in WAL mode: the event log, accounts, settings, the saved canvas                     | [`db/migrations/`](../../../db/migrations/README.md)                                        |
| Shared contract | The API as zod schemas, used by the server to check requests and by the page to check answers        | [`shared/src/api.ts`](../../../shared/src/api.ts)                                           |
| Clerk           | Accounts, the waitlist, sessions and every e-mail; the server keeps one local row per person         | [`backend/src/auth/clerk.ts`](../../../backend/src/auth/clerk.ts)                           |
| Cloudflare      | DNS, TLS to the browser, filtering; passes the visitor's address in `CF-Connecting-IP`               | [`deploy/README.md`](../../../deploy/README.md#cloudflare-proxy)                            |
| Caddy           | TLS to Cloudflare, `zstd`/`gzip`, security headers, the visitor's address in `X-Forwarded-For`       | [`deploy/Caddyfile`](../../../deploy/Caddyfile)                                             |
| MCP server      | A read-only tool for Claude Code on a developer's machine: the schema, the palette, a cell's history | [`mcp/src/app.ts`](../../../mcp/src/app.ts), [Development](../../development.md#mcp-server) |

The numbers that size the system:

| Quantity              | Value                                     | Source                                                                    |
| --------------------- | ----------------------------------------- | ------------------------------------------------------------------------- |
| Canvas                | 128 × 128 = 16 384 cells, 16 colours      | migrations 003, 004                                                       |
| Cooldown              | 60 s per person, administrators none      | `PIXEL_COOLDOWN_SECONDS`, [cooldown.ts](../../../backend/src/cooldown.ts) |
| Design load           | 2000 users, one pixel a minute: 32.8 px/s | [Load test](../../load-test.md)                                           |
| Live batch            | every 100 ms, only when something changed | `WS_BATCH_MS`                                                             |
| Open live connections | at most 2000, 10 per user                 | `WS_MAX_CONNECTIONS`, `WS_MAX_CONNECTIONS_PER_USER`                       |
| Event log growth      | about 51 bytes per event with indexes     | [Load test](../../load-test.md#in-short)                                  |

## Serverio komponentai

The server is one Express app and one WebSocket server on the same HTTP server, wired together in [`boot.ts`](../../../backend/src/boot.ts). Every module below gets what it needs as plain values or functions, so each one is tested without a database or a network.

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart TB
    subgraph http["HTTP: app.ts"]
        guard["auth/guard.ts<br/>auth/clerk.ts"]
        admin["auth/admin.ts<br/>auth/clerk-deleted.ts"]
        limits["rate-limits.ts<br/>request-limits.ts"]
    end
    subgraph domain["Canvas"]
        log["canvas-log.ts"]
        state["canvas-state.ts<br/>canvas-snapshot.ts"]
        cool["cooldown.ts"]
        hist["history.ts"]
    end
    subgraph live["Live: live/"]
        ls["live-server.ts<br/>catch-up.ts"]
        bc["broadcaster.ts<br/>online.ts"]
        tr["transport.ts, gateway.ts,<br/>registry.ts, liveness.ts"]
    end
    subgraph data["@mifplace/db"]
        direction LR
        mifdb["MifDb"] --> sqlite[("SQLite")]
    end
    http -->|"place, restore"| domain
    domain -->|"publish"| live
    domain -->|"append, replay, save"| data
    http -->|"accounts, locks, log"| data
    live -->|"events after a checkpoint"| data
```

| Module                                                                | Responsibility                                                                                                                              |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [`boot.ts`](../../../backend/src/boot.ts)                             | Reads and checks every setting, opens the database, builds the canvas, starts HTTP and live, saves at shutdown                              |
| [`app.ts`](../../../backend/src/app.ts)                               | The Express app: the order of the guards, every `/api` route, the static page, the error handler                                            |
| [`auth/clerk.ts`](../../../backend/src/auth/clerk.ts)                 | Verifies the Clerk session, maps it to a local `users` row, applies the domain, the ban and the admin role                                  |
| [`auth/guard.ts`](../../../backend/src/auth/guard.ts)                 | `identify`, `requireSession`, `sameOrigin`: who the request is, whether it may pass, where it came from                                     |
| [`auth/admin.ts`](../../../backend/src/auth/admin.ts)                 | `/api/admin`: block, unblock, end sessions, the cooldown, locked areas, restoring an area                                                   |
| [`auth/clerk-deleted.ts`](../../../backend/src/auth/clerk-deleted.ts) | Marks an account deleted when Clerk says so (webhook), or when the check at start finds it gone                                             |
| [`rate-limits.ts`](../../../backend/src/rate-limits.ts)               | One limit per endpoint, counted per user with a session, per IP without (MP-167)                                                            |
| [`request-limits.ts`](../../../backend/src/request-limits.ts)         | Body limits per route (1 KiB for a pixel), 8 KiB of headers                                                                                 |
| [`history.ts`](../../../backend/src/history.ts)                       | `GET /api/history`: the log page by page (at most 50 000 events) for the History mode, without users; a full page may be cached for an hour |
| [`cooldown.ts`](../../../backend/src/cooldown.ts)                     | The length of the cooldown and a user's state; the check itself runs inside the database transaction                                        |
| [`canvas-log.ts`](../../../backend/src/canvas-log.ts)                 | The log and memory together: `placePixel`, `areaRestorer`, `restoreCanvas` at start                                                         |
| [`canvas-state.ts`](../../../backend/src/canvas-state.ts)             | `CanvasStore`: the cells as an `Int32Array`, the checkpoint, the serialized snapshot cached per change                                      |
| [`canvas-snapshot.ts`](../../../backend/src/canvas-snapshot.ts)       | `CanvasSaver`: writes the canvas to `canvas_snapshot` every 10 000 events or 300 s, at start and at shutdown                                |
| [`live/live-server.ts`](../../../backend/src/live/live-server.ts)     | The live side as one object: resume on connect, `publish`, `eventsAfter` for polling, `endSessions`                                         |
| [`live/broadcaster.ts`](../../../backend/src/live/broadcaster.ts)     | Collects the pixels of 100 ms and sends them as one message                                                                                 |
| [`live/catch-up.ts`](../../../backend/src/live/catch-up.ts)           | Decides what a returning page gets: the missed events, a `reset`, or nothing                                                                |
| [`live/gateway.ts`](../../../backend/src/live/gateway.ts)             | The upgrade: path, origin, Clerk session, connection limits                                                                                 |
| [`live/registry.ts`](../../../backend/src/live/registry.ts)           | The open connections, the shared batch Buffer, the memory budget, slow clients                                                              |
| [`live/liveness.ts`](../../../backend/src/live/liveness.ts)           | Ping after 15 s of silence, drop after 10 s without a pong                                                                                  |
| [`live/online.ts`](../../../backend/src/live/online.ts)               | The count of open pages, at most once every 2 s                                                                                             |
| [`db/src/db.ts`](../../../db/src/db.ts)                               | `MifDb`: every SQL statement, the transactions, the WAL settings                                                                            |

The requests pass the guards in a fixed order ([`app.ts`](../../../backend/src/app.ts)): the Clerk webhook first (it has no session, its signature is the proof), then Clerk's middleware, `identify`, the `/api/auth` routes, one shared limit for all session routes, `requireSession`, `sameOrigin`, the admin routes, and the public routes with their own limits. Everything under `/api` added below the session check is closed without saying so.

## Pikselio kelias

A pixel is checked, stored, applied to memory and queued for every page in one synchronous step of the event loop, so nothing can read the canvas or connect between those three.

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
    participant P as Page
    participant A as app.ts
    participant D as MifDb, SQLite
    participant M as Canvas, Broadcaster
    participant O as Every page
    P->>A: POST /api/pixels
    A->>A: limits, session, checks
    A->>D: appendEvent
    D->>D: request id, lock, cooldown, INSERT
    D-->>A: id, timestamp
    A->>M: apply, publish
    A-->>P: 201 eventId, cooldown
    Note over M: waits up to 100 ms
    M--)O: one pixels message
    opt no answer, or a 5xx
        P->>A: the same body and requestId
        A->>D: appendEvent
        D-->>A: the first event, repeated
        A-->>P: 201 with the first eventId
    end
```

What each step guarantees:

1. **The page** sends the position as one number, `y × width + x`, and a fresh `requestId` ([`api.ts`](../../../frontend/src/api.ts)). The server checks the position again; it does not trust the page.
2. **The guards** count the request before they cost anything. The limit of 60 a minute per user only stops a script; it is not the cooldown.
3. **One transaction** ([`db.ts`](../../../db/src/db.ts), `appendTx`) looks up the `requestId`, checks the locked areas, checks the cooldown against the user's last event in the log and inserts the event. It starts `IMMEDIATE`, so the write lock is taken before the read: two tabs or a script cannot both see "no pixel yet" (NFR-8).
4. **The database goes first.** If the insert throws, memory and the live stream are untouched. The other way round there is nothing to undo: the log is append-only, and `apply` cannot fail for a cell on the canvas.
5. **The answer** carries `eventId` and the cooldown that starts (`cooldownMs`, `nextPlacementAt`, `retryAfterMs`), all computed from the one timestamp stored with the event.
6. **The batch** goes out at most 100 ms later. The sender gets its own pixel back like everyone else; painting it twice is harmless.

The refusals come from the same transaction and change nothing: `423` for a [locked area](../../api.md#locked-areas), `429` with `code: "cooldown"` and `Retry-After` for the [cooldown](../../api.md#cooldown), `422` for a `requestId` reused for another pixel.

**Retries.** When no answer comes, or a `5xx`, the page cannot know whether the pixel was placed. It sends the same body again after 0.5 s and after 1.5 s, with the same `requestId` (MP-71, [api.md](../../api.md#retries-requestid)). The transaction finds the first event by the unique index `(user_id, request_id)` and answers `201` with its `eventId`; nothing is stored or broadcast twice, and no cooldown is charged for the repeat. The id is kept in the log, so this holds across a restart of the server.

## Būsena: žurnalas, atmintis ir išsaugota drobė

The event log is the only source of truth; everything else is a copy that can be thrown away and rebuilt from it (ADR-0001).

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart TB
    post["POST /api/pixels,<br/>/api/admin/restore"]
    events[("events<br/>append-only log")]
    mem["CanvasStore<br/>Int32Array, 16 384 cells"]
    cache["serialized snapshot<br/>JSON 38.1 KiB, gzip 11.4 KiB"]
    saved[("canvas_snapshot<br/>one row")]
    get["GET /api/canvas"]
    live["live stream"]
    post -->|"1. insert"| events
    post -->|"2. apply"| mem
    mem -->|"built on the first<br/>request after a change"| cache
    cache --> get
    mem --> live
    mem -->|"every 10 000 events or 300 s,<br/>at start and at shutdown"| saved
    saved -.->|"at start, plus the<br/>events after it"| mem
    events -.->|"at start, if no saved<br/>canvas fits"| mem
```

**The event log.** Every placement is a row in `events`: user, colour, position, timestamp, an optional request id. Rows are never updated or deleted; an administrator who restores an area appends new events that paint over the old ones, so the restore is itself in the history. The current colour of a cell is its newest event. Because nothing is lost, the log answers the questions the product needs: who painted a cell (FR-19), what an area looked like at a moment (FR-15), and the missed events of a page that reconnects (NFR-7).

**The canvas in memory.** [`CanvasStore`](../../../backend/src/canvas-state.ts) keeps the colour of every cell in an `Int32Array`, 4 bytes a cell: 64 KiB for 128 × 128. It also keeps the **checkpoint**, the id and timestamp of the last event it contains. Both are needed: a database restored from a backup can give an old id to a new event, and only the timestamp tells the two apart (ADR-0003, risk R2). `GET /api/canvas` never reads the database.

**The snapshot, once per change (MP-165).** The first `GET /api/canvas` after a change turns the cells into JSON and gzips it at level 4; every later request gets the same bytes until the next event drops them. Level 4 is about 6 times faster than zlib's default 6 and only about 5 % larger. A browser gets the gzipped bytes with `Content-Encoding: gzip`, and Caddy passes them on instead of compressing them again. In the spike of 2000 pages loading at once, this halved the time until the last page was complete:

| Spike, 1 CPU, 2026-12-14 | Page p50 / p95 ms | `GET /api/canvas` p95 ms | Event loop blocked ms |
| ------------------------ | ----------------- | -----------------------: | --------------------: |
| Before MP-165            | 1320 / 1452       |                      570 |                  1378 |
| After MP-165             | 599 / 741         |                      158 |                   679 |

Source: [after MP-165](../../load-test.md#after-mp-165-the-snapshot-once-per-change), first run of each.

**The saved canvas and the fast start (MP-166).** Replaying the log costs 0.24 µs an event in one CPU, so the start would grow with the log. [`CanvasSaver`](../../../backend/src/canvas-snapshot.ts) therefore writes the cells and the checkpoint into the one-row table `canvas_snapshot` every 10 000 events or 300 s, at start and at shutdown. At the next start [`restoreCanvas`](../../../backend/src/canvas-log.ts) uses that row only if the log still has its last event with the same timestamp and the canvas has the same size; otherwise it replays the whole log. Deleting the row is always safe.

| Start, ten million events in the log       |         Local | Docker, 1 CPU |
| ------------------------------------------ | ------------: | ------------: |
| The whole log, no saved canvas             |       2003 ms |       2362 ms |
| From the saved canvas, 0 events after      |        0.2 ms |        0.2 ms |
| From the saved canvas, 10 000 events after | 1.9 to 3.8 ms |  not measured |

Source: [Start and snapshot](../../load-test.md#start-and-snapshot). The last row is the most a crash leaves to replay with the default settings.

**The single writer.** While the server runs, it is the only process that writes to the database (ADR-0005). That is what makes memory trustworthy: no row can appear that the canvas, the live stream and the cooldown did not see. The MCP server opens its database read-only; the development scripts write only while the server is stopped. The price is that the server cannot run as two instances without a redesign.

## Realaus laiko atnaujinimai

The page learns about other people's pixels over one WebSocket, `/api/ws`, and falls back to asking `GET /api/events` every few seconds when the socket is refused. Both carry the same messages ([API reference, section 2](../../api.md#2-websocket--apiws)).

| Server → page | When                                                        | Content                                                   |
| ------------- | ----------------------------------------------------------- | --------------------------------------------------------- |
| `pixels`      | Catch-up on connect, then every 100 ms if anything changed  | `[[eventId, pos, colorId], …]` and the new checkpoint     |
| `reset`       | The checkpoint is unknown, mismatched or over 10 000 behind | Nothing; the page reloads the snapshot and connects again |
| `online`      | On connect, then at most every 2 s if the count changed     | The number of open live connections                       |
| ping frame    | After 15 s without traffic                                  | Nothing; the browser answers with a pong frame            |

Every message goes from the server to the page. The page sends nothing over the socket; a message from it closes the connection with `1003`. Pixels go only through `POST /api/pixels`.

**Connecting without a gap.** The page loads `GET /api/canvas`, draws it and connects with its checkpoint: `/api/ws?afterEventId=…&afterTimestamp=…`. The server registers the connection and sends the catch-up in the same synchronous step, so no batch can fall between them. The catch-up holds the events up to the last one the broadcaster has sent; later ones come with the next batch. A batch is one message for everyone and may repeat events the page has from its catch-up, so the page skips every event at or below its checkpoint and saves the new checkpoint only after the whole message is applied ([`live.ts`](../../../frontend/src/live.ts)).

**The page's connection** is always in one of four states ([`live.ts`](../../../frontend/src/live.ts)); the page shows a live dot while connected and a note while it reconnects or polls.

```mermaid
---
config:
  state:
    useMaxWidth: false
---
stateDiagram-v2
    connecting --> connected: socket opens
    connecting --> reconnecting: refused
    connected --> reconnecting: socket drops
    reconnecting --> connected: opens, catch-up
    reconnecting --> polling: refused 3 times in a row
    polling --> polling: GET /api/events every 2 to 4 s
    polling --> connected: socket retried every 30 to 60 s
```

A `reset`, in any state, closes the connection for good: the page loads `GET /api/canvas` again and starts over from `connecting` with the new checkpoint. Reconnects wait 0.5 s, then twice as long each time up to 30 s, each delay between half and all of that at random, so the pages that lost the same server do not return in the same instant. A close with code `4401` (the session ended: a block, a sign-out, a deleted account) or a socket that never opened makes the page ask `GET /api/auth/me`, and it shows the sign-in screen if nobody is signed in any more.

**One Buffer per batch (MP-164).** The broadcaster turns each batch into bytes once and hands the same `Buffer` to every socket ([`registry.ts`](../../../backend/src/live/registry.ts)). `ws` does not copy a Buffer and Node passes it to the socket by reference, so 2000 clients that fall behind hold one copy of each batch, not 2000. Sent as a string, as before, Node copied the queued text into a native buffer per socket and reserved three bytes per character. In a reproducible test with 2000 slow clients in one CPU and 1 GB ([MP-164](../../load-test.md#mp-164-memory-of-the-websocket-buffers)):

| Sent as             | Queued, summed | Buffers MiB | RSS MiB |
| ------------------- | -------------: | ----------: | ------: |
| a string per socket |    245–262 MiB |     606–741 | 413–731 |
| one Buffer for all  |    240–269 MiB |         1–4 | 119–139 |

**The memory budget.** Two limits bound what slow clients can cost. A connection with more than 256 KiB queued is dropped (`WS_MAX_BUFFERED_BYTES`). All the queues together may take 64 MiB (`WS_MAX_BUFFERED_TOTAL`), each shared batch counted once; the registry follows every batch until the last socket has written it out. Above the budget the connections furthest behind are dropped until the rest fit. The budget is checked after every batch, after every single message of 16 KiB or more (a catch-up) and every 5 s. A dropped page reconnects and catches up from the log like after any lost connection.

**The polling fallback (MP-163).** The load test on the production VM found that Cloudflare holds only about 1300 to 1480 WebSockets from one client address and answers further upgrades with `503` itself; the server never sees them ([Cloudflare's limit](../../load-test.md#cloudflares-limit-of-websockets-mp-163)). A lecture hall behind one campus NAT address could meet that. So a page whose socket is refused 3 times in a row asks `GET /api/events?afterEventId=…&afterTimestamp=…` every 2 to 4 s. The answer is exactly the catch-up a connecting socket would get, built by the same code (`LiveServer.eventsAfter`), so a polling page misses nothing and returns to live without reloading. In the local test with the server refusing sockets above 1400, the 600 polling pages asked about 200 times a second, the server stayed at 14 % of a core, and the oldest polled event reached its page within 4.0 s, inside the 5 s of NFR-1.

| Setting                                 |    Default | What it bounds                                     |
| --------------------------------------- | ---------: | -------------------------------------------------- |
| `WS_BATCH_MS`                           |     100 ms | How long a pixel waits for its batch               |
| `WS_MAX_CONNECTIONS`                    |       2000 | Open sockets; above it the upgrade gets `503`      |
| `WS_MAX_CONNECTIONS_PER_USER`           |         10 | Tabs and devices of one account; above it `429`    |
| `WS_MAX_BACKLOG`                        |     10 000 | Events a catch-up may carry before it is a `reset` |
| `WS_MAX_BUFFERED_BYTES`                 |    256 KiB | Unsent bytes of one socket                         |
| `WS_MAX_BUFFERED_TOTAL`                 |     64 MiB | Unsent bytes of all sockets, a shared batch once   |
| `WS_IDLE_PING_MS`, `WS_PONG_TIMEOUT_MS` | 15 s, 10 s | When a silent socket is pinged, and dropped        |
| `RATE_LIMIT_EVENTS_PER_MINUTE`          |         60 | Polls per user                                     |

Source: [`live/config.ts`](../../../backend/src/live/config.ts), [`rate-limits.ts`](../../../backend/src/rate-limits.ts).

## Prisijungimas ir teisės

Clerk proves who a person is; the server decides what that person may do, on every request, from its own `users` table.

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
    participant P as Page
    participant K as Clerk
    participant S as Server
    participant D as users
    P->>S: GET /api/auth/config
    S-->>P: publishable key
    P->>K: sign in
    K-->>P: session token
    P->>S: GET /api/auth/me, Bearer token
    S->>S: check the token's signature
    S->>D: row by clerk_user_id
    opt new, deleted or not allowed
        S->>K: verified addresses
        S->>D: create or link, set role
    end
    alt banned
        S-->>P: 403 banned
    else no allowed address
        S-->>P: 403 email_not_allowed
    else allowed
        S-->>P: 200 email and role
    end
    Note over P,S: every request repeats the check
```

- **The session.** The page gets Clerk's publishable key from `GET /api/auth/config`, so one Docker image works with any Clerk instance. Clerk's Vue components sign the visitor in; every API call carries Clerk's token as `Authorization: Bearer`, and the WebSocket upgrade carries the `__session` cookie. `@clerk/express` checks the token's signature with a cached key, without a call to Clerk.
- **Allowed addresses.** A verified address in `ALLOWED_EMAIL_DOMAINS` or its subdomains: `vu.lt` by default, which covers `mif.stud.vu.lt` and the other faculties. An address with `+` is refused, since it reaches the same mailbox and would let one person have many accounts. Production also runs Clerk in waitlist mode: only people approved in the Clerk Dashboard get an account.
- **Roles.** `user` or `admin`. The administrators are exactly the verified accounts whose addresses are in `ADMIN_EMAILS`; the server applies the list at every start, so the environment is the whole truth. The role is read from the database on every request, so a role taken away stops working at once. Administrators have no cooldown and may paint in locked areas.
- **Bans.** A blocked account is refused by every route, whatever its Clerk session. Blocking, ending sessions and a deleted account also close the account's open WebSockets with code `4401` (`onSessionsEnded`).
- **Deleted accounts.** When a person deletes their Clerk account, Clerk calls `POST /api/webhooks/clerk` (event `user.deleted`, signed with the endpoint's secret). The server marks the local row deleted (`deleted_at`) and erases nothing: the pixels keep their author. Deletions whose webhook never arrived are found at the next start, when the server asks Clerk which of its linked users still exist ([`clerk-deleted.ts`](../../../backend/src/auth/clerk-deleted.ts)).
- **Same origin.** Every request other than `GET` must come from the page itself (the `Origin` header), and so must every WebSocket upgrade, because browsers apply no CORS to WebSockets.

## Duomenų modelis

The schema is the result of 16 forward-only migrations in [`db/migrations/`](../../../db/migrations/README.md), each applied in its own transaction and recorded with a checksum. The diagrams show the tables as they are after migration 016; the waitlist (006, dropped in 013) and the password sessions (007, dropped in 014) are gone.

- `events`: the append-only log: one row per placed pixel. Indexes on `user_id` (cooldown), `position` (a cell's past), unique `(user_id, request_id)` (retries).
- `users`: one row per person, linked to Clerk by `clerk_user_id`; role, block and deletion. User 0 is the system user of the seed scripts.
- `palette`: the 16 colours, `color_id` 0 to 15. A negative id in the canvas means an unpainted cell.
- `canvas`: the size, one row: 128 × 128.
- `settings`: the cooldown an administrator set, one row; `NULL` means the environment's `PIXEL_COOLDOWN_SECONDS`.
- `canvas_locks`: rectangles where only administrators may paint; unlocking fills `removed_by` and `removed_at`, the row stays.
- `admin_log`: every administrator action (block, unblock, end sessions, set cooldown, restore, lock, unlock), never changed.
- `canvas_snapshot`: the saved canvas for a fast start, one row, replaced by every save; a copy of the log that can be deleted at any time.
- `email_tokens`, not drawn: left from the password sign-in of November 2026 (ADR-0007); no code writes it any more. `users` keeps `password_hash` and `verified_at` from the same time.
- `schema_migrations`, not drawn: the applied migrations with their checksums, kept by the migration runner.

Every table is `STRICT` except `events`, which dates from migration 001, and `schema_migrations`. Every connection runs with `journal_mode = WAL`, `synchronous = NORMAL`, `foreign_keys = ON` and `busy_timeout = 5000` ([`db.ts`](../../../db/src/db.ts)): readers never block the one writer, and a committed pixel survives a crash of the process. With `synchronous = NORMAL` a power cut of the VM can lose the last commits, but never corrupts the file.

The first diagram shows the tables that refer to each other, the second the three settings tables, which hold one row each (`id = 0`) and refer to nothing.

```mermaid
---
config:
  er:
    useMaxWidth: false
---
erDiagram
    users ||--o{ events : places
    palette ||--o{ events : "colour of"
    users ||--o{ admin_log : "admin, target"
    users ||--o{ canvas_locks : "created, removed by"
    users {
        INTEGER id PK
        TEXT clerk_user_id UK
        TEXT email UK
        TEXT role
        INTEGER banned_at
        TEXT ban_reason
        INTEGER deleted_at
        INTEGER created_at
    }
    palette {
        INTEGER color_id PK
        TEXT text
    }
    events {
        INTEGER id PK
        INTEGER user_id FK
        INTEGER color_id FK
        INTEGER position
        INTEGER timestamp
        TEXT request_id
    }
    admin_log {
        INTEGER id PK
        INTEGER admin_id FK
        TEXT action
        INTEGER target_user_id FK
        TEXT details
        INTEGER timestamp
    }
    canvas_locks {
        INTEGER id PK
        INTEGER x0
        INTEGER y0
        INTEGER x1
        INTEGER y1
        INTEGER created_by FK
        INTEGER removed_by FK
        INTEGER removed_at
    }
```

```mermaid
---
config:
  er:
    useMaxWidth: false
---
erDiagram
    canvas {
        INTEGER id PK
        INTEGER width
        INTEGER height
    }
    settings {
        INTEGER id PK
        INTEGER pixel_cooldown_ms
    }
    canvas_snapshot {
        INTEGER id PK
        INTEGER last_event_id
        INTEGER last_event_at
        INTEGER width
        INTEGER height
        BLOB pixels
        INTEGER saved_at
    }
```

## Frontend

The page is a Vue 3 app in two layers: [`App.vue`](../../../frontend/src/App.vue) decides which screen to show from Clerk's state and `GET /api/auth/me`, and [`CanvasPage.vue`](../../../frontend/src/CanvasPage.vue) holds the state of the canvas and wires the components together. The components only draw and report clicks.

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart TB
    main["main.ts<br/>Clerk key, Clerk plugin"]
    app["App.vue<br/>which screen"]
    auth["AuthScreen, SignUpScreen<br/>Clerk forms, refusals"]
    page["CanvasPage.vue<br/>state and wiring"]
    view["CanvasView<br/>pan, zoom, pick"]
    over["SelectionRing, CellLoupe,<br/>BloomLayer, CoordsLabel"]
    bar["TopBar, PaletteDock,<br/>ActivityTicker, CanvasNotice"]
    api["api.ts<br/>HTTP, schema checks, retries"]
    live["live.ts<br/>socket, reconnect, polling"]
    cd["useCooldown.ts<br/>countdown"]
    hist["HistoryDock<br/>timelapse.ts, historyCache.ts"]
    main --> app
    app --> auth
    app --> page
    page --> view
    view --> over
    page --> bar
    page --> api
    page --> live
    page --> cd
    page --> hist
```

**Talking to the server.** On open, the page loads the palette, the size and the canvas in parallel, and the cooldown beside them. Every answer and every live message is checked with its zod schema from [`@mifplace/shared`](../../../shared/src/api.ts) before it is used, the same schema the server checks requests with. A `401` anywhere sends the page back to the sign-in screen.

**Drawing.** The cells live on a `<canvas>` that is not on the page, one pixel per cell. The `<canvas>` on the page has the size of the viewport in screen pixels, and [`showCanvas`](../../../frontend/src/canvas.ts) copies the hidden one onto it with one `drawImage` at the current zoom and offset, with smoothing off. A live pixel is one `fillRect` on the hidden canvas, then one copy. Scaling with CSS and `image-rendering: pixelated` instead left the cells blurred in Safari.

**Zoom and pan.** The whole canvas fits the viewport at zoom 1; zoom goes up to 20, around the mouse (the wheel, a factor of 1.1 a step) or between two fingers, so the spot under them stays put. One pointer pans; the canvas cannot be dragged out of view ([`view.ts`](../../../frontend/src/view.ts)).

**Placing.** A click picks a cell, and a second click on it, the button or Enter places the pixel (FR-7). The page paints it only after the server accepts it, then starts the countdown from the answer. While the countdown runs the page sends nothing; the server would refuse it anyway.

**The History mode** (FR-20, MP-49). The clock button turns the same canvas into a player of the event log. [`timelapse.ts`](../../../frontend/src/timelapse.ts) reads the log from `GET /api/history` page by page and keeps it as typed arrays, 16 bytes an event; [`HistoryDock.vue`](../../../frontend/src/components/HistoryDock.vue) is the player: play and pause, the slider, the speed, the period. Events are applied in id order, as the server replays them, so the last frame is the canvas as it was, administrators' restores included. Each frame is drawn as one image. [`historyCache.ts`](../../../frontend/src/historyCache.ts) keeps a copy of the log in IndexedDB in chunks of 50 000 events, so the next visit asks the server only from the copy's checkpoint; a `409` (a restored backup issued the ids again) replaces the copy. On 1 000 000 events the page parses the 20 pages in about 25 ms, the longest frame takes under 0.5 ms, and going back with the slider 2 ms.

## Diegimas

Production is one container on one VM behind Caddy and Cloudflare; the image is built by GitHub Actions and only pulled on the server.

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart TB
    subgraph edge["Edge"]
        direction LR
        browser(["browser"]) -->|"HTTPS"| cf["Cloudflare proxy"]
    end
    subgraph build["Build"]
        direction LR
        gh["GitHub Actions<br/>on merge to main"] --> ghcr[("ghcr.io image")]
    end
    subgraph vm["VM: 4 vCPU, 8 GB, ports 22, 80, 443"]
        direction LR
        caddy["Caddy<br/>TLS, zstd, gzip,<br/>headers"] -->|"127.0.0.1:3002"| app["container app<br/>2 GiB, read-only,<br/>migrations, node"]
        app --> vol[("volume data<br/>mifplace.db")]
        vol -.->|"copy before<br/>an update"| bak[("backups/")]
    end
    edge -->|"HTTPS"| vm
    build -->|"docker compose pull"| vm
```

| Resource         | Value                                                                                  | Why                                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| VM               | 4 vCPU AMD EPYC-Genoa under KVM, 8 GB, shared with Caddy                               | Caddy's TLS and compression cost more than Node: up to 210 % CPU in the spike on the VM             |
| Container memory | `mem_limit: 2048m`                                                                     | The load tests peaked at 340 MiB; the rest is for the kernel's TCP buffers of slow clients (MP-164) |
| Container rights | `read_only`, `cap_drop: ALL`, `no-new-privileges`, user `node`, writes only to `/data` | A taken-over process can do little                                                                  |
| Port             | `127.0.0.1:3002`                                                                       | Docker bypasses ufw; a port on all interfaces would be open without TLS and without Cloudflare      |
| Client address   | Caddy trusts only Cloudflare's ranges, the app only Caddy (`TRUST_PROXY=uniquelocal`)  | The limits per IP count visitors, not Cloudflare's servers                                          |
| Start            | Migrations, then the server; health check `GET /health` every 30 s                     | A new image brings its schema with it                                                               |
| Logs             | `json-file`, 3 × 10 MB                                                                 | Docker keeps logs forever by default                                                                |

An update stops the old container before the new one starts: the site is down for a few seconds, and two processes never write the same file (ADR-0005). The server saves the canvas on `SIGTERM`, closes every WebSocket with `1001`, and the pages reconnect and catch up from their checkpoints. Migrations only go forward, so the runbook copies the database with `better-sqlite3`'s online backup before an update that brings one ([Deployment runbook](../../../deploy/README.md#update)).

There is no regular backup. The only copies are the ones made before an update, on the same VM. A daily backup (MP-73) is unlikely to come soon, and if it comes it will also stay on this VM, so it will not protect against losing the VM itself.

## Svarbiausi sprendimai

The decisions below shaped the system; the ADRs are in the team's Confluence space MP, under "Architecture decisions".

| Decision                                                                                   | Why                                                                                                                                                                                                                                          | Consequence                                                                                                                                      |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **The event log is the source of truth** (ADR-0001, accepted 2026-10-13)                   | Moderation, restoring an area, a cell's history and catch-up after a reconnect all need the past, not only the picture                                                                                                                       | Rows are never updated; the canvas in memory and the saved canvas are copies; the log grows by about 51 bytes a pixel                            |
| **One process, the only writer, the canvas in memory** (ADR-0005, accepted 2026-10-29)     | The rules (cooldown, locks, palette) exist once, and every change reaches the live stream; no synchronisation between processes                                                                                                              | No second instance without a redesign; the admin features are routes of the same server; measured headroom about 100 times the target in one CPU |
| **SQLite with WAL** (ADR-0006, accepted)                                                   | One file, no server to run, readers never block the writer; 2000 users need a few per cent of one core                                                                                                                                       | Backups are a file copy; analytics, if ever, run offline on a copy                                                                               |
| **WebSocket with 100 ms batches** (ADR-0003, accepted 2026-10-22)                          | Of eight candidates, the only one without an open risk: it finds dead and stalled clients by ping and pong and does not depend on HTTP/2                                                                                                     | Reconnect, catch-up and limits are our own code; the checkpoint is an id and a timestamp (risk R2)                                               |
| **Polling as the fallback** (MP-163, December 2026)                                        | Cloudflare refuses WebSockets above about 1400 from one address; a lecture hall behind one NAT could pass that                                                                                                                               | `GET /api/events` returns the socket's catch-up; a polling page sees a pixel within 4 s                                                          |
| **Plain JSON on the wire** (ADR-0004, accepted)                                            | Readable in DevTools, one zod schema for both sides; the snapshot gzips to 11.4 KiB                                                                                                                                                          | A larger canvas would need another snapshot format (MP-63)                                                                                       |
| **Clerk instead of own accounts or VU SSO** (ADR-0008, 2026-12-12)                         | VU IT does not connect student projects to the university's Entra ID sign-in (ADR-0002); our own password sign-in (ADR-0007) needed an email for every registration on a mail plan of 50 an hour, and had no waitlist for a launch by groups | No passwords or e-mail in our code; one local row per person; a dependency on an external service for every sign-in                              |
| **Limits per user, not per IP** (MP-167)                                                   | Campus Wi-Fi puts a lecture hall behind one address                                                                                                                                                                                          | Only requests without a session, the page's files and the webhook count per IP                                                                   |
| **The snapshot serialized once per change** (MP-165) and **one Buffer per batch** (MP-164) | The spike of 2000 page loads and slow clients were the two places where cost grew with users                                                                                                                                                 | The spike halved; slow clients cost one copy of each batch, and 64 MiB at most together                                                          |

ADR-0008 records the move to Clerk and replaces ADR-0007. Students' addresses now go to one more company, which ADR-0007 had avoided; the privacy policy (MP-168) has to say so.
