# VU/place API Contract

**Purpose:** Agree on HTTP and WebSocket formats so frontend and backend can be developed independently.

## 1. HTTP endpoints

**Rate limits.** Every endpoint has its own limit, counted on its own; above it the answer is `429` with the usual body `{"success":false,"error":"..."}`, without a `code` (the [cooldown](#cooldown) `429` of `POST /api/pixels` has one). The limits are set in `.env` (`RATE_LIMIT_*`, see [`.env.example`](../.env.example)).

**Who is counted.** A request with a verified Clerk session counts for its user, one without counts for its client IP (MP-167). Campus Wi-Fi puts a whole lecture hall behind one address, so the signed-in requests are never limited per IP: 1000 students behind one address can open the page and place a pixel a minute each. The limits per IP are left where nobody is known: requests without a session (one bot or script), and the page with its files and `GET /api/auth/config`, which a browser fetches before it signs in; those are sized for a hall. A user who changes addresses keeps their count.

| Endpoint                                    | Setting                                  | Counted per                 | Default    |
| ------------------------------------------- | ---------------------------------------- | --------------------------- | ---------- |
| `GET /api/palette`                          | `RATE_LIMIT_PALETTE_PER_MINUTE`          | user (IP without a session) | 120/min    |
| `GET /api/canvas/size`                      | `RATE_LIMIT_CANVAS_SIZE_PER_MINUTE`      | user (IP without a session) | 120/min    |
| `GET /api/canvas`                           | `RATE_LIMIT_CANVAS_PER_MINUTE`           | user (IP without a session) | 20/min     |
| `GET /api/cooldown`                         | `RATE_LIMIT_COOLDOWN_PER_MINUTE`         | user                        | 120/min    |
| `GET /api/events`                           | `RATE_LIMIT_EVENTS_PER_MINUTE`           | user (IP without a session) | 60/min     |
| `GET /api/history`                          | `RATE_LIMIT_HISTORY_PER_MINUTE`          | user (IP without a session) | 60/min     |
| `POST /api/pixels`                          | `RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE`  | user                        | 60/min     |
| `POST /api/pixels` without a session        | `RATE_LIMIT_PIXELS_PER_MINUTE`           | IP                          | 300/min    |
| `/api/admin/*` (all together)               | `RATE_LIMIT_ADMIN_PER_MINUTE`            | user                        | 120/min    |
| Every `/api` route with a session, together | `RATE_LIMIT_SESSION_PER_USER_PER_MINUTE` | user                        | 600/min    |
| The same without a verified session         | `RATE_LIMIT_SESSION_PER_MINUTE`          | IP                          | 600/min    |
| `GET /api/auth/me`                          | `RATE_LIMIT_AUTH_PER_USER_PER_MINUTE`    | user                        | 120/min    |
| `GET /api/auth/config`, `/me` without one   | `RATE_LIMIT_AUTH_PER_MINUTE`             | IP, each its own count      | 2400/min   |
| `POST /api/webhooks/clerk`                  | `RATE_LIMIT_WEBHOOK_PER_MINUTE`          | IP                          | 60/min     |
| The page, its files, the 404 page           | `RATE_LIMIT_OTHER_PER_MINUTE`            | IP                          | 20 000/min |

The routes that need a session (see "Sessions" below) are counted together before the session is checked, so every request is counted before the check answers it: per user when the request has a verified Clerk session (also one the check then refuses, such as a blocked account), per IP when it has none. Without a session they are answered `401` until `RATE_LIMIT_SESSION_PER_MINUTE`, then `429`. "IP without a session" in the table matters only on a server without accounts (tests). A first visit of the page fetches up to about 18 files, so `RATE_LIMIT_OTHER_PER_MINUTE` lets about a thousand browsers behind one address open it in the same minute. `GET /health` has no limit. The WebSocket `/api/ws` is limited by `WS_MAX_CONNECTIONS` and `WS_MAX_CONNECTIONS_PER_USER` instead.

These only stop a script that floods the API. None of them is the cooldown between two pixels, which is a rule of the game answered by `POST /api/pixels` itself; the limit per user counts every request, also those the cooldown refuses, and stays well above what the cooldown allows.

**Size limits.** A JSON body larger than its route takes is refused with `413` before it is read to the end (see "Bodies that cannot be read" below): 1 KiB for `POST /api/pixels`, 4 KiB for `/api/admin/*`, 64 KiB for `POST /api/webhooks/clerk`. The request line and the headers together may have 8 KiB; above that Node answers `431` without a body. A WebSocket message from a client may have 1 KiB (clients send none; above it the connection is closed with `1009`).

**Refused requests are logged**, one line per request: `Refused 429 POST /api/pixels: RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE, user 42`. It names the status, the method, the path without the query string, the limit (its setting, `body limit 1024 bytes`, or `webhook signature`) and the client: the user id after the session check (`user 42`), the Clerk user id before it (`clerk user_2abc`, the limits counted before the check), otherwise the IP. Never an email address or the body. So that a client that keeps sending does not fill the log, one client is logged at most once per limit per minute.

**Sessions.** Every `/api` route needs a Clerk session of a person who may use the canvas ([Accounts](#accounts-apiauth)): Clerk's token as `Authorization: Bearer <token>`, which the page sends, or Clerk's `__session` cookie, which the browser sends by itself. The exceptions are `GET /api/auth/me`, `GET /api/auth/config` and [`POST /api/webhooks/clerk`](#clerk-webhook-post-apiwebhooksclerk), which Clerk signs instead; `GET /health` is public too. A route added later is closed without saying so.

| Status | Body                                                                         | Case                                                                                                       |
| ------ | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `401`  | `{"success":false,"code":"unauthenticated","error":"Not signed in."}`        | No Clerk session: none was sent, or it expired or was revoked                                              |
| `403`  | `{"success":false,"code":"banned","error":"This account is blocked."}`       | Signed in, but refused: also `email_not_verified`, `email_not_allowed` (see [Accounts](#accounts-apiauth)) |
| `403`  | `{"success":false,"code":"forbidden_origin","error":"This request must..."}` | A request other than `GET` from a page of another site                                                     |

The `401` is answered before the per-IP limit of the route is counted. The page shows the sign-in screens when it gets one, and the screen of the refusal for a `403` from `GET /api/auth/me`. `POST /api/pixels` stores the pixel with the user of the session (FR-19).

**Bodies that cannot be read.** Every route that takes a JSON body (`POST /api/pixels`, `/api/admin/*`) answers with the usual error body here too, never with an HTML page; `/api/admin/*` adds the code `invalid_request`. An error nobody expected is a `500` with `"error":"Internal server error"` (code `internal` under `/api/auth/*` and `/api/admin/*`); the details go to the server log only.

| Status | `error`                  | Case                                                 |
| ------ | ------------------------ | ---------------------------------------------------- |
| `400`  | `Malformed JSON body`    | `Content-Type: application/json`, but not valid JSON |
| `413`  | `Request body too large` | The body is larger than the route takes (above)      |
| `415`  | `Unsupported charset`    | A `charset` in `Content-Type` that is not `utf-*`    |

### `GET /api/palette`

The frontend requests the palette **once during initial page load**. It keeps the palette locally and does not fetch it again for ordinary pixel updates. A page reload or an explicit full reinitialization may fetch it again.

**200 OK** — available colors:

```json
[
  { "id": 1, "color": "#000000" },
  { "id": 5, "color": "#FFFFFF" },
  { "id": 12, "color": "#FF0000" }
]
```

`id` is the color identifier, and `color` is a `#RRGGBB` string. IDs may be non-consecutive. **Any negative color ID represents an unpainted pixel and must not be assigned to a palette color**. Clients must not use array indexes as color IDs.

**Error:** `500 Internal Server Error` if the palette cannot be retrieved:

```json
{ "success": false, "error": "Internal server error" }
```

### `GET /api/canvas/size`

The canvas size does not change while the server runs. The backend reads it from the database once at start and serves it from memory. The frontend requests it **once during initial page load**, alongside the palette, and keeps it locally. It is not fetched again after a `reset`; a page reload or an explicit full reinitialization may fetch it again.

**200 OK** — canvas dimensions:

```json
{ "width": 3, "height": 2 }
```

A cell is addressed by its position `pos = y * width + x`, starting at the top-left; valid positions are `0 <= pos < width * height`.

**Error:** `500 Internal Server Error` if the size cannot be retrieved:

```json
{ "success": false, "error": "Internal server error" }
```

### `GET /api/canvas`

The frontend requests the **full canvas snapshot once during initial page load**, alongside the palette and the canvas size. It does **not** poll this endpoint for routine updates. Later pixel changes arrive through WebSocket. A full snapshot is requested again after a `reset` or an explicit full reinitialization.

**200 OK** — current canvas snapshot:

```json
{
  "pixels": [5, 12, -1, -2, 5, -3],
  "eventId": 102,
  "timestamp": 1760000000000
}
```

- The snapshot does **not** contain the canvas dimensions: the frontend already has them from `GET /api/canvas/size`.
- `pixels`: **flat array of color IDs**. Array index is the pixel `pos`; the array length is exactly `width * height` (dimensions from `GET /api/canvas/size`).
- Any negative value (`colorId < 0`) represents an unpainted pixel, rendered with the canvas background. Palette color IDs must be non-negative; `0` is a valid color ID.
- `eventId`, `timestamp`: identify the **last event included in this snapshot**. `timestamp` is a Unix timestamp in milliseconds. For an empty event log both are `0`.

The snapshot and its `eventId`/`timestamp` must represent the **same event-history point**. The frontend must not miss updates between the HTTP snapshot and WebSocket subscription.

**Error:** `500 Internal Server Error` if the canvas snapshot cannot be loaded:

```json
{ "success": false, "error": "Internal server error" }
```

The server must not return a partial snapshot with `200 OK`.

**Compression.** The server keeps the snapshot serialized, and gzipped, until the next event changes it (MP-165), so 2000 pages loading at once do not each build and compress the same canvas. A client that accepts gzip (every browser) gets it with `Content-Encoding: gzip`, any other the plain JSON; both with `Vary: Accept-Encoding`. Caddy passes the gzipped response on as it is and compresses only the plain one.

### `POST /api/pixels`

The frontend computes `pos` using the canvas width obtained from `GET /api/canvas/size`. It sends **`pos`, not `x` and `y`**. `colorIndex` is a palette `id`, not its index in the palette array.

**Request:** `Content-Type: application/json`

```json
{ "pos": 4, "colorIndex": 12, "requestId": "3b241101-e2bb-4255-8caf-4136c566a962" }
```

The backend validates that `pos` is an integer in `0 <= pos < width * height`, and that `colorIndex` is an integer matching an existing palette ID. The server must not trust client-side calculations without validation. `requestId` is optional, see [Retries](#retries-requestid).

**201 Created:** the event id and the [cooldown](#cooldown) that starts with this pixel.

```json
{
  "success": true,
  "eventId": 103,
  "cooldownMs": 60000,
  "nextPlacementAt": 1760000060000,
  "retryAfterMs": 60000
}
```

**Error responses:**

| Status | Case                                             | JSON response                                                                               |
| ------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `400`  | Malformed body, a field missing or of wrong type | `{"success":false,"error":"colorIndex: Invalid input: expected number, received string"}`   |
| `400`  | Body is not valid JSON                           | `{"success":false,"error":"Malformed JSON body"}`                                           |
| `413`  | Body larger than 1 KiB                           | `{"success":false,"error":"Request body too large"}`                                        |
| `400`  | Position outside the canvas                      | `{"success":false,"error":"pos: pos must be less than 16384 (canvas 128x128)"}`             |
| `400`  | Integer that is not a palette ID                 | `{"success":false,"error":"Color not in palette"}`                                          |
| `422`  | `requestId` used before for another pixel        | `{"success":false,"code":"request_id_reused","error":"This requestId was already used..."}` |
| `423`  | The cell is in a [locked area](#locked-areas)    | `{"success":false,"code":"locked","error":"An administrator locked this area: ...",...}`    |
| `429`  | The user's cooldown still runs                   | `{"success":false,"code":"cooldown","error":"Wait 45 s before placing another pixel.",...}` |
| `429`  | Per-IP or per-user limit reached (no `code`)     | `{"success":false,"error":"Too many pixel submissions, please try again later."}`           |
| `500`  | Database insert failure                          | `{"success":false,"error":"Insert failed"}`                                                 |

The body is checked with the request schema from `@mifplace/shared` (`PlacePixelRequestSchema`, then the position check `positionSchema`). A `400` from that check carries the schema's message as one line, `field: message`, several problems joined with `; ` (`zodErrorMessage`). The exact wording comes from the schema and may change with it; clients show it, they do not parse it. `Color not in palette` and `Insert failed` are fixed strings of the backend.

### Retries: `requestId`

When the answer to `POST /api/pixels` is lost (the network dropped, a `5xx`, the server restarted), the client cannot know whether the pixel was placed. It sends the request again, with the same `requestId` (MP-71, NFR-4):

- **`requestId`:** a string the client makes for one placement, 16 to 64 letters, digits, `-` or `_` (`RequestIdSchema` in `@mifplace/shared`); the page sends `crypto.randomUUID()`. It goes in the body, not in a header such as `Idempotency-Key`: the request schema checks it with the other fields, and a client cannot send the id without the body it belongs to. Optional: without it every request is a new pixel, as for older pages and `curl`. A wrong format is a `400` like any other field.
- **A repeat** (the user already has a pixel with this `requestId`, same `pos` and `colorIndex`): `201` with the `eventId` of the first pixel and the [cooldown](#cooldown) state of now, measured from that pixel. Nothing is stored, the cooldown is not checked (the repeat is the pixel that started it) and nothing goes out on the [WebSocket](#2-websocket--apiws) again. This holds after a restart of the server and with no time limit: the id is kept with the event in the log (`events.request_id`, migration 010), and a unique index on `(user_id, request_id)` lets the database refuse a second pixel with the same id. The ids of different users do not meet.
- **The same `requestId` with another `pos` or `colorIndex`:** `422` with `code` `request_id_reused`, nothing is stored. A new pixel needs a new id.
- **The page** (`placePixel` in `frontend/src/api.ts`) retries when no answer comes or the answer is a `5xx`: twice, after 0.5 s and 1.5 s, always with the same `requestId`. It never retries a `4xx`: a `400`, a `401`, a `423` or a `429` will not change by asking again.
- **A lock added after the first request** does not refuse its repeat: the pixel was placed before the lock, and the repeat answers with it.

### Cooldown

One person places one pixel per cooldown (FR-8). The server checks it for every `POST /api/pixels`, in the same database transaction that stores the pixel, so several tabs, parallel requests or a script calling the API cannot place two (NFR-8). It is measured from the user's last pixel in the event log. Administrators have none (FR-14).

- **Length:** `PIXEL_COOLDOWN_SECONDS` (default `60`; `0` turns it off), until an administrator sets another one with `POST /api/admin/cooldown` ([Administrators](#administrators-apiadmin)). That value is stored and applies from the next pixel on, also after a restart. A pixel is measured against the length in force when it is placed: a shorter cooldown frees a waiting user at once.
- **The state** comes with every answer about placing, the same three fields (`CooldownStateSchema` in `@mifplace/shared`):

| Field             | Meaning                                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| `cooldownMs`      | The length for this user now, in ms (for a progress bar); `0` for an administrator or when it is off     |
| `nextPlacementAt` | When the next pixel is accepted, Unix ms by the server's clock; `null` when it can be placed now         |
| `retryAfterMs`    | The same as a wait from the moment of the answer, so a client with a wrong clock can count down; `0` now |

**Rejected:** `429` with the header `Retry-After` (whole seconds, rounded up) and, besides the usual body, `code` `cooldown` and the state. Nothing is stored. The per-IP and per-user limits also answer `429`, but without a `code`: the `code` tells them apart.

```json
{
  "success": false,
  "code": "cooldown",
  "error": "Wait 45 s before placing another pixel.",
  "cooldownMs": 60000,
  "nextPlacementAt": 1760000060000,
  "retryAfterMs": 44500
}
```

`error` is English, for developers; the page builds its own text from `retryAfterMs`.

**`GET /api/cooldown`:** the state of the signed-in user, for a page that has just opened (after a reload, in a new tab). Needs a session; `200`:

```json
{ "success": true, "cooldownMs": 60000, "nextPlacementAt": 1760000060000, "retryAfterMs": 44500 }
```

**The page** (`frontend/src/useCooldown.ts`) counts `retryAfterMs` down on `performance.now()` and does not place while it runs. It takes the state from every answer to a pixel (the `201` and the cooldown `429`) and asks `GET /api/cooldown` when it opens, when the tab becomes visible again and after the live connection comes back. That is at most a few requests a minute.

### History: `GET /api/history`

The History mode of the page plays the canvas back from the event log (FR-20, MP-49). It is for administrators only. It reads the log with this route, page by page from the start, and replays it itself; the server only reads the log (MP-111). The page keeps what it has read, also between visits (IndexedDB), so opening the mode again asks only for the events since.

```text
GET /api/history?afterEventId=0&afterTimestamp=0
```

Both parameters are required and form a checkpoint, as for [`/api/ws`](#connecting-and-resuming): `0`/`0` is the start of the log, any other is an event of the log with its time. The answer has at most 50 000 events after the checkpoint, in log order (by id, as the server replays it):

```json
{
  "positions": [7, 0, 7],
  "colorIds": [5, 2, 5],
  "timeDeltas": [1760000000000, 500, -100],
  "eventId": 3,
  "timestamp": 1760000000400,
  "lastEventId": 3
}
```

- **Columns instead of entries.** Event `i` paints the cell `positions[i]` (as in `toPosition`) with the palette color `colorIds[i]`. The three arrays always have the same length. Restores of an administrator are events like any other, so they are in it too.
- **Times as steps.** The time of event `i` is the time of event `i - 1` plus `timeDeltas[i]`; before the first event comes the checkpoint of the request (`afterTimestamp`), so on the first page the first step is the Unix time in milliseconds of the first pixel. A step can be negative: the log is in id order, and a server clock that went back gives a pixel an older time than the one before it.
- **`eventId`, `timestamp`:** the last event of the page, the checkpoint of the next request; the request's own checkpoint when the page is empty. **`lastEventId`:** the newest event in the log when the page was read, for a progress bar. The history has more while `eventId` is below it.
- **Nobody's name.** The history does not say who placed a pixel (NFR-11); there is no user in it.
- **`409`** with `{"success":false,"code":"history_changed","error":"..."}`: the log has no event with the checkpoint's id and time. A backup was restored and ids were issued again ([ADR-0003](https://tldr-mif.atlassian.net/wiki/spaces/MP/pages/17727489)), so the pages read so far may not be this log: start again from `0`/`0`.
- **`400`** with the usual error body when a parameter is missing or not a non-negative integer.

**Caching.** A full page is a closed part of the log, and the log only grows (ADR-0001), so it comes with `Cache-Control: private, max-age=3600`: a page that opens the History mode again within the hour does not ask the server again. The last page, which is not full and grows with every pixel, comes with `no-store`, as do the errors. A backup restored within that hour can leave a kept page that no longer matches the log; the page after it then gets the `409`.

**Size and time.** Measured on a log of 1 000 000 events (the load-test seed, with random pauses between pixels): 20 pages, each read and encoded in 6 ms on average (10 ms at most), 11.3 MB of JSON in all, 4.4 MB as Caddy sends it compressed.

**Administrators only.** It needs a session like every `/api` route, and the session must be an administrator's: anybody else gets `403` with `{"success":false,"code":"forbidden","error":"This is for administrators."}`, after the request is counted against the limit. Without accounts (a server started without auth) the route is open.

**On the page.** The clock button beside the place button, shown to administrators only, opens the mode on the same canvas, with the same zoom and drag; the bar under it becomes the player (`components/HistoryDock.vue`, the arithmetic in `timelapse.ts`). It plays the log in id order, from the canvas as it was at "Nuo" to the canvas at "Iki" (the whole log by default, both in whole minutes, local time). The speed is how much of the log a second of playback shows, from a minute to a day; the page picks the slowest that plays the period in a minute or less. A pause in the log (a night) plays for at most a second. Play and pause with the button or the space bar, any moment from the slider. Nothing can be placed meanwhile and the live pixels are drawn out of sight, without blooms, lights or the ticker; "Grįžti į gyvą drobę" or Escape shows the live canvas again. Each frame is drawn as one image (`drawCells` in `canvas.ts`). On the same 1 000 000 events the page reads and parses the 20 pages in about 25 ms beyond the network, keeps them as typed arrays of 16 bytes an event (26 MB with the room the arrays grow into), and the longest frame of the playback takes under 0.5 ms; going back from the slider replays from the empty canvas in 2 ms (Node 24, M-series Mac).

**The copy in the browser** (`historyCache.ts`). The log read is also kept in IndexedDB, so after a reload or on the next visit the page reads it from there and asks the server only from its checkpoint on. The 4.4 MB of a million events are then downloaded once, not on every visit.

- **Storage:** chunks of 50 000 events and a meta entry with the length and the checkpoint. A full chunk never changes, so a save writes only the last chunk, the new ones and the meta, in one transaction.
- **A failed save:** the transaction is undone as a whole, so the copy keeps what it had, and the next save writes the same tail again, not the whole copy.
- **Asking to keep it:** after the first save the page asks the browser to keep the site's data (`navigator.storage.persist()`), so that a short disk does not clear it. Chrome and Safari decide by themselves, Firefox asks the user; a no changes nothing else.
- **Why the copy cannot silently differ from the log:** the log only grows, and a restored backup issues the ids again. If the copy's checkpoint (id and time) is in the log, the copy is the beginning of it. Otherwise the server answers `409`, the page reads the log from the start and replaces the whole copy.
- **It is only a cache:** no IndexedDB, a private window, a full disk or a browser that cleared the site's data (Safari after 7 days without a visit) leave the page reading the log from the server, as without it.
- **Nothing personal is kept:** the log has no users and is the same for everyone signed in.

### Accounts: `/api/auth/*`

The accounts are Clerk's: signing up (open in production since 2026-12-18; the sign-up mode of the Clerk instance decides), signing in, passwords and email codes, sessions and every email. The server has no routes for them. It keeps one row per person in its own database (`users`) for the pixels, the role and the block, and answers two routes:

| Route                  | Success                                                                           |
| ---------------------- | --------------------------------------------------------------------------------- |
| `GET /api/auth/me`     | `200` with `user`: who is signed in, and may use the canvas                       |
| `GET /api/auth/config` | `200` with `publishableKey`: Clerk's publishable key, for a page built without it |

```json
{ "success": true, "user": { "email": "jonas@mif.stud.vu.lt", "role": "user" } }
```

`role` is `user` or `admin`. The schemas are in `@mifplace/shared` (`auth.ts`). Both routes answer with `Cache-Control: no-store`.

**Rules**

- **Who may use the canvas:** a Clerk account with a verified address in a domain of `ALLOWED_EMAIL_DOMAINS` or its subdomains (`vu.lt` by default), and not one with `+` before the `@` (it reaches the same mailbox, so one person could have many accounts). The account may have other addresses too: the server takes the first verified one that is allowed, the primary address first. Addresses are trimmed and lower-cased.
- **The local account** is made on the first request of a person, with the verified addresses the server gets from the Clerk Backend API. An account of the earlier password sign-in with the same address is linked to the Clerk account instead, so its pixels stay its own.
- **Roles:** `user`, or `admin` for the verified accounts whose addresses are in `ADMIN_EMAILS`. The server applies the list at every start and when such an address first signs in; an address taken out of the list loses the role at the next start.
- **Blocked accounts** (`POST /api/admin/users/:id/block`) are refused by every route, Clerk sessions or not.
- **API keys** are for administrators, for `curl` and Bruno: a [Clerk API key](https://clerk.com/docs/guides/development/machine-auth/api-keys) of the account, sent as `Authorization: Bearer ak_…`, works on every `/api` route like a session of its owner, and does not end after a minute. The key of anybody else, or of an administrator who lost the role, is answered `403 forbidden`. The WebSocket takes sessions only. The server asks Clerk about the key on every request, so a revoked key stops at once; `sessions/end` does not revoke keys. How to make and revoke one: [deploy/README.md](../deploy/README.md#api-keys-for-administrators).
- **Deleting an account** happens in Clerk: the person deletes it in their Clerk profile, or an administrator in the Clerk Dashboard. Clerk tells the server with the [webhook](#clerk-webhook-post-apiwebhooksclerk), and the server marks the local account deleted (`deletedAt`) and closes its live connections. Nothing in it is erased: the address, the link to the Clerk user, the role, a block and the pixels stay. Signing up again in Clerk with the same address brings the person back to this account, active again, with its pixels and with its block, if it has one. A deletion whose webhook never arrived (the server was down, the endpoint not set up) is found at the next start: the server asks Clerk which of its linked users still exist and marks the rest the same way.
- **Same site only:** a request other than `GET` with an `Origin` header of another site is refused (`403 forbidden_origin`). The page's own host is allowed, `WS_ALLOWED_ORIGINS` adds others.

**Errors** have the usual body plus a `code` the page can pick its text by. The same answers come from every route that needs a session:

```json
{
  "success": false,
  "code": "email_not_allowed",
  "error": "A verified vu.lt email address (without \"+\") is required."
}
```

| Status | `code`               | Case                                                                    |
| ------ | -------------------- | ----------------------------------------------------------------------- |
| `401`  | `unauthenticated`    | No Clerk session, or it expired or was revoked                          |
| `403`  | `email_not_verified` | Signed in to Clerk, but the account has no verified address             |
| `403`  | `email_not_allowed`  | No verified address is allowed: another domain, or an address with `+`  |
| `403`  | `banned`             | The account is blocked                                                  |
| `403`  | `forbidden`          | An API key whose owner is not an administrator                          |
| `429`  | none                 | Per-IP limit reached (see rate limits above)                            |
| `503`  | `internal`           | `config`: the server has no `CLERK_PUBLISHABLE_KEY`                     |
| `500`  | `internal`           | Anything else, such as the Clerk Backend API failing on a first sign-in |

### Clerk webhook: `POST /api/webhooks/clerk`

Clerk calls it when a user is deleted (event `user.deleted`), so the server can mark that account deleted (see "Deleting an account" above). It needs no session and no same-site `Origin`: the request is signed by Clerk (Svix headers `svix-id`, `svix-timestamp`, `svix-signature`) with the secret of the endpoint, `CLERK_WEBHOOK_SIGNING_SECRET`. Without that setting the route does not exist (it answers like any `/api` route without a session, `401`), and the server says so in its log at start. Setting it up in the Clerk Dashboard: [deploy/README.md](../deploy/README.md#first-setup).

| Status | Body                                                                     | Case                                                                                                         |
| ------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `200`  | `{"success":true}`                                                       | `user.deleted`: the account is marked deleted, or there is none for that Clerk user, or it is marked already |
| `200`  | `{"success":true}`                                                       | Any other event: nothing happens                                                                             |
| `400`  | `{"success":false,"error":"Invalid webhook signature"}`                  | No signature, a wrong one, or one older than 5 minutes                                                       |
| `400`  | `{"success":false,"error":"user.deleted without a user id"}`             | A signed `user.deleted` without `data.id`                                                                    |
| `413`  | `{"success":false,"error":"Request body too large"}`                     | The body is larger than 64 KiB                                                                               |
| `429`  | `{"success":false,"error":"Too many requests, please try again later."}` | `RATE_LIMIT_WEBHOOK_PER_MINUTE`                                                                              |
| `500`  | `{"success":false,"error":"Internal server error"}`                      | The database failed                                                                                          |

Clerk sends an event again later after any answer other than `2xx`, so a `500` or a refused signature (a wrong secret in `app.env`) is not lost once fixed. The signature covers the exact bytes of the body, so the server checks it before parsing the JSON. The log gets one line per event with the local user id, never the address: `Clerk webhook: user 42 was deleted in Clerk, the account is marked deleted`.

### Health: `GET /health`

Public, without a session and without a rate limit: for Docker's `HEALTHCHECK` (every 30 s), the load test and a monitor outside. So it only reads what is cheap (counters in memory, the process's memory, a few `stat` calls, `SELECT 1`), never calls Clerk, and shows no error messages, file names or settings; those are in [`GET /api/admin/health`](#health-for-administrators-get-apiadminhealth). The answer is never cached (`Cache-Control: no-store`) and ends with a newline, so after `curl -s` the shell prompt starts on a line of its own (`GET /api/admin/health` too).

```json
{
  "status": "ok",
  "warnings": [],
  "commit": "f31f091",
  "DB": { "status": "ok", "latencyMs": "0.02" },
  "WS": {
    "open": 412,
    "buffered": 0,
    "bufferedMemory": 0,
    "slowDropped": 0,
    "overBudgetDropped": 0,
    "terminated": 3
  },
  "uptimeSeconds": 86400,
  "memory": { "rssMb": 180, "limitMb": 2048 },
  "eventLoop": { "p99Ms": 3.4 },
  "disk": { "freeMb": 31500 },
  "canvas": { "unsavedEvents": 120, "saveFailing": false }
}
```

| `status`   | HTTP  | Case                                                                    |
| ---------- | ----- | ----------------------------------------------------------------------- |
| `ok`       | `200` | Nothing is wrong                                                        |
| `degraded` | `200` | The server works, but something in `warnings` needs a look              |
| `down`     | `503` | `SELECT 1` failed: the database does not answer (`DB.status` is `down`) |

`degraded` is a `200` on purpose: Docker keeps the container healthy and does not need to restart it, while a monitor outside sees the status and the reason. `warnings` holds, in this order:

| Warning               | When                                                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `disk_low`            | Less than 1 GiB free on the disk of the database. Full, SQLite refuses every pixel while `SELECT 1` still answers |
| `memory_high`         | Resident memory above 80 % of the container's limit (`mem_limit`); at the limit the container is killed           |
| `event_loop_slow`     | The 99th percentile of the event loop delay over the last minute is above 200 ms: every request and message waits |
| `canvas_save_failing` | The last save of the canvas for the next start failed (MP-166); it clears with the next save that succeeds        |
| `writes_failing`      | A pixel insert failed in the last 5 minutes for a reason other than the cooldown, a lock or a reused `requestId`  |

The fields:

- `commit`: the first 7 characters of the commit of the image (`dev` outside a Docker build).
- `DB.latencyMs`: how long `SELECT 1` took, a string with two decimals.
- `WS`: the open WebSocket connections, the bytes queued for them and the memory those take (a batch the clients share counted once), and how many clients were dropped for being too slow, over the memory budget, or for missing a pong.
- `uptimeSeconds`: since the server started. A small number nobody expected means a restart, for example the container killed at its memory limit.
- `memory.rssMb`: the process's resident memory in MiB; `limitMb`: the container's limit, `null` without one.
- `eventLoop.p99Ms`: the event loop delay over the last full minute (the first minute after a start: so far).
- `disk.freeMb`: free space on the disk of the database; `disk` is `null` when it cannot be read.
- `canvas.unsavedEvents`: the events the saved canvas does not have yet, which the next start would replay from the log; `saveFailing` as `canvas_save_failing`.

Without a monitor (the tests of single routes) the answer ends after `WS`.

#### Health for administrators: `GET /api/admin/health`

The same check with everything the server knows about itself, for an [administrator](#administrators-apiadmin): the full numbers in bytes, the messages of the errors and a few settings. It is behind the session check and the admin rate limit like every admin route, and answers `200` whatever the status (`401` without a session, `403` for anyone else).

```json
{
  "success": true,
  "status": "degraded",
  "warnings": ["writes_failing"],
  "commit": "f31f091",
  "DB": { "status": "ok", "latencyMs": "0.02" },
  "WS": { "open": 412, "...": "..." },
  "startedAt": 1797347276436,
  "uptimeSeconds": 86400,
  "node": "v24.11.0",
  "memory": {
    "rss": 188743680,
    "heapUsed": 61865984,
    "heapTotal": 80740352,
    "external": 9437184,
    "arrayBuffers": 4194304,
    "limit": 2147483648
  },
  "eventLoop": { "windowSeconds": 60, "p50Ms": 0.9, "p99Ms": 3.4, "maxMs": 12.1 },
  "disk": { "freeBytes": 33030144000, "totalBytes": 84552294400 },
  "database": { "bytes": 52428800, "walBytes": 4194304 },
  "canvas": {
    "lastEventId": 120345,
    "lastEventAt": 1797347270000,
    "savedUpTo": 120225,
    "savedAt": 1797347100000,
    "unsavedEvents": 120,
    "lastSaveError": null
  },
  "writes": {
    "failures": 1,
    "lastFailure": { "at": 1797347200000, "message": "database or disk is full" }
  },
  "start": { "canvasLoadMs": 35, "canvasReplayedEvents": 1520 },
  "clerkWebhook": true
}
```

Times are Unix milliseconds, sizes bytes. Beyond `GET /health`:

- `startedAt`, `node`: when the server started and its Node version.
- `memory`: `process.memoryUsage()` as it is: the resident memory, the V8 heap in use and reserved, the memory outside the heap and in Buffers alone; `limit` the container's limit, `null` without one.
- `eventLoop`: the median, the 99th percentile and the worst delay of the last full window, `windowSeconds` long.
- `disk`: free and total; `database`: the database file and its write-ahead log.
- `canvas`: the last event in memory and its time (`null` before the first pixel), the last event of the saved canvas and when it was saved (`0` and `null` when none is), and the last save that failed, which stays after a later save succeeds (the warning clears).
- `writes`: pixel inserts that failed since the start, the reason the cooldown, a lock and a reused `requestId` aside, and the last one. Each is also in the log as `Insert failed:`.
- `start`: how long building the canvas in memory took at the start and how many events it replayed from the log.
- `clerkWebhook`: whether `POST /api/webhooks/clerk` is on (`CLERK_WEBHOOK_SIGNING_SECRET`).

### Administrators: `/api/admin/*`

What an administrator can do to accounts (FR-13), to the cooldown (FR-16) and to the canvas (FR-15, FR-17). There are no admin screens yet: the routes are called with the Clerk session of an administrator, for example from the browser console of the page, where the browser sends Clerk's `__session` cookie by itself, or with an administrator's API key ([Accounts](#accounts-apiauth)). Every action is written to the table `admin_log` (who, what, to whom, when; a change of the cooldown with its new value, a canvas action with its details as JSON).

| Route                                    | Body               | Does                                                                                               |
| ---------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------- |
| `GET /api/admin/users?query=<text>`      | none               | Up to 20 accounts whose address contains the text; a number also finds that user id, first         |
| `POST /api/admin/users/:id/block`        | `{ "reason" }`     | Blocks the account: it cannot sign in, its Clerk sessions are revoked, its live connections closed |
| `POST /api/admin/users/:id/unblock`      | none               | Lifts the block                                                                                    |
| `POST /api/admin/users/:id/sessions/end` | none               | Signs every browser of the account out (revokes its Clerk sessions); its owner can sign in again   |
| `GET /api/admin/cooldown`                | none               | The [cooldown](#cooldown) in force                                                                 |
| `POST /api/admin/cooldown`               | `{ "cooldownMs" }` | Sets the cooldown while the server runs                                                            |
| `GET /api/admin/locks`                   | none               | The [locked areas](#locked-areas) in force, oldest first                                           |
| `POST /api/admin/locks`                  | `{ "area" }`       | Locks an area: from the next pixel on only administrators place there (`201`)                      |
| `DELETE /api/admin/locks/:id`            | none               | Lifts a lock                                                                                       |
| `POST /api/admin/restore`                | see below          | [Restores an area](#restoring-an-area) to how it looked at a moment                                |
| `GET /api/admin/health`                  | none               | [The health of the server](#health-for-administrators-get-apiadminhealth) with the details         |

`:id` is the `id` of the account from the search. The search answers `{"success":true,"users":[...]}`, the others `{"success":true,"user":{...}}` with the account after the action (`sessions/end` adds `ended`, see below):

```json
{
  "id": 12,
  "email": "jonas@mif.stud.vu.lt",
  "role": "user",
  "createdAt": 1760000000000,
  "verifiedAt": 1760000060000,
  "bannedAt": null,
  "banReason": null,
  "deletedAt": null,
  "sessions": 2
}
```

`deletedAt` is when the owner deleted their Clerk account ([Accounts](#accounts-apiauth)), `null` for an account in use. A deleted account is still found and can still be blocked, so a block holds if the person signs up again with the same address.

Times are Unix milliseconds. `sessions` is the number of signed-in browsers: the active sessions of the account in Clerk, which the server asks for every account it answers with (for a search, for all of them at once). It is `null` when Clerk failed or did not answer within 5 seconds, and for an account not linked to Clerk (a row left from the old password sign-in, without `clerk_user_id`); `null` means "not known", not `0`. After a block or `sessions/end` it is `0` (or `null` for an account not linked to Clerk).

A block and `sessions/end` wait for Clerk to revoke every active session of the account, then close its live connections (WebSocket, close code `4401`), and answer only after that. `sessions/end` answers how many sessions Clerk revoked:

```json
{ "success": true, "user": { "id": 12, "sessions": 0, "...": "..." }, "ended": 2 }
```

For an account not linked to Clerk nothing is asked of Clerk: `ended` is `0`, `sessions` is `null`, and its live connections are closed all the same.

When Clerk fails or does not answer within 5 seconds, both routes answer `502` with the code `clerk_unavailable`, and the live connections are closed anyway. After a block the block is in force all the same (the account is refused on every request, Clerk session or not); only its Clerk sessions may be left, so the `error` text points to `sessions/end`. `sessions/end` can simply be repeated: it revokes whatever is still active. Each attempt is written to `admin_log` (`block`, `end_sessions`), also when Clerk then failed.

The cooldown routes take and answer milliseconds. `cooldownMs` is a whole number from `0` (off) to `86400000` (a day), or `null` to go back to `PIXEL_COOLDOWN_SECONDS`. Both answer:

```json
{ "success": true, "cooldownMs": 30000, "defaultCooldownMs": 60000, "setByAdmin": true }
```

`defaultCooldownMs` is `PIXEL_COOLDOWN_SECONDS`, `setByAdmin` says whether `cooldownMs` is an administrator's value.

| Status | `code`              | Case                                                                                                                                                                 |
| ------ | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | `invalid_request`   | No `query`, no `reason`, a `cooldownMs` out of range, or the account is an administrator (take the address out of `ADMIN_EMAILS` first)                              |
| `400`  | `invalid_request`   | An `area` that is not on the canvas or has its corners the wrong way round; a restore over 4096 cells, without a moment or with two, or with an `at` outside the log |
| `401`  | `unauthenticated`   | No session                                                                                                                                                           |
| `403`  | `forbidden`         | The signed-in user is not an administrator                                                                                                                           |
| `404`  | `not_found`         | No account with that id (also for user 0); no lock in force with that id                                                                                             |
| `502`  | `clerk_unavailable` | A block or `sessions/end`: Clerk failed or did not answer within 5 seconds, its sessions may not be revoked (the block is in force, the live connections are closed) |

The role is read from the database on every request, so a role taken away stops working at once.

#### Areas

An `area` is a rectangle of cells, `x0..x1` and `y0..y1` with both ends included, so one cell is `{"x0":5,"y0":7,"x1":5,"y1":7}`. The corners must be in order (`x0 <= x1`, `y0 <= y1`) and on the canvas (`x1 < width`, `y1 < height`). The schema is `CanvasAreaSchema` in `@mifplace/shared`.

#### Locked areas

A locked area (FR-17) refuses pixels from everybody but the administrators. The server checks the lock in the same database transaction that stores the pixel, before the [cooldown](#cooldown). So it also refuses a pixel sent a moment after the lock, however many tabs send it. The database keeps locks (`canvas_locks`, migration 011), and they hold after a restart until an administrator lifts them. Lifting keeps the row with who lifted it and when.

`POST /api/admin/locks` with `{ "area": {...} }` answers `201`. If a lock over exactly those cells is already in force, it answers `200` with that lock and adds none, so lifting it once opens the area. Overlapping areas are separate locks. `GET` answers `{"success":true,"locks":[...]}` and `DELETE /api/admin/locks/:id` answers `200` with the lock it lifted:

```json
{
  "success": true,
  "lock": {
    "id": 3,
    "area": { "x0": 10, "y0": 20, "x1": 25, "y1": 31 },
    "createdBy": 1,
    "createdAt": 1760000000000
  }
}
```

The server refuses a user's pixel inside the area with `423` and `code` `locked`. It stores nothing and starts no cooldown. The page says which area is locked, from `area` ("Sritis (10, 20)–(25, 31) užrakinta. Pasirink kitą langelį."), lets go of the cell and does not retry.

```json
{
  "success": false,
  "code": "locked",
  "error": "An administrator locked this area: pixels cannot be placed here for now.",
  "area": { "x0": 10, "y0": 20, "x1": 25, "y1": 31 }
}
```

The canvas does not show locked areas yet. A user finds one by placing in it.

#### Restoring an area

`POST /api/admin/restore` puts an area back the way it was at a moment (FR-15), for example after vandalism. Lock the area first, or the vandal can draw over it again at once.

```json
{ "area": { "x0": 10, "y0": 20, "x1": 25, "y1": 31 }, "at": 1760000000000, "blankColorId": 1 }
```

- **The moment** is exactly one of two fields. `at` is a time in Unix ms and means the newest pixel placed at or before it. `eventId` is an event id from the log, and `0` is the empty canvas before the first pixel. For `at`, the server takes the event with the highest id whose time is not after `at`. These answer `400`: an `eventId` after the last event, and an `at` before the first pixel or after the server's clock. So a time in seconds instead of milliseconds fails, instead of restoring the area to an empty canvas.
- **`dryRun: true`** answers what the restore would do and writes nothing: no pixels, no live message, no admin log row. Try it first. The answer says which moment the server picked (`toEventId` and its time `toEventAt`) and who placed pixels in the area after it (`changedBy`). If `changedBy` holds honest users too, the moment is too early.
- **Fields:** the body has only `area`, one moment, `blankColorId` and `dryRun`. Any other field, in the body or inside `area`, is a `400` that names it, so a misspelt `dry_run` never runs a real restore.
- **What it writes:** a cell whose colour now differs from its colour at the moment gets a new pixel of the administrator, with the time of the request. The restore deletes and changes nothing (ADR-0001). The history keeps the pixels it undid and the restore after them, and a timelapse (FR-20) and the history of a cell show both. Cells that did not change get nothing. A locked area does not stop a restore.
- **Cells painted on an empty canvas:** a cell that had no colour at the moment and has one now cannot become unpainted again, because there is no event for that. Without `blankColorId` it keeps its colour, and the answer counts it in `blankCells`. `blankCells` also counts such cells that already have the blank colour, so it can be larger than `written`. With `blankColorId` (a palette id) it gets that colour. A cell with no colour then and now gets nothing either way.
- **Undoing a restore:** restore the same area to `firstEventId - 1` of its answer. Every cell gets back its colour from before the restore, the cells painted with `blankColorId` too. Pixels placed in the area after the restore go as well. A restore that wrote nothing has `firstEventId` `null` and nothing to undo.
- **Size and time:** at most 4096 cells (64 x 64) per request; a larger area takes several. The limit keeps one restore to one live message of about 70 KB. Measured on 1 000 000 events, a 64 x 64 restore that changes every cell takes about 9 ms. A dry run also reads every pixel of the area after the moment: going back to the first event of that log, 537 000 pixels, took about 120 ms. Both run in a write transaction, so other requests wait meanwhile.
- **The open pages** get the new pixels on the [WebSocket](#2-websocket--apiws) like any others, in one `pixels` message (the restore is one step, and the server sends what came within 100 ms together). A page that reconnects later catches up from the log.
- **The admin log** gets one `restore` row. It holds the area, the moment (`toEventId`, and `at` when given), `blankColorId` and `blankCells`. It also holds how many pixels the restore wrote and the ids of the first and the last, which are consecutive.

`200`:

```json
{
  "success": true,
  "dryRun": false,
  "toEventId": 5120,
  "toEventAt": 1760000000000,
  "changedBy": null,
  "changes": 37,
  "written": 37,
  "firstEventId": 6001,
  "lastEventId": 6037,
  "blankCells": 4
}
```

`toEventId` is the moment that was used and `toEventAt` its time (`null` for `0`). `changedBy` is `null` here: only a dry run answers it, as a list of who placed pixels in the area after the moment, most pixels first, with the id of their first pixel there and the times of their first and last (`[{ "userId": 42, "pixels": 39, "firstEventId": 5121, "firstAt": 1760000190000, "lastAt": 1760000370000 }]`). A restore to `firstEventId - 1` puts the area back to just before that user began. `changes` is how many cells differ from the moment: in a dry run the cells that would be written, otherwise the same as `written`. `firstEventId` and `lastEventId` are `null` when nothing was written. `blankCells` counts the cells painted on an empty canvas (see above).

#### An administrator's session, step by step

There is no admin page yet (MP-152). Sign in as an administrator, open the browser console on the canvas page and paste one block at a time, reading each answer before the next. The page's own origin and Clerk's `__session` cookie make the calls work. The corners of `area` are the coordinates the page shows under the mouse and in the loupe.

Helpers, once. `admin` throws with the server's reason on any refusal, so a failed step stops there.

```js
const admin = async (method, path, body) => {
  const res = await fetch(`/api/admin${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const answer = await res.json();
  if (!answer.success) throw new Error(`${res.status}: ${answer.error}`);
  return answer;
};
const time = (ms) => (ms === null ? 'the empty canvas' : new Date(ms).toLocaleTimeString());
const area = { x0: 50, y0: 52, x1: 77, y1: 66 };
```

1. Stop the vandal. Keep `lock.id` for step 5.

```js
const { lock } = await admin('POST', '/locks', { area });
```

2. Look at everyone who painted the area, from the empty canvas on, and find the vandal's row. `blankColorId: 1` (white, as the page draws an empty cell) also clears what was scribbled on cells nobody had painted; without it those cells stay, counted in `blankCells`.

```js
const all = await admin('POST', '/restore', { area, eventId: 0, blankColorId: 1, dryRun: true });
console.table(
  all.changedBy.map((row) => ({ ...row, from: time(row.firstAt), to: time(row.lastAt) }))
);
```

3. Look at the restore to just before the vandal's first pixel (here the vandal is user 42; `GET /api/admin/users?query=42` shows the account).

```js
const vandalId = 42; // put the userId of the vandal's row from the table of step 2 here
const vandal = all.changedBy.find((row) => row.userId === vandalId);
if (!vandal) throw new Error(`user ${vandalId} is not in the table of step 2`);
const moment = { eventId: vandal.firstEventId - 1, blankColorId: 1 };
const dry = await admin('POST', '/restore', { area, ...moment, dryRun: true });
console.log(`back to ${time(dry.toEventAt)}: ${dry.changes} cells change`);
console.table(dry.changedBy);
```

4. Restore. The answer says how many cells it wrote; keep `firstEventId` for an undo.

```js
const restored = await admin('POST', '/restore', { area, ...moment });
console.log(`written: ${restored.written}, first event ${restored.firstEventId}`);
```

5. Only if it was the wrong moment, undo it. When the area is safe, lift the lock.

```js
// await admin('POST', '/restore', { area, eventId: restored.firstEventId - 1 });
// await admin('DELETE', `/locks/${lock.id}`);
```

Picking the moment: a moment a little too late leaves the vandal's first pixels in place, and `changedBy` cannot show that, because it only lists pixels after the moment. That is why step 2 starts from the empty canvas and step 3 uses the vandal's `firstEventId - 1`. If an honest user painted in the area after the vandal began, the table of step 3 lists them too: their pixels there go as well. `at` (a time in Unix ms) works in place of `eventId`, for example `Date.now() - 10 * 60_000`; a time before the first pixel is a `400` that says so.

## 2. WebSocket — `/api/ws`

WebSocket delivers **pixel updates from server to client**. Clients place pixels through HTTP `POST /api/pixels`. The connection also uses standard WebSocket **ping/pong control frames** for connection health; those are not application JSON pixel messages.

**Only for signed-in visitors.** The upgrade request needs Clerk's `__session` cookie, which the browser sends by itself (or an `Authorization: Bearer` header), of a person who may use the canvas; otherwise the server answers `401` instead of upgrading. When an administrator blocks the account or ends its sessions, the server closes its connections with code `4401`. A browser cannot see why an upgrade was refused, so when a connection is closed with `4401` or a new one is not accepted, the page asks `GET /api/auth/me` and shows the sign-in screens if nobody is signed in; otherwise it keeps reconnecting as described below. A plain drop, such as a restart of the server, does not make the pages ask.

### Connecting and resuming

**Initial connection after the snapshot:**

```text
/api/ws?afterEventId=102&afterTimestamp=1760000000000
```

The two optional resume parameters form one logical checkpoint:

- **Both provided:** the server validates the event ID and timestamp, sends events strictly **after** that checkpoint (catch-up), then continues with new live events.
- **Neither provided:** the server sends **only new events** after connection; it does not replay history.
- **Only one provided, invalid values, unknown ID, mismatched timestamp, or checkpoint too old** (more than `WS_MAX_BACKLOG` events behind, 10,000 by default)**:** the server sends `reset`.

Keeping `eventId` and `timestamp` separate replaces the previous combined `cursor` field. The timestamp remains necessary to detect reused IDs after a database restore (ADR-0003, R2).

### `pixels` — catch-up after disconnection

When a client reconnects after being offline, the server replays events it missed, in order. Example:

```json
{
  "type": "pixels",
  "pixels": [
    [103, 4, 12],
    [104, 5, 5]
  ],
  "eventId": 104,
  "timestamp": 1760000000100
}
```

Each entry is `[eventId, pos, colorId]`. The client applies events in order and saves `eventId` and `timestamp` **only after successfully applying** the batch. The server must not create a gap between catch-up and live delivery. The client must not apply the same event twice: a live batch is one message for every client and may repeat events up to the client's checkpoint (stored before it connected, sent after), so the client skips every event whose `eventId` is not greater than its checkpoint.

### `pixels` — live updates for all connected clients

When any user successfully places a pixel via `POST /api/pixels`, the backend records the event and sends it to **all connected clients, including the sender**, as part of a live update batch:

```json
{
  "type": "pixels",
  "pixels": [[105, 1, 5]],
  "eventId": 105,
  "timestamp": 1760000000200
}
```

The server batches live changes every **100 ms**, sending a JSON text message **only when at least one pixel changed**. It sends changed events, **not the entire canvas, palette, or dimensions**. The same message shape is used for catch-up and live updates so the frontend can use one handler; the distinction is _when_ the events are sent.

### `reset` — cannot resume

```json
{ "type": "reset" }
```

Sent when the resume checkpoint is malformed, unknown, mismatched, or too far behind; the server then closes the connection (code 1000). The client requests a fresh `GET /api/canvas` snapshot and reconnects using the new `eventId` and `timestamp`. The palette and the canvas size need not be reloaded.

### `online` — how many pages are connected

```json
{ "type": "online", "count": 7 }
```

`count` is the number of open live connections, the receiving page included: open pages, not people (one person with two tabs counts twice; people cannot be told apart before sign-in). A page gets it right after it connects (after the catch-up `pixels`, if any; not with a `reset`), and every page gets it again when the number changes, at most once every `WS_ONLINE_MS` (2 seconds by default) and only if it differs from the last count that page got, so a page never gets the same count twice in a row. It does not touch the checkpoint. The page shows it while it is connected.

### Ping/pong — connection heartbeat

The **backend starts a heartbeat timer for each WebSocket connection**. When no other activity has occurred for **15 seconds**, it sends a standard WebSocket **ping control frame**. The client replies with a **pong control frame**; browser WebSocket implementations normally handle this automatically, without application JavaScript.

- **Server → client:** WebSocket `ping` control frame (not JSON).
- **Client → server:** WebSocket `pong` control frame (not JSON). The client sends no application messages; the server closes a connection that sends one (code 1003).
- **If no pong arrives:** the server marks the connection as unresponsive, closes it, and releases its connection resources. (suggested: 10 seconds after ping).
- The client can detect a closed connection and reconnect with increasing delay and jitter. Neither ping nor pong changes pixel data or the saved event checkpoint.

**Connection recovery:** On disconnect, reconnect using the last **successfully applied** `eventId` and `timestamp`. If the client cannot safely reconcile events, it reloads the snapshot.

### Polling instead of the WebSocket: `GET /api/events`

Cloudflare, in front of production, holds only about 1400 WebSockets from one client address and answers further upgrades with `503` itself, without reaching the server ([load test](load-test.md), MP-163). Many students behind one campus address could meet that. So a page whose socket is refused **3 times in a row** (closed without ever opening) stops reconnecting in a loop and asks for the updates over HTTP instead:

```text
GET /api/events?afterEventId=102&afterTimestamp=1760000000000
```

Both parameters are required and mean what they mean for `/api/ws`. The answer is one live message, the same the socket would send first when connecting with that checkpoint, with `Cache-Control: no-store`:

- **`pixels`** with the events after the checkpoint that went out to the sockets so far, in order. Events stored but not yet sent come with the next poll, as they come with the next batch on a socket. Nothing new: `pixels` is empty and `eventId`/`timestamp` are the checkpoint of the request.
- **`reset`**: the checkpoint is unknown, mismatched or more than `WS_MAX_BACKLOG` events behind. The page loads `GET /api/canvas` again and goes on from its checkpoint.
- **`400`** with the usual error body when a parameter is missing or not a non-negative integer.

It needs a session like every `/api` route (a `401` makes the page ask `GET /api/auth/me`). No `online` count comes this way, and a polling page is not counted in it. The page polls every 2 to 4 seconds (4 s with a jitter of up to half, so a pixel waits under 4 s, within the 5 s of NFR-1), waits longer after each failed poll (doubling up to 30 s), and tries the socket again every 30 to 60 seconds; once a socket opens it is live again and stops polling. It shows "Atnaujinama kas kelias sekundes" instead of the live dot meanwhile.

## 3. Frontend/backend flow

1. **Initial page load:** once Clerk has signed the visitor in and `GET /api/auth/me` answers `200`, frontend requests `GET /api/palette`, `GET /api/canvas/size` and `GET /api/canvas` once, stores the palette, dimensions, full flat color array, `eventId`, and `timestamp`.
2. **Subscribe:** frontend opens `/api/ws?afterEventId=<eventId>&afterTimestamp=<timestamp>`; backend sends any events missed since the snapshot, then streams live updates.
3. **Place pixel:** frontend calculates `pos = y * width + x` and sends `POST /api/pixels` with `pos`, `colorIndex` and a new `requestId` (the same one again on a retry); backend validates, answers a repeat with the first pixel, checks the cooldown, saves, and broadcasts the event to all connected clients. The answer carries the cooldown that starts; after a reload the page asks `GET /api/cooldown`.
4. **Apply updates:** frontend changes only the positions specified by incoming `pixels` events; it does not fetch the full canvas again after each update.
5. **Recover:** after a disconnect, frontend reconnects using its last applied checkpoint. If it receives `reset`, it fetches a new full canvas snapshot and subscribes again. It keeps the existing palette and canvas size unless it needs a full reinitialization. If the socket is refused 3 times in a row, it polls `GET /api/events` from its checkpoint instead and tries the socket now and then.
6. **Connection health:** backend sends WebSocket ping frames after 15 seconds of inactivity; clients respond with pong; dead connections are closed to free server resources.
