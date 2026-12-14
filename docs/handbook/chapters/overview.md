# Apžvalga

VU/place is a shared pixel canvas for the Vilnius University community: every signed-in member places one pixel, waits a minute, and places the next. Together they paint one picture that everyone sees change live.

It is for students and staff of the university with a `vu.lt` e-mail address. Nobody can paint much alone at one pixel a minute, so a picture needs people who agree on it and keep it. The idea comes from Reddit's r/place; VU/place keeps it inside the university.

![VU/place with a test picture: the canvas, the palette and the place button](../assets/guides/phone-landscape.png)

## Kaip tai veikia

- **Sign in with a VU e-mail address.** Any verified address in `vu.lt` or one of its subdomains, such as `vardas.pavarde@mif.stud.vu.lt`. Accounts are handled by Clerk; while vu.place is in waitlist mode, a new account is approved by an administrator first.
- **One canvas for everyone.** 128 × 128 cells, 16 384 in all. Zoom and pan it with the mouse or with two fingers on a phone.
- **A fixed palette.** 16 colours, the same for everybody.
- **One pixel per cooldown.** Pick a cell, pick a colour, press the button. Then the button counts down to the next pixel: 60 seconds by default. The server enforces the wait, so a second tab or a script does not help.
- **Live for everyone.** A placed pixel appears on every open page without reloading, usually within a fraction of a second. The top bar shows how many pages are open.

## Pagrindiniai faktai

| What            | Value                                                                                    |
| --------------- | ---------------------------------------------------------------------------------------- |
| Address         | https://vu.place                                                                         |
| Who can join    | People with a verified `vu.lt` address (subdomains too), approved from the waitlist      |
| Canvas          | 128 × 128 cells (16 384)                                                                 |
| Colours         | 16, fixed                                                                                |
| Cooldown        | 60 s by default; administrators can change it while the site runs (0 s to 24 h)          |
| Live updates    | WebSocket, new pixels sent in batches every 100 ms; polling every 2 to 4 s as a fallback |
| History         | The History mode plays the whole canvas back from its log, any period, in the browser    |
| Tested capacity | 2000 users placing a pixel a minute, measured on the production server (MP-66)           |
| Devices         | A web browser on a computer or a phone; nothing to install                               |
| Browsers        | Chrome and Safari on a computer and a phone, Firefox on a computer (checked by hand)     |
| Language        | Lithuanian; English is planned (NFR-14)                                                  |
| Launched        | 2026-12-12                                                                               |

To open the canvas on a phone, scan the code.

<!-- The QR code as a figure 45 mm wide; a Markdown image would be drawn 120 mm high. The path is right both on GitHub and in the book (dist/ is two levels below docs/ too). -->
<figure><img src="../../assets/qr-vu-place.svg" alt="Scan to open vu.place" width="170"><figcaption>Scan to open vu.place</figcaption></figure>

## Kaip sudaryta ši knyga

The book has four parts. **The product** describes VU/place from the outside: this overview, the [User guide](user-guide.md) for people who paint, and the [Administrator guide](admin-guide.md) for those who look after the canvas. **Engineering** is for the people who build and run it: [Requirements and traceability](requirements.md), [Architecture](architecture.md), [Quality](quality.md), [Operations and security](operations.md) and [Development](../../development.md). **The project** tells how the team of six built it in 76 days: roles, timeline, way of working, numbers and lessons ([The project](project.md)). The **Appendices** hold the reference material: the [API reference](../../api.md), the [Load test report](../../load-test.md), the [Deployment runbook](../../../deploy/README.md) and the [Glossary](glossary.md).
