# Terminų žodynas

## Produktas

| Term          | Meaning                                                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Admin log     | The table `admin_log`: which administrator did what, to whom and when                                                         |
| Administrator | A user named in the server's `ADMIN_EMAILS`; can block users, lock and restore areas and change the cooldown                  |
| Area lock     | A rectangle of the canvas where nobody but an administrator can place pixels                                                  |
| Block         | An administrator's ban of one account; the server refuses all its requests and closes its live connections                    |
| Canvas        | The shared picture: a grid of 128 × 128 cells, each one colour of the palette                                                 |
| Cell          | One square of the canvas, addressed by its column and row (x, y)                                                              |
| Cooldown      | The wait between two pixels of one user; 60 s by default                                                                      |
| Dry run       | A restore that only shows what it would change, and which accounts changed the area since then                                |
| Invitation    | The email Clerk sends when an administrator approves a person on the waitlist; it opens the sign-up                           |
| Loupe         | The magnifying glass that shows the cells under the finger or the pointer, so the right one can be picked                     |
| Online count  | The number in the top bar: how many pages have the canvas open right now                                                      |
| Palette       | The 16 colours a pixel can have                                                                                               |
| Pixel         | One placement: a user gives one cell one colour                                                                               |
| Restore       | An administrator's action that returns an area to how it looked at an earlier moment, by adding new events                    |
| Selected cell | The cell a pixel will go to, shown with its coordinates until the button is pressed                                           |
| Ticker        | The line at the top of the page that counts new pixels by colour, without naming anyone                                       |
| History mode  | The mode of the canvas page that plays the canvas back from the event log for a chosen period; the timelapse of FR-20         |
| Timelapse     | The canvas growing, played back fast from the event log; in VU/place, the History mode (FR-20)                                |
| Waitlist      | The list of people who asked to join; an administrator approves them in Clerk, so the launch can let people in group by group |

## Kaip tai veikia

| Term                  | Meaning                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Batch                 | The new pixels of 100 ms, sent to every page as one WebSocket message                                                        |
| Catch-up              | After a reconnect, the server sends a page every event it missed since its checkpoint                                        |
| Checkpoint            | The id and the time of the last event a page has seen (`<id>:<ts>`); it tells the server where to continue                   |
| Event                 | One row of the event log: who placed which colour in which cell, and when                                                    |
| Event log             | Every placed pixel in order; the canvas is rebuilt from it, rows are never changed                                           |
| Migration             | A numbered SQL file that changes the database schema; the server applies new ones at start, and they only go forward         |
| Polling fallback      | When a WebSocket cannot be opened, the page asks `GET /api/events` every few seconds instead                                 |
| Rate limit            | The most requests a user (or, without a session, an IP address) may send in a minute; more get `429`                         |
| Reset                 | A message that tells a page its picture is no longer valid, for example after a restore of the database; the page reloads it |
| Session               | Proof that a person has signed in; Clerk issues it and the server checks it on every request                                 |
| Snapshot              | The whole canvas in one answer (`GET /api/canvas`), sent when a page opens                                                   |
| WAL (write-ahead log) | SQLite's mode in which readers do not wait for the writer                                                                    |
| Webhook               | A request that Clerk sends to the server when something happens, here when a person deletes their account (`user.deleted`)   |
| WebSocket             | A connection that stays open, so the server can push new pixels to the page as they happen                                   |

## Įrankiai ir paslaugos

| Term                | Meaning                                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------- |
| Caddy               | The web server on the VM: it holds the TLS certificate and passes requests to the app                       |
| Clerk               | The outside service that keeps the accounts, the sessions and the waitlist and sends the sign-in emails     |
| Cloudflare          | The network in front of vu.place: it answers visitors first, hides the server's address and filters attacks |
| Codecov             | The service that shows which lines the tests cover, for every pull request                                  |
| CodeQL              | GitHub's scanner that looks for security bugs in the code                                                   |
| Docker              | Runs the app in a container: the same image on every machine                                                |
| Entra ID            | Microsoft's sign-in service that VU uses; not available to student projects                                 |
| GHCR                | GitHub Container Registry, where every merge to `main` publishes the Docker image                           |
| GitHub Actions (CI) | Runs the checks (types, lint, format, build, tests) on every pull request                                   |
| k6                  | The load-testing tool used for the load test                                                                |
| MCP server          | A small program that lets an AI assistant read the canvas database of a developer's checkout, read-only     |
| SQLite              | The database: one file on the server, no separate database server                                           |

## Procesas ir matai

| Term               | Meaning                                                                                                   |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| ADR                | Architecture decision record: a page that states one decision, the options weighed and the consequences   |
| Definition of Done | When a task counts as done: merged into `main`, the checks green, its acceptance criteria met             |
| Epic               | A large piece of work in Jira that groups several tasks                                                   |
| FR, NFR            | Functional requirement (what the product does), non-functional requirement (how well: speed, security, …) |
| HSTS               | A header that tells browsers to use only HTTPS for the site                                               |
| Jira key           | The id of a Jira task, such as MP-66                                                                      |
| MoSCoW             | Priorities: Must, Should, Could, Won't have this time                                                     |
| NAT                | Many devices behind one public IP address, as in a lecture hall on the university Wi-Fi                   |
| p95                | The value that 95 % of the measured cases stay under                                                      |
| Pull request       | A proposed change on GitHub, reviewed and checked before it is merged into `main`                         |
| Sprint             | A time box of one week with a goal, planned in Jira                                                       |
