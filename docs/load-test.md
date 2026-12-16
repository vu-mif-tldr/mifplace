# Load test

How many people the single-process design (Node, SQLite in WAL mode, the canvas in memory, ADR-0005) can serve, measured instead of estimated (MP-66). The load model: 2000 users, each placing one pixel a minute (the cooldown), every one of them loading the page once, all 2000 reloading at the same moment after a deploy, and 2000 pages holding the WebSocket open.

## In short

Measured on 2026-12-13 on an Apple M5 Pro, the server as a local process and in Docker limited to one CPU and 1 GiB (the app's container on the production VM then; 2 GiB since MP-164); the details are in [Results](#results). On 2026-12-14 the main scenarios ran again on the production VM through Cloudflare and Caddy ([Results on the VM](#results-on-the-vm)).

- **The target is met many times over.** 2000 users placing a pixel a minute (32.8 a second) after all of them loaded the page: `POST /api/pixels` p95 2.5 ms and p99 5.4 ms in one CPU (target: p95 under 100 ms), no failed request, 8 % of the core on average. With the 2000 WebSockets open as well: p95 28.6 ms, 22 % of the core, every event delivered, p95 61 ms after it was written.
- **The first bottleneck is the spike, not the pixels.** 2000 pages loading at the same moment keep the one event loop busy for 0.8 to 1.2 s, much of it in `GET /api/canvas`, which builds and serializes the 16 384 cells again for every request. In one CPU the last of the 2000 pages was complete after 1.3 s over open connections, after 5.1 s when the 2000 also opened their TCP connections at that moment. Nothing failed; pixels and WebSocket batches wait while it lasts. Since MP-165 the snapshot is serialized and gzipped once per change: the pages are complete about twice as fast and the loop stops for 0.7 to 0.9 s instead of 1.4 to 1.5 s ([after MP-165](#after-mp-165-the-snapshot-once-per-change)).
- **Headroom of the pixel path: about 100 times** in one CPU: without the cooldown it placed 3200 pixels a second with all 2000 WebSockets open (p95 51 ms, nothing failed, no event missed) and 6400 a second without them. Above that pixels queue up rather than fail; with the sockets the memory then grows towards the 1 GiB limit (outgoing WebSocket buffers, see the follow-ups).
- **The database grows by about 51 bytes an event** with its indexes: 137 MiB a day if all 2000 users placed a pixel every minute around the clock, 27 MiB a day at a fifth of them.
- **The start reads the log at 0.24 µs an event** in one CPU: 0.26 s for a million events, 2.4 s for ten million. A day of all 2000 users (2.8 million events) adds 0.7 s. Since MP-166 that is only the first start: the server saves the canvas and later starts from it in 0.2 ms with ten million events in the log, plus about 2 ms for the 10 000 events at most since the last save.
- **The snapshot** of the 128×128 canvas is 38.1 KiB of JSON, 11.2 KiB after gzip (Caddy compresses it), served in 3 to 11 ms when the server is idle.
- **MP-88:** 50 WebSockets got every event, delivery p95 105 ms (the 100 ms batch), about 126 ms on the VM through Cloudflare; with 2000 sockets p95 61 ms.
- **On the VM** the target holds end to end (`POST /api/pixels` p95 48 ms from the test machine, about 40 ms of it the network) and the spike takes 7.8 s, bound by the whole VM (Caddy's TLS and compression, then Node). **Cloudflare lets one client address hold only about 1300 to 1480 WebSockets** and answers the rest with `503` itself: a risk for many students behind one campus NAT (MP-163). From eduroam on 2026-12-15 it let all 2000 through, twice, and 600 users polling from one address (the load server refusing the sockets above 1400 itself) got every event without a failed poll ([the run on the VM](#the-run-on-the-vm)).

## Run it

[k6](https://grafana.com/docs/k6/latest/) runs the scenarios: `brew install k6` on macOS (other systems: the [k6 install page](https://grafana.com/docs/k6/latest/set-up/install-k6/)). Docker is needed only for `--docker`. From the repository root:

```bash
npm run load -- steady                 # the 2000 users for 3 minutes
npm run load -- steady --docker        # the same with the server in 1 CPU and 1 GB
```

`npm run load` builds the backend (`shared`, `db`, `backend`), seeds the database the first time, starts the server, runs k6, stops the server and prints the result as the tables below. Everything stays in `data/load/` (ignored by git): the seeded databases and `results/<date>-<scenario>/` with `result.md`, `result.json`, k6's summary `k6.json`, the server's samples `samples.json` and its log `server.log`. A run takes the duration of its scenario plus a few seconds; the first one also seeds (2 s for a million events).

| Scenario  | What happens                                                                                                                                                                                                                   | Pass criteria (k6 thresholds)                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `steady`  | Every active user loads the page once (`GET /api/auth/me`, then `/api/palette`, `/api/canvas/size`, `/api/canvas`, `/api/cooldown` together), then places a pixel every 61 s                                                   | `POST /api/pixels` p95 under 100 ms, no failed request                                                                                            |
| `spike`   | All users load the page at the same moment                                                                                                                                                                                     | none: the time until the last page is complete is the result                                                                                      |
| `live`    | Every user holds the WebSocket open (`/api/ws`), the active ones place pixels as in `steady`; with `--poll` a user whose socket is refused polls `GET /api/events` instead                                                     | as `steady`, plus every socket opens (with `--poll`: every user is served by socket or polls), no event is missed, delivery p95 under 5 s (NFR-1) |
| `stress`  | Pixels without a cooldown, in steps of a growing rate (`--steps`, `--step-s` seconds each); with `--ws` while every user holds the WebSocket open                                                                              | none: where latency grows or k6 cannot place the asked rate is the result                                                                         |
| `startup` | Only the start of the server and the size of the snapshot, no k6: the first start replays the whole seeded log, then the server stops (saving the canvas) and starts again on the same database from the saved canvas (MP-166) |                                                                                                                                                   |

| Option                | Default                       | Meaning                                                                                                                                                                          |
| --------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--users`             | 2000                          | Users in the database and in the scenario                                                                                                                                        |
| `--share`             | 1                             | Share of the users placing pixels in `steady` and `live` (1: everybody, all the time: 32.8 pixels a second)                                                                      |
| `--duration`          | `3m`                          | Length of `steady` and `live` (`90s`, `5m`)                                                                                                                                      |
| `--cold`              | off                           | `spike`: every user also opens its TCP connection in the spike (see below)                                                                                                       |
| `--steps`, `--step-s` | `50,100,200,400,800,1600`, 30 | `stress`: pixels a second of each step, seconds per step                                                                                                                         |
| `--ws`                | off                           | `stress`: every user holds the WebSocket open meanwhile                                                                                                                          |
| `--events`, `--size`  | 1000000, `128x128`            | Events in the seeded log, canvas size; another combination seeds another database                                                                                                |
| `--sockets`           | all users                     | `live`, `stress --ws`: only the first n users hold the WebSocket (the server takes 2000)                                                                                         |
| `--delivery-p95`      | 5000                          | `live`: the delivery threshold in ms (MP-88 asks 1000)                                                                                                                           |
| `--poll`              | off                           | `live`: a user whose socket is refused polls `GET /api/events` every 2 to 4 s, as the page does (MP-163)                                                                         |
| `--ws-limit`          | 2000                          | The local server's `WS_MAX_CONNECTIONS`: below the users it refuses sockets with `503` as Cloudflare does                                                                        |
| `--docker`            | off                           | The server in Docker with `--cpus` (1) and `--memory` (`1g`): the app's limits before MP-164                                                                                     |
| `--target`            | none                          | Run against a load server already running at this URL instead of starting one (see [On the VM](#on-the-vm))                                                                      |
| `--machine`           | none                          | With `--target`: the server's hardware, for the results                                                                                                                          |
| `--ip`                | either                        | `4` or `6`: k6 reaches the server only over IPv4 or only over IPv6 (k6's `--dns policy=onlyIPv…`)                                                                                |
| `--port`              | 3100                          | Port of the load server; with `--docker` also in the name of its image and container (`mifplace-load-<port>`), so that runs from two worktrees on different ports do not collide |

The pieces are in `tools/`: `load/mifplace.js` (the k6 scenarios), `src/load/run.ts` (the runner), `src/load/server.ts` (the load server), `src/load/accounts.ts` (its users), `src/load/seed.ts` (the database), `src/load/probe.ts` and `src/load/summary.ts` (the measurements), `load/Dockerfile`, `load/remote/` (the run on the VM), `load/eduroam.sh` (the campus networks, MP-163).

## What is measured, and how

- **The server is the production build** (`backend/dist`), started through the same `startServer()` (`backend/src/boot.ts`) as `npm start`, with the production defaults: cooldown 60 s, the rate limits of `rate-limits.ts`, `WS_BATCH_MS` 100, `WS_MAX_CONNECTIONS` 2000. `stress` alone turns the cooldown off.
- **k6 asks for compression** (`Accept-Encoding: gzip, deflate, br, zstd`) as a browser does. It matters only through Caddy: without it the first spike on the VM moved 96 MB and took 27 s instead of 7.8 s.
- **The users are not Clerk's.** Clerk cannot sign in 2000 people for a test, so the load server gets another account provider (`tools/src/load/accounts.ts`): `Authorization: Bearer load-17` is the Clerk user `load_17` with the verified address `load-17@vu.lt`. From there on it is the real code: the local user row is looked up for every request, the ban and the domain are checked, the cooldown and the limits are counted per user. The load server refuses to start without `MIFPLACE_LOAD_TEST=1`, which only the runner sets.
- **Every user had an address of its own** in the runs below: k6 sent it in `X-Forwarded-For` and the server trusted it (`TRUST_PROXY=loopback, uniquelocal`), as it trusts Caddy in production, so the limits per IP counted every user on their own. That hid the limits per IP from the test: in production a lecture hall behind one campus NAT shared them, and `GET /api/canvas` refused the 21st page load of the address in a minute. Since MP-167 the signed-in requests count per user, and k6 sends every user from one address (`10.0.0.1`), as a hall behind one NAT; see [Since MP-167](#since-mp-167-one-address-for-everyone).
- **The database** (`tools/src/load/seed.ts`) has the schema of the migrations, the 2000 users and a log of a million events: every cell painted once, then random cells, colors and users, one event every 150 ms up to ten minutes ago. That is about 42 hours of 400 pixels a minute (a fifth of the 2000 users active). Every run starts from a copy of it.
- **The pixels** of `steady` and `live`: each active user places one every 61 s, a second above the cooldown, so that k6's scheduling never brings one too early and turns it into a `429`. 2000 users make 32.8 pixels a second. Every pixel has its own `requestId`, as the page sends.
- **The server measures itself** once a second (`tools/src/load/probe.ts`): event loop delay (`monitorEventLoopDelay`, p50/p99/max of the second, the 10 ms sampling interval subtracted), CPU of the process in % of one core, RSS and V8 heap, the memory outside the heap (`external`) and in Buffers alone (`arrayBuffers`), the bytes queued for the WebSocket clients summed over them and the memory they take, a batch they share counted once (`buffered` and `bufferedMemory` of `GET /health` under `WS`), the size of the database with its WAL. The stress table shows the peaks of each step: RSS, Buffers, WS queued and WS memory. The start logs how it built the canvas in memory and how long it took (`Canvas loaded up to event … from the whole log, N events …` or `… from the canvas saved at event … and N events after it …`, also in the production log).
- **Unexpected answers** are counted by what they were (`unexpected_answers` in `mifplace.js`): by status (0 when there was no answer at all), by the app's error code from the JSON body (`cooldown`, `locked`, …; the body is kept only for `POST /api/pixels`, the requests that can be refused for a reason of the app), and how many were not the app's JSON at all, which is a page of Cloudflare or Caddy. The report's line `unexpected answers` sums them up, e.g. `150: 429 ×139, 503 ×9; the app's codes cooldown ×139; not from the app 9`. The runs before 2026-12-15 counted only that a request failed.
- **Delivery over WebSocket** is the time from the timestamp of an event in the log to the moment a k6 page receives it, measured on the last event of every message (earlier events of the same batch waited up to `WS_BATCH_MS` longer). Locally server and k6 share the clock; with `--target` the runner measures the server's clock against its own (the best of five round trips, so within half a round trip) and k6 corrects for it. A page also counts the events it missed (a hole between two messages).
- **The snapshot** is fetched once before the scenario: its size as JSON and after gzip and zstd, which Caddy applies in production (`encode zstd gzip` in `deploy/Caddyfile`).

### What is not in the path

- **Clerk's middleware.** In production every request carries a session token that `@clerk/express` verifies: a signature check with a cached key, no network call. It costs a fraction of a millisecond per request and is not measured here.
- **Cloudflare and Caddy.** TLS, compression and the proxy are not in front of the load server, except in the run on the VM. Compressing the 38 KiB snapshot is Caddy's CPU, not the backend's.
- **The browsers' TCP connections.** In production Caddy accepts them (listen backlog 4096 on Linux) and reaches the backend over its own connections. In `spike` the 2000 users therefore open their connections first, spread over 3 seconds, and all load the page at the same instant over them; `--cold` lets them connect in the spike too. On macOS the cold spike loses connections in the listen queue of the test machine (`kern.ipc.somaxconn` 128): k6 reports `dial: i/o timeout` while the server logs nothing, which says more about the laptop than about the backend.
- **The real VM.** The Docker runs limit the server to one CPU and 1 GB, but that CPU is a core of the machine below, which is faster than a typical shared vCPU of a VPS. Treat the Docker numbers as the VM's at its best; the headroom below is large enough for that not to matter. k6 runs on the same machine, on other cores.

## On the VM

The same scenarios can run against the production VM through the whole chain a browser uses: Cloudflare, Caddy with TLS, the VM's CPU. They do not touch the production app: a temporary load server runs next to it in a container of its own, with its own database, behind a temporary hostname `load.vu.place` that only the test machine may reach (the load server believes anyone who says `Bearer load-<n>`). Clerk is not involved and not changed. The scripts are in `tools/load/remote/`; `up.sh` and `down.sh` run on the server with sudo, the rest on the test machine.

What changes, and what undoes it:

| Where      | Change                                                                                                                                                                                                           | Undone by                                                                                       |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Cloudflare | DNS record `load.vu.place`, A, proxied, to the VM (159.195.39.88), comment "MP-66 load test, temporary"                                                                                                          | deleting that record                                                                            |
| VM, Docker | image `mifplace-load:remote`, container `mifplace-load` on `127.0.0.1:3100` (the app) and `:3101` (its measurements), memory 2 GiB as the app's (1 GiB before MP-164)                                            | `down.sh`                                                                                       |
| VM, Caddy  | a `load.vu.place` block at the end of `/etc/caddy/Caddyfile` between two marker lines, 403 for every address but the test machine's; a copy of the file before it in `/etc/caddy/Caddyfile.before-mifplace-load` | `down.sh` (puts the copy back if the file is unchanged since, otherwise removes only the block) |
| VM, files  | `~/mifplace-load/` of dk: the image as a tarball, `up.sh`, `down.sh`                                                                                                                                             | `cleanup.sh`                                                                                    |

Caddy also gets a certificate for `load.vu.place`, so the name appears in the public Certificate Transparency logs; the certificate stays in Caddy's storage, unused.

In the container of these runs the limits per IP were lifted (every virtual user arrives from the test machine's one address through Cloudflare), while the limits per user and the cooldown of 60 s stayed those of production. Since MP-167 `up.sh` lifts nothing: the signed-in requests count per user, and the limits are those of production. The load server keeps its database between runs, so a run that places pixels must start at least 61 s after the previous one that placed pixels ended, or its first pixels meet the cooldown of the users that run left (a rehearsal that skipped it lost 23 pixels of 3935 to `429`); `spike` and `startup` place none. `runs.sh` keeps those pauses.

Cloudflare sees all the virtual users come from one address. It passed the HTTP load and the spike, but it holds only about 1300 to 1480 WebSockets from one address and answers further upgrades with `503` itself ([Results on the VM](#results-on-the-vm)), so `live` on the VM with 2000 sockets cannot pass its threshold; `--sockets 1400` stays near the limit, and `live --poll` tests the fallback of the page ([Cloudflare's limit of WebSockets](#cloudflares-limit-of-websockets-mp-163)).

The whole sequence was rehearsed on the test machine first: the same container and environment as `up.sh`, behind a Caddy container with the same site block (`403` for any other address), driven by `runs.sh` with `--target`.

### Runbook

1. Test machine: `bash tools/load/remote/prepare.sh` builds the image for linux/amd64, copies it with `up.sh` and `down.sh` to `~/mifplace-load` on the server (ssh, no sudo) and prints the command of step 3 with the test machine's address as Cloudflare sees it.
2. Cloudflare: create the DNS record of the table above.
3. Owner, on the server: `sudo bash ~/mifplace-load/up.sh <address>`, or `up.sh --ws-limit 1400 <address>` for a load server that refuses sockets above 1400 itself (see [the run on the VM](#the-run-on-the-vm)). It loads the image, starts the container (it seeds 2000 users and a million events first), adds the Caddy block, validates the file and reloads Caddy; if the file does not validate it puts the copy back and stops.
4. Test machine: `curl https://load.vu.place/health` answers `200`, and from the VM itself (another address) `403`; `https://vu.place/health` is unchanged.
5. Test machine: `bash tools/load/remote/runs.sh "<the VM>"` runs `startup`, `live --users 50 --delivery-p95 1000` (MP-88), `spike`, `steady`, `steady --share 0.2` and `live` against `https://load.vu.place`, with the pauses above: about 17 minutes. Any single run is `npm run load -- <scenario> --target https://load.vu.place --machine "<the VM>"`. For MP-163 instead: `bash tools/load/remote/runs-poll.sh "<the VM>"` runs `live --poll` twice over IPv4 and, if the test machine has an IPv6 address of its own, once over IPv6: about 8 to 12 minutes ([the run on the VM](#the-run-on-the-vm)).
6. Owner, on the server: `sudo bash ~/mifplace-load/down.sh`.
7. Cloudflare: delete the record. Test machine: `bash tools/load/remote/cleanup.sh` deletes `~/mifplace-load` and checks that `load.vu.place` is gone from the Caddyfile, no copy is left and `vu.place` answers.

**Stop at any time** with Ctrl-C in k6, then steps 6 and 7. `down.sh` also cleans up after a failed or half-done `up.sh`, and does nothing where there is nothing to undo. If the server is not reachable over ssh for it, the Caddy part alone is `sudo cp /etc/caddy/Caddyfile.before-mifplace-load /etc/caddy/Caddyfile && sudo systemctl reload caddy`, the Docker part `sudo docker rm -f mifplace-load`.

**Watch** `https://vu.place/health` during the runs: the app shares the VM with the load server. A scenario with 2000 users keeps the load server on one of its four cores for minutes, the spike a second or two.

## Results

All on 2026-12-13, k6 v2.4.0 on the same machine as the server. The full output of every run is `result.md` in `data/load/results/`.

| Where        | Hardware                                                                       | Node                  |
| ------------ | ------------------------------------------------------------------------------ | --------------------- |
| Local        | Apple M5 Pro, 18 cores, 48 GiB, macOS (Darwin 25.6.0), the server as a process | v26.13.1 darwin-arm64 |
| Docker 1 CPU | the same machine, OrbStack, the container limited to `--cpus 1 --memory 1g`    | v24.24.0 linux-arm64  |

The database of every run: 2000 users, a million events, the canvas 128×128 (46.3 MiB).

### Steady load and live updates

2000 users, 3 minutes: everybody loads the page once, then the active ones place a pixel every 61 s. In `live` all 2000 also hold the WebSocket open.

| Run             | Where  | Pixels | `POST /api/pixels` p50 / p95 / p99 / max ms | `GET /api/canvas` p95 ms | Failed | CPU avg / max % | Loop lag p99 ms | RSS MiB |
| --------------- | ------ | -----: | ------------------------------------------- | -----------------------: | -----: | --------------- | --------------: | ------: |
| `steady`, 100 % | local  |   5902 | 1 / 1.8 / 4 / 22                            |                        2 |      0 | 6.2 / 16.5      |              31 |     167 |
| `steady`, 100 % | Docker |   5902 | 1.5 / 2.5 / 5.4 / 44.5                      |                      3.4 |      0 | 8.4 / 29.6      |               5 |     164 |
| `steady`, 20 %  | local  |   1181 | 1.4 / 1.8 / 2.2 / 19                        |                      2.5 |      0 | 2.2 / 10.2      |               3 |     162 |
| `steady`, 20 %  | Docker |   1181 | 2.8 / 3.9 / 5.5 / 40.4                      |                      4.7 |      0 | 3.3 / 9.7       |               5 |     160 |
| `live`, 100 %   | local  |   5902 | 0.9 / 13.5 / 21.3 / 36.9                    |                      1.9 |      0 | 17.9 / 46.3     |              28 |     212 |
| `live`, 100 %   | Docker |   5902 | 1.4 / 28.6 / 202 / 207                      |                      3.2 |      0 | 21.9 / 38.3     |              44 |     180 |

WebSockets in `live`: all 2000 opened, none closed early, 11 804 000 events received, none missed. Delivery p50 / p95 / p99 / max: 28 / 46 / 53 / 72 ms locally, 39 / 61 / 68 / 644 ms in Docker. Every 100 ms the server sends one message to 2000 sockets; that is what lifts the pixel p95 from 2.5 to 28.6 ms. The p99 of about 200 ms in Docker is the CPU quota of `--cpus 1` (the container is stopped until the next 100 ms period once it used its share), not the code: locally the same run has a p99 of 21 ms.

### The spike

2000 users load the page (`/api/auth/me`, then palette, size, canvas and cooldown together) at the same moment.

| Run                      | Where  | Page p50 / p95 / last ms | `GET /api/canvas` p95 ms | No answer | Loop blocked ms | CPU max % | RSS MiB |
| ------------------------ | ------ | ------------------------ | -----------------------: | --------: | --------------: | --------: | ------: |
| connections open before  | local  | 753 / 816 / 821          |                      405 |         0 |             777 |        84 |     229 |
| connections open before  | Docker | 1033 / 1248 / 1280       |                      552 |         0 |            1192 |        81 |     189 |
| connections opened in it | local  | 1189 / 8427 / 15 650     |                       47 |       684 |              38 |        53 |     307 |
| connections opened in it | Docker | 2224 / 3218 / 5078       |                     2548 |         0 |              46 |        53 |     279 |

The cold spike on macOS loses a third of the connections in the test machine's own listen queue (`kern.ipc.somaxconn` 128, see above): k6 gives up on them after its dial timeout while the server never sees them. In Docker (Linux, backlog 511) every connection arrives, some after a SYN retry of 1 or 3 s, which is where the 5 s of the last page come from. Behind Caddy in production the backend sees the warm case: Caddy holds the browsers' connections and reaches the backend over its own.

### After MP-165: the snapshot once per change

`GET /api/canvas` now sends bytes kept since the last event: the JSON and the same JSON gzipped (level 4, 11.4 KiB), built on the first request after a change, so the spike, which places no pixel, builds them once. A client that accepts gzip, k6 included, gets them with `Content-Encoding: gzip`, and Caddy passes them on instead of compressing them again (checked with Caddy 2.11.9).

The same spike in Docker (1 CPU, connections open before), twice with the change and twice with the code before it, one after the other on 2026-12-14 on the same machine:

| Code      | Page p50 / p95 / last ms | `GET /api/canvas` p95 ms | No answer | Loop blocked ms |
| --------- | ------------------------ | -----------------------: | --------: | --------------: |
| before, 1 | 1320 / 1452 / 1459       |                      570 |         0 |            1378 |
| before, 2 | 1399 / 1560 / 3862       |                      767 |         0 |            1548 |
| MP-165, 1 | 599 / 741 / 867          |                      158 |         0 |             679 |
| MP-165, 2 | 864 / 986 / 1354         |                      206 |         0 |             932 |

The page is complete about twice as fast, `GET /api/canvas` p95 is 3 to 4 times lower, and the loop is blocked about half as long. What still blocks it is the rest of the 10 000 requests: Express, the user looked up for every request, the limits. The runs vary more than those above: another load test ran in Docker on the same machine at the time. On the VM the change should matter more, since there Caddy compressed 2000 copies of the snapshot (up to 210 % CPU); that has not been measured yet.

### Without the cooldown

`stress --ws`: pixels as fast as asked, 30 s per step, while 2000 users hold the WebSocket open. The steps above 1600 ran with `--users 20000 --sockets 2000`: 2000 users cannot place more than 2000 pixels a second under the limit of 60 a minute per user.

| Asked px/s | Where  | Placed px/s | p50 / p95 / p99 ms | Failed | Dropped | CPU avg % | Loop lag p99 ms |
| ---------: | ------ | ----------: | ------------------ | -----: | ------: | --------: | --------------: |
|         50 | local  |          50 | 1.1 / 19 / 26.6    |      0 |       0 |        22 |              27 |
|        400 | local  |         400 | 0.3 / 13.3 / 21.7  |      0 |       0 |        24 |              26 |
|       1600 | local  |        1600 | 0.2 / 23.8 / 32.9  |      0 |       0 |        30 |              16 |
|       3200 | local  |        3200 | 1.1 / 30.1 / 55    |      0 |       0 |        48 |              23 |
|       6400 | local  |        4808 | 22.4 / 218 / 469   |      0 |  47 768 |        59 |              45 |
|         50 | Docker |          50 | 1.8 / 34.8 / 202   |      0 |       0 |        25 |              45 |
|        400 | Docker |         400 | 0.4 / 22.1 / 36    |      0 |       0 |        20 |              30 |
|       1600 | Docker |        1600 | 0.4 / 25.3 / 38.7  |      0 |       0 |        33 |              43 |
|       3200 | Docker |        3192 | 10.9 / 51.4 / 83.4 |      0 |     247 |        61 |              74 |
|       6400 | Docker |        4176 | 160 / 533 / 4557   |      0 |  66 740 |        65 |            2890 |

Up to 1600 pixels a second nothing failed and every event reached every socket (p95 37 ms locally, 47 ms in Docker). The CPU hardly depends on the rate there: the cost is in the one message every 100 ms to each of the 2000 sockets, which carries 5 or 160 events alike.

Without the WebSockets (`stress --users 20000`):

| Asked px/s | Where  | Placed px/s | p50 / p95 / p99 ms | Failed | CPU avg % | Loop lag p99 ms |
| ---------: | ------ | ----------: | ------------------ | -----: | --------: | --------------: |
|       6400 | local  |        6400 | 0.1 / 5 / 5.9      |      0 |        52 |               6 |
|      12800 | local  |      10 732 | 52.7 / 77.8 / 123  |  1.2 % |        81 |              76 |
|       6400 | Docker |        6363 | 6.7 / 40.8 / 110   |      0 |        65 |             108 |
|      12800 | Docker |        6301 | 67.8 / 109 / 8424  | 0.19 % |        70 |             144 |

The failures of the last steps are connections k6 could not open on the test machine (`network_errors`, status 0); the server refused no pixel. "Dropped" counts the pixels k6 could not even start because all its virtual users were waiting for answers: that is where the server stops keeping up. In one CPU that is about 6400 pixels a second alone and between 3200 and 6400 with 2000 sockets.

In the last step with sockets the server's memory reached 899 MiB of the container's 1 GiB: the sockets' outgoing queues filled up while k6, which parses every event of 2000 sockets on the same machine (538 million in that run), fell behind. Clients on a slow network fill them the same way. Why that cost so much memory, and the fix, are in [MP-164](#mp-164-memory-of-the-websocket-buffers).

### Start and snapshot

| Events in the log | Database | Restore, local | Restore, Docker |
| ----------------: | -------: | -------------: | --------------: |
|         1 000 000 | 46.3 MiB |         198 ms |          264 ms |
|        10 000 000 |  480 MiB |        2000 ms |         2432 ms |

These are starts that replay the whole log. Since MP-166 the server saves the canvas (`canvas_snapshot`, at start, at shutdown and every 10 000 events or 5 minutes) and the next start replays only the events after it. `startup` measures both, the second start on the same database (2026-12-14, ten million events):

| Start                                         |         Local | Docker 1 CPU |
| --------------------------------------------- | ------------: | -----------: |
| The whole log, no saved canvas                |       2003 ms |      2362 ms |
| From the saved canvas, 0 events after it      |        0.2 ms |       0.2 ms |
| From the saved canvas, 10 000 events after it | 1.9 to 3.8 ms | not measured |

The last row is the most a crash leaves to replay with the default settings (`CANVAS_SNAPSHOT_EVENTS` 10 000; at 32.8 pixels a second the 5 minutes of `CANVAS_SNAPSHOT_SECONDS` are 9840 events), measured locally with `restoreCanvas` on a copy of the database with 10 000 events appended; 0.24 µs an event in one CPU makes it about 2.4 ms there. The start no longer depends on the length of the log.

The snapshot (`GET /api/canvas`, 128×128) is 38.1 KiB of JSON, 11.2 KiB with gzip and 11.9 KiB with zstd, whatever the length of the log.

### MP-88: 50 WebSockets

`live --users 50 --delivery-p95 1000`, locally, 2 minutes: all 50 sockets opened, none closed early, 4950 events received, none missed; delivery p50 / p95 / max 102 / 105 / 109 ms, the 100 ms the server waits after the first event of a batch before it sends it. On the VM through Cloudflare and Caddy (2 minutes): the same 50 of 50 and 4950 events, none missed; delivery p50 / p95 / max about 122 / 126 / 368 ms (the VM's clock was 56 ms ahead; this run predates the correction in the runner, so the 66 / 70 / 312 ms it printed are corrected here by hand).

### MP-164: memory of the WebSocket buffers

2026-12-14. Every batch went to the 2000 sockets as the same JavaScript string. A socket that cannot write it at once keeps it queued, and Node copies the queued strings into a native buffer of that socket's own each time it writes them out, reserving three bytes per character for UTF-8. So 2000 clients that fall behind held 2000 copies of their queues, three times over in reserved memory: in a rerun of the last step a moment when k6 stopped reading showed 1364 MiB queued (`buffered`, summed over the sockets), 4098 MiB of Buffers reserved and 1010 MiB RSS, with the event loop stopped for 8 s. The step does not reproduce it every time: it depends on when k6 falls behind.

Since MP-164 the server turns a batch into bytes once and sends that one Buffer to every socket as a text frame (`registry.broadcast`): `ws` does not copy a Buffer and Node hands it to the socket by reference, so all the clients that have not sent it yet hold the same bytes. Their queues still count separately in `bufferedAmount`, and so in `WS_MAX_BUFFERED_BYTES` per socket, but cost memory once.

A test that reproduces it every time, `bash tools/load/ws-memory/run.sh`: the send loop before MP-164 and the server's `ConnectionRegistry` after it, in the load image with the VM's 1 CPU and 1 GB, 640 pixels a batch every 100 ms (12 KiB, 6400 pixels a second), to 2000 clients in a second container that read normally for 5 s, then only 5 ms every 3 s. Small TCP buffers on both sides make the queues reach Node within seconds instead of after the kernel's megabytes, and the second container makes TCP push back at all: a port published to macOS is drained by Docker's own proxy. Three runs each:

| Sent as                      | Queued, summed | Buffers MiB | RSS MiB | Dropped |
| ---------------------------- | -------------: | ----------: | ------: | ------: |
| a string per socket          |    245–262 MiB |     606–741 | 413–731 |       0 |
| one Buffer for all           |    240–269 MiB |         1–4 | 119–139 |       0 |
| one Buffer, budget of 64 MiB |        254 MiB |           1 |     142 |       0 |

**The budget for all the queues together.** The queues of 2000 clients behind on the same batches cost those batches once, but a client's own messages are its own: a catch-up after a reconnect (`live-server.ts`), up to `WS_MAX_BACKLOG` events, some 200 KB. `WS_MAX_BUFFERED_TOTAL` (64 MiB) bounds the memory of all the queues, counting what each holds of its own and every shared batch once: `registry.broadcast` follows each batch until the last socket has written it out (the callback of `ws.send`), and a socket's own bytes are its `bufferedAmount` without its batches. Above the budget the clients furthest behind are dropped until the rest fit; they reconnect and catch up like after any lost connection. It is checked after every batch, after every single message of 16 KiB or more (a catch-up) and every `WS_LIVENESS_CHECK_MS`. A first version that budgeted the plain sum of the queues dropped all 2000 clients of the run above while their queues took 3 MiB.

With `CATCHUP_BYTES=200000` every client of the test also gets a catch-up of 200 KB from 6 s in, 10 clients every 10 ms: 2000 reconnects in 2 s to clients that read little. Two runs each:

| A wave of catch-ups | In memory, counted | Buffers MiB | RSS MiB | Dropped slow / over budget |
| ------------------- | -----------------: | ----------: | ------: | -------------------------: |
| no budget           |          92–94 MiB |     172–206 | 315–337 |                   2000 / 0 |
| budget of 64 MiB    |             64 MiB |       60–89 | 270–278 |                 1194 / 806 |

Here `WS_MAX_BUFFERED_BYTES` does most of the work already: a catch-up and a few batches pass 256 KiB and the client is dropped. The budget takes off another 30 MiB of the queues and holds however many clients there are. Sent all in one go instead of over 2 s, the same catch-ups took 914 MiB of RSS without the budget and 517 MiB with it, most of it the 400 MB of strings themselves; the server sends a catch-up per connection, never in a loop like that.

The same `stress --ws` steps (1600, 3200, 6400 px/s, 1 CPU) before and after: CPU 37.8 / 36.6 % on average, delivery p99 210 / 152 ms, at 6400 asked 3295 / 3545 pixels placed a second, no event missed; neither run met a moment of stalled reading, RSS stayed at 187 / 189 MiB. Other load runs shared the machine meanwhile, so the differences are within the noise: the fix costs nothing measurable.

**The container's limit went from 1 to 2 GiB** (`mem_limit` in `deploy/compose.prod.yaml`). After the fix the worst run above peaks at 340 MiB, so 1 GiB would do for Node; the second GiB is for what no budget here counts, the kernel's TCP buffers of slow clients (up to megabytes a socket, charged to the container's cgroup). The production app used 55 MiB of it on 2026-12-14, and the VM (8 GB, the app and Caddy) had 6.7 GiB available. A limit of 4 GiB would harm no one, but it would only let a leak grow longer before the container is restarted.

### Results on the VM

2026-12-14, the production VM (kosmakov.dk: 4 vCPU AMD EPYC-Genoa under KVM, 8 GB) with the load server in a container limited to 1 GB like the app, reached from the test machine (the Apple M5 Pro above, one home connection of 340 Mbit/s) through Cloudflare (`load.vu.place`, proxied) and Caddy with TLS. The times are end to end: about 40 ms of each is the way to the VM and back. The database: 2000 users, a million events, seeded in the container (restored at start in 479 ms).

| Run                  | `POST /api/pixels` p50 / p95 / p99 / max ms | `GET /api/canvas` p95 ms | Failed     | CPU avg / max % | RSS MiB |
| -------------------- | ------------------------------------------- | -----------------------: | ---------- | --------------- | ------: |
| `steady`, 100 %      | 41.9 / 48.2 / 82.8 / 208                    |                       54 | 0          | 9.7 / 25.7      |     151 |
| `steady`, 20 %       | 42.5 / 48.9 / 82.2 / 193                    |                       81 | 0          | 2.8 / 5.3       |     153 |
| `live`, 2000 sockets | 47.3 / 96 / 275 / 794                       |                      113 | 16 of 5902 | 26.3 / 48       |     172 |
| `live`, 1400 sockets | 47.7 / 87.1 / 121 / 761                     |                      101 | 2 of 5902  | 23.7 / 41.1     |     188 |

**The WebSockets meet Cloudflare's limit.** In `live` only 1471 of 2000 sockets opened (1295 of 1400 in the second run); the others got `503` with `Server: cloudflare` and an empty body. None of them reached the VM: the server counted at most 1481 open sockets, below its own limit of 2000, and logged no rejection at all, and Caddy logged nothing. A separate check opening sockets alone found the same ceiling at 100 new sockets a second (1481) and at 25 a second (1462), so it is a limit of concurrent WebSockets from one client address, not of their rate. The 18 failed pixels did not reach the server either. The sockets that opened got every event: none missed, delivery p50 / p95 / p99 72 / 356 / 553 ms with 2000 and 66 / 288 / 475 ms with 1400 (a few seconds at the moments the sockets were still being opened).

**The spike** (all 2000 pages at once, connections to Cloudflare open before):

| Run                              | Page p50 / p95 / last ms | `GET /api/canvas` p95 ms | No answer | Node CPU max % | Loop lag max ms |
| -------------------------------- | ------------------------ | -----------------------: | --------: | -------------: | --------------: |
| without compression (k6 default) | 6425 / 9385 / 26 927     |                     7361 |         0 |            103 |              82 |
| compressed, as a browser         | 3285 / 4454 / 7843       |                     2353 |         0 |            104 |              49 |

Node was busy for about a second, as in Docker, but the rest of the time went before it: Caddy took up to 210 % CPU (TLS for the connections Cloudflare opens to the VM, and compressing 2000 snapshots), and for a second the VM's four vCPUs were 97 % busy. vu.place, checked every 15 s, answered within 2 s all through the runs.

### Since MP-167: one address for everyone

The runs above gave every user an address of their own, so they never met the limits per IP. In production a lecture hall behind one campus NAT shared them: with `RATE_LIMIT_CANVAS_PER_MINUTE` at 20 per IP, the 21st page load of the address in a minute got `429`. Since MP-167 a signed-in request counts for its user, and only the requests without a session, the page with its files and `GET /api/auth/config` count per IP (sized for a hall, [api.md](api.md)). k6 now sends all users from one address, and the same scenarios with the limits of production, nothing lifted, pass (local process, 2026-12-14):

| Run                              | Requests                                                 | Failed | `429` |
| -------------------------------- | -------------------------------------------------------- | -----: | ----: |
| `spike`, connections open before | 2000 pages (me, palette, size, canvas, cooldown) at once |    0 % |     0 |
| `steady`, 100 %, 3 min           | 2000 pages, then 5902 pixels                             |    0 % |     0 |

Latencies are those of the earlier runs (spike page p95 748 ms; steady `POST /api/pixels` p95 1.5 ms). The backend test `rate-limit.test.ts` holds the acceptance of MP-167 with the default limits: 1000 signed-in users behind one address open the page (the page and 17 files, `GET /api/auth/config`, `/me`, palette, size, canvas, cooldown) and place a pixel each without a `429`, while one user, or one script without a session, is still refused.

### Cloudflare's limit of WebSockets (MP-163)

**What it is.** Cloudflare does not document any limit of connections or WebSockets per client address (checked 2026-12-14: [WebSockets](https://developers.cloudflare.com/network/websockets/), [connection limits](https://developers.cloudflare.com/fundamentals/reference/connection-limits/), [error 503](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-503/)). The closest is a support article of 2019, since removed, that read a `503` "with cloudflare in it" as "a connection limit in a Cloudflare data center", and one of 2021–2023 that gave the connection volume by plan only (Free "Low", Pro "Medium", Business "High") and limits without notice only "if we suspect that abuse or an attack is involved". So the ceiling of about 1300 to 1480 is measured, not documented; that it counts per client address and data center is a guess only Cloudflare's support could confirm, and the Free plan has none. Measured: rate-independent (25 or 100 new sockets a second), lower with the users' HTTP connections open too, `503` with `Server: cloudflare` and an empty body, nothing at the VM.

**Who could meet it.** Only pages behind one public address: a lecture hall on one NAT address of eduroam or the faculty network. Not yet known: whether eduroam at VU gives IPv6 (then every device has an address of its own) and how many IPv4 addresses its NAT uses. Before MP-167 the limits per IP of the app would have refused such a hall long before it (`GET /api/canvas` 20 a minute per address); since then signed-in requests, `GET /api/events` too, count per user.

**The fallback.** A page whose socket is refused 3 times in a row polls `GET /api/events` from its checkpoint every 2 to 4 s and tries the socket again every 30 to 60 s ([docs/api.md](api.md#polling-instead-of-the-websocket-get-apievents)). The answer is the catch-up a reconnecting socket would get first, so polling misses nothing and a page goes back to live without reloading.

Locally, 2026-12-14, before MP-165 and MP-167 were merged, `live --users 2000 --duration 2m --events 100000 --poll --ws-limit 1400` (the server refuses sockets above 1400 with `503`, as Cloudflare does): all thresholds met.

| Sockets open | Not opened | Polling users | Served (socket or polls) | Polls failed | Missed | Socket delivery p95 ms | Newest polled event p50 / p95 / max ms | Oldest polled event p95 / max at most ms |
| ------------ | ---------- | ------------- | ------------------------ | ------------ | ------ | ---------------------- | -------------------------------------- | ---------------------------------------- |
| 1400         | 600        | 600           | 2000                     | 0            | 0      | 26                     | 72 / 129 / 4079                        | 3902 / 4016                              |

The 600 polling users asked about 200 times a second; the server stayed at 14 % of a core on average (31 % at most), `POST /api/pixels` p95 1.8 ms, event loop lag p99 25 ms. An event reaches a polling page within one poll interval: under 4 s, within the 5 s of NFR-1. Again after MP-165 and MP-167, with all 2000 users from one address and the limits of production (`--duration 1m`): the same 1400 and 600, every user served, no poll refused, nothing missed, the oldest polled event at most 4.0 s. Through Cloudflare on the VM from eduroam on 2026-12-15 ([below](#the-run-on-the-vm)) Cloudflare refused no socket at all; with the load server refusing the sockets above 1400 itself, the 600 polling users went through Cloudflare without a failed poll, the oldest polled event at most 4.1 to 4.2 s at p95.

#### Measuring the campus networks

eduroam at MIF was measured on 2026-12-15 (one laptop, the table below); other buildings, devices and a busy hour were not, and MP-163 is closed. What decides whether a lecture hall meets the limit is how many pages share one address Cloudflare sees. How to measure: eduroam in other buildings, and any other network students use in lectures (a faculty Wi-Fi, the computers of a lab), at a time with many people on it (a lecture break), from a laptop and from phones.

- **Laptop** (macOS or Linux, the repository checked out): `bash tools/load/eduroam.sh "<building, room>"`. It asks only `https://vu.place/cdn-cgi/trace` and `whois`, prints what it found and appends a line to `data/load/eduroam.csv` (ignored by git): the network and this machine's address on it (private or not), the address Cloudflare sees by default (as a browser picks it), over IPv4 and over IPv6 (with its /64), its data center, how many IPv4 addresses 20 new connections left from (`N=40` for more), and whose address it is and its block (whois).
- **Phones and other laptops**: open `https://vu.place/cdn-cgi/trace` in the browser, on the campus Wi-Fi with mobile data off, and note `ip=` (with colons: IPv6) and `colo=`. Several people in the same room: the same IPv4 address on all of them means one NAT address for them all.

How to read it:

- **IPv6 by default** on most devices: each device has an address of its own, and the limit measured per IPv4 address does not gather a hall onto one address. Two things are still open: whether Cloudflare counts one IPv6 address as it counts one IPv4 address (the run on the VM over IPv6 measures it, if it is made from such a network), and whether it counts the whole /64, which all devices of one Wi-Fi network share; that would take a hall to measure, and only Cloudflare's support could say.
- **IPv4 only, or devices that fall back to it**: the different public addresses seen across devices, rooms and buildings are the NAT's pool, the whois block its upper bound. One address for a building, or a few for the whole university, means a hall of more than about 1300 pages meets the limit, and the polling above serves the rest; many addresses, used in turn, spread a hall over them.

| Date       | Place | Network | Devices  | IPv6 by default        | Public IPv4 addresses seen                                             | whois block                                  | Data center |
| ---------- | ----- | ------- | -------- | ---------------------- | ---------------------------------------------------------------------- | -------------------------------------------- | ----------- |
| 2026-12-15 | MIF   | eduroam | 1 laptop | no IPv6 on the network | 193.219.42.44, the only one over 20 new connections (private 172.24.x) | UNI-VILNIUS, AS5479 (whois gives only 193/8) | WAW         |

#### The run on the VM

Done on 2026-12-15 from eduroam at MIF (no IPv6 there, so only the two runs over IPv4), with the load server built from `e5a814b` (v0.5.1). The load server on the VM as in [the runbook](#runbook) (steps 1 to 4, 6 and 7), and in step 5 `bash tools/load/remote/runs-poll.sh "<the VM>"`. All 2000 users try the WebSocket from the test machine's one address; those Cloudflare refuses poll `GET /api/events` (k6 starts polling at the first refusal, the page at the third). It runs `live --poll --ip 4` twice, with the 65 s pause between them: where the limit falls this time (1295 to 1481 so far) and whether Cloudflare lets the polling users through, about 200 requests a second from the same address besides the pixels. If the test machine has an IPv6 address of its own, a third run `live --poll --ip 6`: is the limit the same for one IPv6 address? At home there is no IPv6, so that run needs a network with it, such as eduroam if the measurements above find it there. Then `prepare.sh` must run on that network too, since it learns the addresses Caddy lets through (with the /64 for IPv6), and if the NAT changes the IPv4 address between connections, `up.sh` gets the whois block (as a CIDR, `<network>/<length>`) instead of the one address. `DURATION=1m` shortens the runs. Rehearsed on 2026-12-14 against a local load server refusing sockets above 1400 behind a proxy that routes `/__load/*` as Caddy does: both runs met their thresholds (1400 sockets, 600 polling, 2000 served, nothing missed).

| Run                                    | Sockets open | Polling users | Served | Polls failed | Missed | Newest polled event p95 ms | Oldest at most max ms | Failed requests             |
| -------------------------------------- | ------------ | ------------- | ------ | ------------ | ------ | -------------------------- | --------------------- | --------------------------- |
| `live --poll --ip 4`, eduroam, 1st run | 2000         | 0             | 2000   | 0            | 0      | none polled                | none polled           | 9 of 5902 pixels (0.15 %)   |
| `live --poll --ip 4`, eduroam, 2nd run | 2000         | 0             | 2000   | 0            | 0      | none polled                | none polled           | 139 of 5900 pixels (2.36 %) |

**From eduroam Cloudflare let all 2000 WebSockets through, twice.** Not one upgrade was refused, so no user polled; the server counted 2000 open sockets. From home on 2026-12-14 the same test met the ceiling at 1295 to 1481. The two differ in the network (VU's NAT `193.219.42.44`, AS5479, against a home ISP) and in Cloudflare's data center (WAW against VNO), and these runs cannot tell which of the two matters. Either way the ceiling is not one fixed number per client address; the polling stays the fallback for where it does apply.

The sockets got every event (11.8 and 11.3 million, none missed), with delivery p50 / p95 / p99 of 122 / 597 / 1589 ms and 276 / 2050 / 6185 ms, and 9 and 69 sockets closed early. The pixel threshold was crossed in both (k6 exit 99): `POST /api/pixels` p95 291 and 963 ms, against 48 ms from home, and the failed pixels above. The server was not the cause: 18 % of a core on average (59 % at most), event loop lag p99 under 72 ms, RSS at most 211 MiB. Every GET was also slow (p95 205 to 771 ms) while none failed, which points at the way there: one laptop on a shared Wi-Fi, taking 1.3 to 1.4 MB/s of events for 2000 sockets, and the slower second run had the busier network. The status of the failed pixels was not recorded (the remote run keeps no server log), and the container's log had no refused request: no rate limit and no body limit refused one. That leaves the cooldown, whose `429` is not logged, or an answer of Cloudflare's; the cooldown is the likely one: k6 places a pixel every 61 s, so a pixel delayed by more than a second followed by a fast one lands within the 60 s and gets `429`. Since then k6 counts the unexpected answers by status and by the app's code ([What is measured](#what-is-measured-and-how)), and the runs below confirm it: all 106 failed pixels of the second were `429` with the code `cooldown`, none came from Cloudflare. That is the test's own pacing, a pixel every 61 s against the cooldown of 60 s on a network that delays some requests by a second or more; the page waits for the `nextPlacementAt` the server gives it instead.

**The polling through Cloudflare.** Since Cloudflare refused nothing from eduroam, no user polled in the runs above. Two more runs the same day, from the same place, with `up.sh --ws-limit 1400`: the load server refuses the sockets above 1400 itself, as Cloudflare did from home, and the other 600 users poll `GET /api/events` from the one address of the test machine, about 200 requests a second through Cloudflare. eduroam suits this: Cloudflare refuses nothing there, so the 1400 is the server's alone.

| Run                                 | Sockets open | Polling users | Served | Polls failed | Missed | Newest polled event p50 / p95 ms | Oldest at most p95 / max ms | Failed requests                        |
| ----------------------------------- | ------------ | ------------- | ------ | ------------ | ------ | -------------------------------- | --------------------------- | -------------------------------------- |
| `--ws-limit 1400`, eduroam, 1st run | 1400         | 600           | 2000   | 0            | 0      | 131 / 289                        | 4100 / 8740                 | none                                   |
| `--ws-limit 1400`, eduroam, 2nd run | 1400         | 600           | 2000   | 0            | 0      | 163 / 733                        | 4228 / 13 478               | 106 of 5883 pixels, all `429 cooldown` |

**Cloudflare lets the polling through.** Not one of the 3.5 million polled events was refused or missed in either run, and every user was served. The oldest event of a poll waited at most 4.1 and 4.2 s at p95, within the 5 s of NFR-1; the maxima of 8.7 and 13.5 s fall at the moments the whole network stalled (every GET of the second run has a max of 11 s at the same moment). The sockets got every event too (8.3 and 8.1 million, delivery p95 268 and 357 ms). Polling costs the server about 13 % of a core: 31 and 30 % on average against 18 % with all 2000 on sockets, RSS at most 206 MiB. The threshold k6 marks crossed is again the pixel p95 of 100 ms (222 and 256 ms), the network's, and in the second run the `429`s above.

### Conclusions

- **33 pixels a second need a few per cent of one core.** At 2000 users placing a pixel a minute the server stays under a tenth of its CPU without WebSockets and under a quarter with all 2000 open; `POST /api/pixels` p95 is 2.5 ms (28.6 ms with the sockets), a fortieth or less of the 100 ms allowed. The VM's vCPU is likely slower than a core of the M5 Pro, by a factor of two or three; that still leaves a wide margin. On the VM the server needed 10 % of a core for it, the same as in Docker.
- **The pixel path tops out at about 100 times the target.** In one CPU, 3200 pixels a second with 2000 sockets open stay under 100 ms p95. The risk above that is memory, not latency.
- **The first limit is the spike.** All 2000 pages at once block the event loop for about a second in one CPU, and during it nobody's pixel or batch moves; the pages are complete after 1.3 s. That is acceptable after a deploy, but it is the part that grows with users: the 16 384 cells copied and turned into 38 KiB of JSON for every one of the 2000 canvas requests. Serializing the snapshot once per change instead of per request is the cheap fix (follow-up below).
- **Memory is not a concern:** at most 307 MiB RSS (cold spike), 180 MiB with 2000 sockets, in a 1 GiB container.
- **The log, not the snapshot, is what grows:** 137 MiB and 0.7 s of start a day at the very most, 27 MiB and 0.14 s at a fifth of the users. A month of a fifth: 0.8 GiB, and about 4 s to start if the start replayed the whole log; since MP-166 it starts from the saved canvas instead, in milliseconds.

### Follow-ups

No target of MP-66 was missed. In Jira:

- **MP-163** (High, closed on 2026-12-16): **Cloudflare's limit of WebSockets per client address.** Find out the limit and how many addresses the campus networks use; if a lecture hall can pass it, a hostname for WebSockets that is not proxied, or polling when the upgrade is refused. Polling is in place ([above](#cloudflares-limit-of-websockets-mp-163)). The run on the VM from eduroam (2026-12-15) opened all 2000 sockets through Cloudflare with no refusal ([the run on the VM](#the-run-on-the-vm)); eduroam at MIF goes out through one IPv4 address and has no IPv6. With the load server refusing the sockets above 1400 itself, 600 users polled through Cloudflare from one address without a single failed poll ([the run on the VM](#the-run-on-the-vm)). Not done and no longer planned, since the project is closing: the campus networks in other buildings and on phones, at a busy hour (`tools/load/eduroam.sh`).
- **MP-167** (High, done, see [since MP-167](#since-mp-167-one-address-for-everyone)): **The per-IP limits of the app held a lecture hall behind one address** far below Cloudflare's limit (`GET /api/canvas` 20 a minute per address). Signed-in requests now count per user.

- **MP-165** (Medium, done, see [after MP-165](#after-mp-165-the-snapshot-once-per-change)): **Serialize the snapshot once per change, not per request.** `GET /api/canvas` copies the 16 384 cells and runs `JSON.stringify` for every request; the result could be kept until the next pixel, or until the next WebSocket batch. It would shorten the spike, the one place where the event loop stops for a second. It belongs with MP-63 (the payload of large canvases), where a 2000×2000 canvas would make the same cost 244 times larger.
- **MP-164** (High, done): **Bound the memory of the WebSocket buffers.** `WS_MAX_BUFFERED_BYTES` (256 KiB) times `WS_MAX_CONNECTIONS` (2000) is 512 MiB, half of the VM. The memory turned out to be per-socket copies of the batches rather than the queues themselves; one Buffer for all the sockets removed them, and `WS_MAX_BUFFERED_TOTAL` (64 MiB) bounds the memory of all the queues together, a shared batch counted once ([MP-164](#mp-164-memory-of-the-websocket-buffers)).
- **MP-166** (Low, done): **Start from a saved canvas.** The start replays the whole log, 0.24 µs an event. Saving the canvas with the id of its last event every so often and replaying only what came after keeps the start under a second however long the log is. Only needed after weeks of heavy use.
