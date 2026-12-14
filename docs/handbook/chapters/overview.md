# Overview

VU/place is a shared pixel canvas for the Vilnius University community: every signed-in member places one pixel, waits a minute, and places the next. Together they paint one picture that everyone sees change live.

It is for students and staff of the university with a `vu.lt` e-mail address. Nobody can paint much alone at one pixel a minute, so a picture needs people who agree on it and keep it. The idea comes from Reddit's r/place; VU/place keeps it inside the university.

> [!TODO]
> The hero screenshot of the canvas on https://vu.place: `![The canvas on vu.place](../assets/guides/<file>.png)`, from the screenshots of the user guide.

## How it works

- **Sign in with a VU e-mail address.** Any verified address in `vu.lt` or one of its subdomains, such as `vardas.pavarde@mif.stud.vu.lt`. Accounts are handled by Clerk; while vu.place is in waitlist mode, a new account is approved by an administrator first.
- **One canvas for everyone.** 128 × 128 cells, 16 384 in all. Zoom and pan it with the mouse or with two fingers on a phone.
- **A fixed palette.** 16 colours, the same for everybody.
- **One pixel per cooldown.** Pick a cell, pick a colour, press the button. Then the button counts down to the next pixel: 60 seconds by default. The server enforces the wait, so a second tab or a script does not help.
- **Live for everyone.** A placed pixel appears on every open page without reloading, usually within a fraction of a second. The top bar shows how many pages are open.

## Key facts

| What            | Value                                                                                    |
| --------------- | ---------------------------------------------------------------------------------------- |
| Address         | https://vu.place                                                                         |
| Who can join    | People with a verified `vu.lt` address (subdomains too), approved from the waitlist      |
| Canvas          | 128 × 128 cells (16 384)                                                                 |
| Colours         | 16, fixed                                                                                |
| Cooldown        | 60 s by default; administrators can change it while the site runs (0 s to 24 h)          |
| Live updates    | WebSocket, new pixels sent in batches every 100 ms; polling every 2 to 4 s as a fallback |
| Tested capacity | 2000 users placing a pixel a minute, measured on the production server (MP-66)           |
| Devices         | A web browser on a computer or a phone; nothing to install                               |
| Browsers        | Current Chrome, Firefox and Safari, desktop and mobile (target of NFR-13)                |
| Language        | Lithuanian; English is planned (NFR-14)                                                  |
| Launched        | 2026-12-12                                                                               |

> [!TODO]
> Confirm the cooldown set on vu.place on the day of the hand-in. 60 s is the default of the code; administrators can change it, and the starting value is still an open question in Jira (MP-154).

To open the canvas on a phone, scan the code.

<!-- The QR code as a figure 45 mm wide; a Markdown image would be drawn 120 mm high. The path is right both on GitHub and in the book (dist/ is two levels below docs/ too). -->
<figure><img src="../../assets/qr-vu-place.svg" alt="Scan to open vu.place" width="170"><figcaption>Scan to open vu.place</figcaption></figure>

## How this book is organised

The book has four parts. **The product** describes VU/place from the outside: this overview, the [User guide](user-guide.md) for people who paint, and the [Administrator guide](admin-guide.md) for those who look after the canvas. **Engineering** is for the people who build and run it: [Requirements and traceability](requirements.md), [Architecture](architecture.md), [Quality](quality.md), [Operations and security](operations.md) and [Development](../../development.md). **The project** tells how the team of six built it in 76 days: roles, timeline, way of working, numbers and lessons ([The project](project.md)). The **Appendices** hold the reference material: the [API reference](../../api.md), the [Load test report](../../load-test.md), the [Deployment runbook](../../../deploy/README.md) and the [Glossary](glossary.md).
