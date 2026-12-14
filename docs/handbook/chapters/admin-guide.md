# Administratoriaus vadovas

This chapter is for the people who look after the canvas: they let new people in, stop vandals, repair the picture and set the pace of the game. VU/place has no administration screens. Administrators work in two places:

- **The Clerk Dashboard**, for the accounts: approving people from the waitlist, and deleting accounts.
- **The administration API** of VU/place, `https://vu.place/api/admin/…`, for everything else: blocking users, locking and restoring areas, the cooldown. It is called with `curl` or from the browser console.

Every request and answer is described in the [API reference](../../api.md#administrators-apiadmin). This chapter gives the recipes.

## Kas yra administratorius

An administrator is a VU/place account whose verified e-mail address is in the setting `ADMIN_EMAILS`, a comma-separated list. On https://vu.place the list is in `app.env` on the server.

- The server applies the list at every start, and when a listed address signs in for the first time. An address taken out of the list loses the role at the next start.
- The server reads the role from its database on every request, so a role taken away stops working at once.
- An administrator has no cooldown and can place pixels in locked areas.
- An administrator cannot be blocked. Take the address out of `ADMIN_EMAILS` first.

The list is comma-separated, for example `ADMIN_EMAILS=vardas.pavarde@mif.vu.lt,kitas.vardas@vu.lt`. To change it on the production server, the owner of the server runs:

```sh
cd /srv/mifplace-prod
sudo nano app.env                            # the line ADMIN_EMAILS=…
sudo docker compose up -d --force-recreate   # starts the app with the new list
sudo docker compose logs app | grep Administrators
```

The last command shows a line such as `Administrators: 2 in ADMIN_EMAILS, 1 given the role, 0 lost it`. The site is down for a few seconds while the app starts again; open pages reconnect by themselves.

A Clerk Dashboard account is separate from this role. To approve sign-ups, a person needs access to the application "VU Place" in the Clerk Dashboard, given by its owner.

## Laukiančiųjų patvirtinimas

Production is in Clerk's waitlist mode: nobody can sign up without an invitation. A person who presses **Užsirašyti į laukimo sąrašą** on the site lands on the waitlist (see the [User guide](user-guide.md#įsirašymas-į-laukiančiųjų-sąrašą)).

1. Open the [Clerk Dashboard](https://dashboard.clerk.com), the application **VU Place**, the **Production** instance.
2. Open the **Waitlist** page. It lists the addresses waiting.
3. Check the address. Only a VU address (`vu.lt` or a subdomain, without `+`) can use the canvas.
4. At the right of the row open the menu (**…**) and select **Invite**. To refuse, select **Revoke**.

Clerk e-mails the invitation **Tavo vieta VU Place drobėje jau laukia**. Its link opens `https://vu.place/sign-up`, where the person chooses a password and lands on the canvas. A revoked entry can be invited later with **Re-invite**.

An invited person with an address outside VU gets an account, but the canvas asks them to add and verify a VU address first. An address with `+` is refused by Clerk itself.

## API kvietimas

Every call needs the Clerk session token of an administrator. The token is valid for one minute.

1. Open https://vu.place and sign in with your administrator account.
2. Open the browser's developer tools (F12, or Cmd+Option+I on a Mac), tab **Console**.
3. Run this line. It copies a fresh token to the clipboard:

   ```js
   copy(await Clerk.session.getToken());
   ```

4. In a terminal, put the token into a variable and call the API within the minute:

   ```sh
   TOKEN='eyJhbGciOi…'     # the token you copied
   curl -s -H "Authorization: Bearer $TOKEN" https://vu.place/api/admin/cooldown
   ```

Repeat step 3 when a call answers `401` with `"code":"unauthenticated"`: the token has expired.

Requests with a body also need `-H 'Content-Type: application/json'`. A request sent with an `Origin` header of another site is refused (`403 forbidden_origin`); `curl` sends none.

For several steps in a row, calling the API from the console of the same page is easier: the browser sends the session by itself, and no token expires on the way. The [API reference](../../api.md#an-administrators-session-step-by-step) has a ready helper and a complete repair session.

### Atsakymai

A successful call answers `"success": true`. A refusal answers `"success": false` with a `code` and a sentence in `error`:

| Answer                  | Meaning                                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `400 invalid_request`   | Something in the request is wrong; `error` says what, e.g. `reason: Invalid input: expected string, received undefined` |
| `401 unauthenticated`   | No token, or it expired: take a new one                                                                                 |
| `403 forbidden`         | The account is not an administrator: `This is for administrators.`                                                      |
| `404 not_found`         | No account or lock with that id: `There is no such account.`                                                            |
| `502 clerk_unavailable` | Clerk did not answer within 5 s while revoking sessions; see [Blocking a user](#naudotojo-blokavimas)                   |

By default, all administration requests of one administrator together are limited to 120 a minute.

The answers below come from a test run on a development copy; ids and times will differ.

## Naudotojo paieška

The other account recipes need the `id` of the account. Search by a part of the address:

```sh
curl -s -H "Authorization: Bearer $TOKEN" 'https://vu.place/api/admin/users?query=vardas'
```

<!-- prettier-ignore -->
```json
{
  "success": true,
  "users": [
    {
      "id": 1, "email": "vardas.pavarde@mif.stud.vu.lt", "role": "user",
      "createdAt": 1797257040492, "verifiedAt": 1797257040492, "bannedAt": null,
      "banReason": null, "deletedAt": null, "sessions": 1
    }
  ]
}
```

- Up to 20 accounts come back. A number as `query` also finds the account with that id, first.
- `sessions` is the number of browsers signed in now, from Clerk; `null` means unknown (Clerk did not answer).
- `bannedAt` and `deletedAt` are set for a blocked account and for one its owner deleted in Clerk. Times are Unix milliseconds.

## Naudotojo blokavimas

Purpose: stop a person from using the canvas, for example after vandalism or a script that floods the canvas.

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
  -d '{"reason":"Piešė ant kitų darbų"}' https://vu.place/api/admin/users/1/block
```

<!-- prettier-ignore -->
```json
{
  "success": true,
  "user": {
    "id": 1, "email": "vardas.pavarde@mif.stud.vu.lt", "role": "user",
    "createdAt": 1797257040492, "verifiedAt": 1797257040492, "bannedAt": 1797257696549,
    "banReason": "Piešė ant kitų darbų", "deletedAt": null, "sessions": 0
  }
}
```

What happens:

- Every request of the account is refused with `403 banned` from now on, whatever its session.
- Clerk ends all its sessions, and its live connections are closed. Its open pages show **Ši paskyra užblokuota.** ("This account is blocked.") within a few seconds.
- Its pixels stay on the canvas. To remove them, [restore the area](#srities-atkūrimas).

Caveats:

- `reason` is required. It is kept with the block and in the admin log; the user does not see it.
- An administrator cannot be blocked (`400`).
- If Clerk does not answer, the call ends with `502 clerk_unavailable`. The block is in force anyway and the pages are disconnected; only Clerk sessions may be left. [End the sessions](#naudotojo-sesijų-užbaigimas) again.
- A block survives deleting the account: if the person signs up again with the same address, the block is still there.

**Unblocking** lifts the block. The answer is the account with `bannedAt` and `banReason` back to `null`. The person signs in again to use the canvas.

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST https://vu.place/api/admin/users/1/unblock
```

## Naudotojo sesijų užbaigimas

Purpose: sign a person out of every browser without blocking them, for example after a stolen laptop. They can sign in again at once.

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST https://vu.place/api/admin/users/1/sessions/end
```

<!-- prettier-ignore -->
```json
{
  "success": true,
  "user": {
    "id": 1, "email": "vardas.pavarde@mif.stud.vu.lt", "role": "user",
    "createdAt": 1797257040492, "verifiedAt": 1797257040492, "bannedAt": null,
    "banReason": null, "deletedAt": null, "sessions": 0
  },
  "ended": 2
}
```

`ended` is the number of sessions Clerk revoked. The live connections of the account are closed at once; its open pages return to the sign-in screen within about a minute, when the last session token they hold runs out. On `502 clerk_unavailable`, repeat the call: it revokes whatever is still active.

## Pikselių dėjimas be pauzės

Purpose: draw or repair by hand. An administrator places pixels on the canvas page like everybody else, but the place button never counts down, and locked areas accept the pixels.

Through the API, a pixel is a position and a palette id. The position is `y × width + x`; the canvas width comes from `GET /api/canvas/size`, the palette ids from `GET /api/palette` (black is `0`, white is `1`). A white pixel at (1, 1) of a 128 × 128 canvas:

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
  -d '{"pos":129,"colorIndex":1}' https://vu.place/api/pixels
```

<!-- prettier-ignore -->
```json
{
  "success": true, "eventId": 16479, "cooldownMs": 0, "nextPlacementAt": null,
  "retryAfterMs": 0
}
```

Caveats:

- The pixels are stored under your account, like anybody's.
- To put back many cells, [restoring an area](#srities-atkūrimas) is quicker and exact.

## Srities užrakinimas

Purpose: stop everybody but the administrators from painting a rectangle, for example while you repair it.

An area is a rectangle of cells, `x0..x1` and `y0..y1`, both ends included; the corners are the coordinates the page shows. One cell is `{"x0":5,"y0":7,"x1":5,"y1":7}`.

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
  -d '{"area":{"x0":59,"y0":29,"x1":104,"y1":51}}' https://vu.place/api/admin/locks
```

<!-- prettier-ignore -->
```json
{
  "success": true,
  "lock": {
    "id": 2, "area": { "x0": 59, "y0": 29, "x1": 104, "y1": 51 }, "createdBy": 2,
    "createdAt": 1797257695204
  }
}
```

Keep the `id`: you need it to unlock. The locks in force:

```sh
curl -s -H "Authorization: Bearer $TOKEN" https://vu.place/api/admin/locks
```

<!-- prettier-ignore -->
```json
{
  "success": true,
  "locks": [
    {
      "id": 2, "area": { "x0": 59, "y0": 29, "x1": 104, "y1": 51 }, "createdBy": 2,
      "createdAt": 1797257695204
    }
  ]
}
```

**Unlocking:**

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X DELETE https://vu.place/api/admin/locks/2
```

The answer is the lock that was lifted.

Caveats:

- The lock applies from the next pixel. A user's pixel inside is refused with `423 locked`; the page tells them the corners of the area. No cooldown starts, so they can paint elsewhere at once.
- The canvas does not show locked areas. Users find them only by trying.
- Locks hold after a restart until you lift them.
- Locking exactly the same cells again answers `200` with the existing lock. Overlapping areas are separate locks: lift each.
- A lock does not stop a restore.

## Srities atkūrimas

Purpose: put an area back the way it was at an earlier moment, for example after vandalism. The restore deletes nothing: it places new pixels of yours over the cells that changed, and the history keeps both.

![Before and after: black scribbles and blue pixels over the VU sign, then the restored area](../assets/guides/restore.png)

The [API reference](../../api.md#restoring-an-area) describes every field. The safe order:

1. **Lock the area**, so that the vandal cannot paint over it again while you work ([Locking an area](#srities-užrakinimas)).
2. **See who painted there**, from the empty canvas on (`eventId` `0`), without writing anything (`dryRun`):

   ```sh
   curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
     -d '{"area":{"x0":59,"y0":29,"x1":104,"y1":51},"eventId":0,"blankColorId":1,"dryRun":true}' \
     https://vu.place/api/admin/restore
   ```

   <!-- prettier-ignore -->
   ```json
   {
     "success": true, "dryRun": true, "toEventId": 0, "toEventAt": null,
     "changedBy": [
       {
         "userId": 0, "pixels": 1058, "firstEventId": 3772, "firstAt": 1797257000263,
         "lastAt": 1797257000263
       },
       {
         "userId": 1, "pixels": 62, "firstEventId": 16348, "firstAt": 1797257161946,
         "lastAt": 1797257694124
       },
       {
         "userId": 2, "pixels": 2, "firstEventId": 16352, "firstAt": 1797257222159,
         "lastAt": 1797257222226
       }
     ],
     "changes": 954, "written": 0, "firstEventId": null, "lastEventId": null,
     "blankCells": 1058
   }
   ```

   `changedBy` lists everybody who placed pixels in the area, most pixels first. Here user `1` is the vandal: 62 pixels, the first one event `16348`. [Find the user](#naudotojo-paieška) with `query=1` to see the account.

3. **Try the moment just before the vandal's first pixel**, `firstEventId - 1`:

   ```sh
   curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
     -d '{"area":{"x0":59,"y0":29,"x1":104,"y1":51},"eventId":16347,"dryRun":true}' \
     https://vu.place/api/admin/restore
   ```

   <!-- prettier-ignore -->
   ```json
   {
     "success": true, "dryRun": true, "toEventId": 16347, "toEventAt": 1797257126318,
     "changedBy": [
       {
         "userId": 1, "pixels": 62, "firstEventId": 16348, "firstAt": 1797257161946,
         "lastAt": 1797257694124
       },
       {
         "userId": 2, "pixels": 2, "firstEventId": 16352, "firstAt": 1797257222159,
         "lastAt": 1797257222226
       }
     ],
     "changes": 63, "written": 0, "firstEventId": null, "lastEventId": null,
     "blankCells": 0
   }
   ```

   Read `changedBy` again: every user listed loses their pixels in the area after that moment. Here user `2` placed 2 honest pixels after the vandal began; they go too.

4. **Restore**: the same request without `dryRun`.

   ```sh
   curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
     -d '{"area":{"x0":59,"y0":29,"x1":104,"y1":51},"eventId":16347}' \
     https://vu.place/api/admin/restore
   ```

   <!-- prettier-ignore -->
   ```json
   {
     "success": true, "dryRun": false, "toEventId": 16347, "toEventAt": 1797257126318,
     "changedBy": null, "changes": 63, "written": 63, "firstEventId": 16416,
     "lastEventId": 16478, "blankCells": 0
   }
   ```

   Every open page gets the 63 new pixels at once. Keep `firstEventId` for an undo.

5. **Lift the lock** when the area is safe.

Caveats:

- **The moment** is either `eventId` (an event of the log; `0` is the empty canvas) or `at`, a time in Unix **milliseconds**, which takes the newest pixel at or before it. A time in seconds is refused: `at: 1760000000 is before the first pixel (…); times are Unix milliseconds, and eventId 0 is the empty canvas.`
- **Cells nobody had painted** at that moment cannot become empty again. Without `blankColorId` they keep their present colour and are counted in `blankCells`; with `"blankColorId":1` they become white, as the page draws an empty cell.
- **At most 4096 cells** (64 × 64) per request. Restore a larger area in parts.
- **A misspelt field** (for example `dry_run`) is refused with `400`, so it never runs a real restore by mistake.
- **Undo** a restore by restoring the same area to `firstEventId - 1` of its answer (here `16415`).

## Pauzės keitimas

Purpose: change the wait between two pixels while the site runs, for example a shorter one for an event. The cooldown is in milliseconds.

The cooldown now:

```sh
curl -s -H "Authorization: Bearer $TOKEN" https://vu.place/api/admin/cooldown
```

<!-- prettier-ignore -->
```json
{ "success": true, "cooldownMs": 60000, "defaultCooldownMs": 60000, "setByAdmin": false }
```

Set it to 30 seconds:

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
  -d '{"cooldownMs":30000}' https://vu.place/api/admin/cooldown
```

<!-- prettier-ignore -->
```json
{ "success": true, "cooldownMs": 30000, "defaultCooldownMs": 60000, "setByAdmin": true }
```

Back to the default of the server (`PIXEL_COOLDOWN_SECONDS`): send `{"cooldownMs":null}`. The answer has `"setByAdmin":false`.

Caveats:

- `0` turns the cooldown off; the most is `86400000` (one day). A larger value is refused: `cooldownMs: Too big: expected number to be <=86400000`.
- The value is stored and holds after a restart, until an administrator changes it again.
- It applies from the next pixel. Every pixel is measured against the length in force when it is placed, so a shorter cooldown frees waiting users at once.
- An open page shows the new length after its next pixel, a reload, or when its tab comes back to the front. Until then its button may count down the old wait, but the server already accepts the pixel.

## Administratoriaus veiksmų žurnalas

Every administration action is written to the table `admin_log` of the database: who, what, to whom, when. Blocks keep their reason, a cooldown change its new value (none for "back to the default"), locks and restores their details as JSON. There is no API route to read it. On the production server, the owner of the server runs:

```sh
cd /srv/mifplace-prod
sudo docker compose exec app node -e "
  const db = require('better-sqlite3')('/data/mifplace.db', { readonly: true });
  console.table(db.prepare(\"SELECT id, admin_id, action, target_user_id, details, datetime(timestamp / 1000, 'unixepoch') AS at FROM admin_log ORDER BY id DESC LIMIT 20\").all());"
```

It prints the 20 newest actions. The times are UTC. `admin_id` and `target_user_id` are account ids, as in [Finding a user](#naudotojo-paieška). Reading is safe while the site runs.

| `action`       | `target_user_id` | `details`                                                                                     |
| -------------- | ---------------- | --------------------------------------------------------------------------------------------- |
| `block`        | the account      | the reason                                                                                    |
| `unblock`      | the account      | none                                                                                          |
| `end_sessions` | the account      | none                                                                                          |
| `set_cooldown` | none             | the new length in ms, none for the default                                                    |
| `lock`         | none             | `{"lockId":2,"area":{…}}`                                                                     |
| `unlock`       | none             | `{"lockId":2,"area":{…}}`                                                                     |
| `restore`      | none             | the area, `toEventId`, `blankColorId`, `blankCells`, `written`, `firstEventId`, `lastEventId` |

The app's own log has a line for each action too, for example `Admin 2 blocked user 1` or `Admin 2 restored area {"x0":59,"y0":29,"x1":104,"y1":51} to event 16347: 63 cells changed`:

```sh
cd /srv/mifplace-prod
sudo docker compose logs app | grep 'Admin '
```

The container keeps at most 30 MB of logs; the table keeps everything.

## Paskyros ištrynimas

A user deletes their own account in the account window (see the [User guide](user-guide.md#paskyros-ištrynimas)). An administrator deletes one in the Clerk Dashboard: **Users** → the user → **Delete user**. Either way VU/place marks its own record of the account deleted, keeps the pixels, and closes the open pages of the account. Signing up again with the same address brings the old record back, with its block if it had one. To keep someone out, block them: deleting alone does not.
