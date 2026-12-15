# Clerk email templates

Clerk sends every email of vu.place (the app sends none). The texts are Clerk's templates, edited
in the Clerk Dashboard; this directory keeps our Lithuanian versions so they can be reviewed and
put back if a template is reset or broken. The Dashboard is the live copy: change a template here
and there together.

## Putting a template in

Clerk Dashboard → the production instance → Email → **Templates** → the tab (Authentication,
Security, Passkeys, Waitlist) → the template:

1. **Subject**: the subject from the table below.
2. **Body**: the code view (`<>`), replace everything with the file's contents.
3. Check the preview on both the desktop and the mobile view, then Apply changes.

Keep every `{{…}}` as it is: Clerk fills them in (`{{> app_logo}}` is the logo, `{{action_url}}`
the link of the button). Leave "Delivered by Clerk" on.

## The logo

`{{> app_logo}}` is the application's logo: Clerk Dashboard → Settings → Branding → Logo (PNG,
JPEG, GIF or WebP, no SVG). It is [`frontend/public/logo.png`](../../frontend/public/logo.png),
the nine pixels of the site on a transparent ground, the white one with a graphite edge so it
shows on the light page of the emails (see `tools/src/app-icon.ts`). Favicon there is
[`icon-192.png`](../../frontend/public/icon-192.png). The same logo shows on the Account Portal
and, as `logo.svg`, in Clerk's windows on the site (`frontend/src/clerkAppearance.ts`).

## Templates

| Tab            | Template                                | File                                                                           | Subject                                                        |
| -------------- | --------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Authentication | Invitation                              | [`invitation.html`](invitation.html)                                           | `Tavo vieta {{app.name}} drobėje jau laukia`                   |
| Authentication | Verification code                       | [`verification-code.html`](verification-code.html)                             | `{{otp_code}} – tavo patvirtinimo kodas`                       |
| Security       | Account Locked                          | [`account-locked.html`](account-locked.html)                                   | `Tavo {{app.name}} paskyra laikinai užrakinta`                 |
| Security       | Password changed                        | [`password-changed.html`](password-changed.html)                               | `Tavo {{app.name}} slaptažodis pakeistas`                      |
| Security       | Password removed                        | [`password-removed.html`](password-removed.html)                               | `Tavo {{app.name}} slaptažodis pašalintas`                     |
| Security       | Primary email address changed           | [`primary-email-address-changed.html`](primary-email-address-changed.html)     | `Tavo {{app.name}} el. pašto adresas pakeistas`                |
| Security       | Reset password code                     | [`reset-password-code.html`](reset-password-code.html)                         | `{{otp_code}} – slaptažodžio atkūrimo kodas`                   |
| Security       | Sign in attempt with non-existent email | [`sign-in-attempt-email-not-found.html`](sign-in-attempt-email-not-found.html) | `{{app.name}}: bandymas prisijungti, paskyra nerasta`          |
| Security       | Sign in from new device                 | [`new-device-sign-in.html`](new-device-sign-in.html)                           | `Naujas prisijungimas prie tavo {{app.name}} paskyros`         |
| Security       | Sign up attempt with existing email     | [`sign-up-attempt-email-claimed.html`](sign-up-attempt-email-claimed.html)     | `{{app.name}}: bandymas registruotis su tavo el. pašto adresu` |
| Passkeys       | Passkey added                           | [`passkey-added.html`](passkey-added.html)                                     | `Prie tavo {{app.name}} paskyros pridėtas prieigos raktas`     |
| Passkeys       | Passkey removed                         | [`passkey-removed.html`](passkey-removed.html)                                 | `Iš tavo {{app.name}} paskyros pašalintas prieigos raktas`     |
| Waitlist       | Waitlist confirmation                   | [`waitlist-confirmation.html`](waitlist-confirmation.html)                     | `Tu jau {{app.name}} laukimo sąraše`                           |
| Waitlist       | Waitlist invitation                     | [`waitlist-invitation.html`](waitlist-invitation.html)                         | `Tavo vieta {{app.name}} drobėje jau laukia`                   |

A person approved from the waitlist gets **Waitlist invitation**; **Invitation** is for an
invitation sent by hand (Users → Invite). The link of both (`{{action_url}}`) leads to
`https://vu.place/sign-up` with the ticket of the invitation (Paths → Sign-up,
[deploy/README.md](../README.md)). The file names follow Clerk's template slugs (the
address of the template in the Dashboard ends in `/email/<slug>/edit`, with `_` for `-`).

Templates of features that are off (magic links, organizations, billing, SMS) are not here.

## The common style

The same frame in every template, so the emails look like the site:

- page `#f7eff3` (a light VU bordo), a white card with corners of 12px; the logo above it;
- a row of `■` in the canvas colours above the heading (characters, not images or blocks, so
  every mail client shows them);
- heading `#2b0016` (the site's `--ink`), 24px; text `#4a3a42`, 15px; small print `#8a7a82`, 13px;
- the button in VU bordo `#7a003f` (the site's `--stage`); links in the text the same colour;
- footer: a `#e5d3dc` line, `© {{current_year}} {{app.name}} · vu.place`.

Only the heading, the text and the button change from one template to the next. The security
notices show their details (device, place, time) as rows of label and value on `#faf4f7`, and end
with what to do if it was not the person, in the words of the sign-in windows:
`Prisijungti`, `Pamiršai slaptažodį?`, `Tvarkyti paskyrą → Saugumas`.

## Writing the texts

- The informal "tu", like the rest of the site.
- Lithuanian plurals depend on the number (1 diena, 3 dienos, 10 dienų) and a template cannot
  choose: write `d.` after a number of days (`galioja {{invitation.expires_in_days}} d.`).
- `{{app.name}}` ("VU/place") does not decline: put it where its case does not show, not where
  the name itself would need an ending. Good: `prie {{app.name}}`, `į {{app.name}}`,
  `{{app.name}} drobėje`.
- Clerk fills some values in English (`{{requested_at}}`, `{{session_created_at}}`,
  `{{locked_date}}`, `{{lockout_duration}}`, `{{sign_in_method}}`): put them in a row or after a
  comma, where any format fits.
- No "contact an administrator": there is no support address. With a support email set in Clerk,
  the templates that have `{{#if support_email}}` show it.
