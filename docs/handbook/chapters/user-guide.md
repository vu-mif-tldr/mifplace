# Naudotojo vadovas

This chapter is for the people who paint: students and staff of Vilnius University. It shows how to get an account, how the canvas works, and what to do when something is refused. The interface is in Lithuanian; this guide quotes its labels with an English gloss.

## Kas gali prisijungti

VU/place is open to the VU community. To use the canvas you need:

- **A VU e-mail address.** It must be in the domain `vu.lt` or one of its subdomains, for example `vardas.pavarde@mif.stud.vu.lt` or `vardas.pavarde@vu.lt`.
- **No `+` in the address.** `vardas+test@vu.lt` is refused, because it reaches the same mailbox as `vardas@vu.lt` and one person could open many accounts with it.
- **A place from the waitlist.** On https://vu.place new accounts are made by invitation only. You join the waitlist, and the team approves you.

Signing in and the accounts are handled by Clerk, an external sign-in service. Clerk keeps your address, your password and your sessions, and it sends every e-mail. VU/place itself sends no mail.

## Įsirašymas į laukiančiųjų sąrašą

1. Open https://vu.place. You see the sign-in screen.
2. Press **Užsirašyti į laukimo sąrašą** ("Join the waitlist").
3. Enter your VU e-mail address and press **Užsirašyti** ("Join").
4. The window says **Ačiū, kad užsirašei į laukimo sąrašą!** ("Thank you for joining the waitlist!"). Clerk also sends you the e-mail "Tu jau VU Place laukimo sąraše" ("You are on the VU Place waitlist").

![The sign-in screen of https://vu.place](../assets/guides/sign-in.png)

![Clerk's sign-in window (left) and the waitlist window (right), opened from the sign-in screen](../assets/guides/clerk-windows.png)

The pictures in this chapter come from the development copy of the site. On https://vu.place the line under the sign-in form reads **Dar neturi prieigos? Užsirašyti į laukimo sąrašą** ("No access yet? Join the waitlist") instead of a link to register.

You can put any address on the waitlist, but the canvas opens only for a verified VU address. If you joined with another address, see [Adding a VU address](#vu-adreso-pridėjimas).

## Kvietimo priėmimas

When the team approves you, Clerk sends the e-mail **Tavo vieta VU Place drobėje jau laukia** ("Your place on the VU Place canvas is waiting"). The e-mail says for how many days the invitation is valid.

1. Press **Priimti kvietimą** ("Accept the invitation") in the e-mail. The link opens `https://vu.place/sign-up`.
2. The form **Užpildyk trūkstamus laukus** ("Fill in the missing fields") asks only for a password: your address is already verified by the invitation.
3. Choose a password of at least 8 characters, with a capital letter, a small letter, a digit and a special character. Press **Tęsti** ("Continue").
4. Clerk signs you in, and the canvas opens.

![The sign-up form of an invitation](../assets/guides/sign-up.png)

If the form says **Ši nuoroda nebegalioja arba jau panaudota** ("This link has expired or was already used"), the invitation was used or expired. If you already have an account, sign in. Otherwise join the waitlist again.

## Prisijungimas

1. On https://vu.place press **Prisijungti** ("Sign in").
2. Enter your e-mail address and press **Tęsti** ("Continue").
3. Enter your password, or choose another way that Clerk offers, such as a code sent to your e-mail or a passkey you added before.

You stay signed in on this device for up to 7 days. After that you sign in again.

### VU adreso pridėjimas

If your Clerk account has no verified VU address, the page shows **Patvirtink VU el. paštą** ("Verify your VU e-mail") instead of the canvas.

![The page asks for a VU address](../assets/guides/vu-email.png)

1. Enter your VU address in **VU el. paštas** and press **Siųsti patvirtinimo kodą** ("Send a verification code").
2. Clerk e-mails a 6-digit code to that address. Enter it in **Patvirtinimo kodas** ("Verification code") and press **Patvirtinti el. paštą** ("Verify the e-mail").
3. The canvas opens.

**Siųsti kodą dar kartą** sends the code again; **Keisti el. pašto adresą** lets you type another address. The round account button under the form opens the account menu, for example to sign out.

## Ekranas

![The canvas page. The numbers are explained below](../assets/guides/canvas-overview.png)

1. **The sign of VU/place.** The strip of coloured pixels along the top is decoration.
2. **The live state and the number of open pages.** A green dot means that new pixels arrive live. The number counts open pages, not people: one person with two tabs counts twice. When the live connection is down, a text takes its place (see [Connection problems](#ryšio-problemos)).
3. **The account button.** It opens the account menu: managing the account and signing out.
4. **The canvas.** A square grid of cells. Every cell has one colour of the palette; a cell nobody painted is white.
5. **The selected cell**, the cell your next pixel goes to. While cells are small, a round loupe magnifies the cells around it and shows its coordinates.
6. **The cell under the mouse**, with a thin ring and its coordinates. On a touch screen there is no hover, so this does not appear.
7. **The palette.** The selected colour has a tick. Hold the mouse over a colour to see its name.
8. **The place button.** Its text says what it does: **Pirma pasirink langelį** ("Pick a cell first"), **Dėti pikselį į (92, 46)** ("Place a pixel at (92, 46)"), or the wait until your next pixel.
9. **The activity ticker.** New pixels of everybody run across it from right to left.

The coordinates are `x, y`, counted from 0 at the top left cell: `x` grows to the right, `y` grows downwards.

## Slinkimas ir mastelis

The canvas first shows whole. You can zoom from 1× (the whole canvas) to 20×.

| Action      | Mouse                                                       | Touch screen           |
| ----------- | ----------------------------------------------------------- | ---------------------- |
| Zoom in/out | Scroll the wheel; the spot under the pointer stays in place | Pinch with two fingers |
| Move        | Press and drag                                              | Drag with one finger   |
| Pick a cell | Click it                                                    | Tap it                 |
| Let go      | Click beside the canvas, or press Escape                    | Tap beside the canvas  |

A drag or a pinch never picks a cell: only a click or tap that does not move does.

![Zoomed in: the selected cell has a frame and its coordinates, the cell under the mouse a ring](../assets/guides/zoomed.png)

While the cells on the screen are small (under 12 screen pixels), the selected cell is shown in the loupe (number 5 in the picture of the screen). The loupe works like the canvas: click a cell in it to select that cell instead; click the middle cell to place the pixel. Once you zoom in far enough, the loupe closes and the selected cell gets a frame.

## Pikselio padėjimas

1. Pick a colour in the palette.
2. Pick a cell on the canvas. The button now says **Dėti pikselį į (x, y)**.
3. Place the pixel in any of these ways:
   - press the button;
   - click or tap the selected cell a second time;
   - press Enter.

The pixel appears when the server has stored it. Then the cell is let go and the cooldown starts. You can change the colour or the cell at any time before you place.

Every pixel you place stays in the history of the canvas, also after others paint over it. Nobody else sees who placed a pixel: the page shows colours and places, never names.

## Pauzė

After a pixel you wait before the next one. The wait is one minute by default; the administrators can change it while the site runs. During the wait:

- The button says **Kitas pikselis po 0:40** ("Next pixel in 0:40") and fills from left to right.
- You can still move, zoom, pick cells and colours. Only placing waits.
- When the time is up, the button offers the selected cell again. A screen reader hears **Jau gali dėti kitą pikselį** ("You can place another pixel now").

![The cooldown: the button counts down and fills up](../assets/guides/cooldown.png)

The server keeps the cooldown, not the page. Reloading the page, opening a second tab or another device does not shorten it: every page shows the same wait.

## Kitų žmonių pikseliai

Pixels placed by others appear on your canvas as they are placed, without reloading. Each new pixel flashes with rings where it lands, and a light in its colour comes from the top of the page.

![Other people's pixels arrive: rings mark where](../assets/guides/live.png)

The activity ticker at the bottom shows them too: **+3** with a dot of the colour means three new pixels of that colour. When nothing has happened for 10 seconds, it says **Dabar ramu...** ("It is quiet now").

![The activity ticker](../assets/guides/ticker.png)

Your own pixels come back through the same stream, so the other open pages and devices see them at once.

## Istorijos peržiūra

The canvas keeps every pixel ever placed, so it can be played back like a film: the History mode (**Istorija**).

1. Press the clock button beside the place button (**Žiūrėti drobės istoriją**, "Watch the history of the canvas"). The page loads the history; the bar shows **Kraunama istorija… 40 %** while it does.
2. The bar under the canvas becomes a player. Press **Groti** ("Play") or the space bar. The canvas starts empty, or as it was at the start of the period, and fills up pixel by pixel.
3. Drag the slider to jump to any moment; the date and time of the frame are shown beside it.
4. **Greitis** ("Speed") is how much of the history one second of playback shows, from a minute to a day. The page picks the slowest speed that plays the whole period in a minute. A quiet stretch, such as a night, plays for at most a second.
5. **Nuo** and **Iki** ("From" and "To") choose the period to play.
6. **Grįžti į gyvą drobę** ("Back to the live canvas") or Escape ends the mode.

You can zoom and move the canvas while it plays. You cannot place a pixel in the History mode; new pixels of others keep arriving in the background and are there when you go back. The history shows colours and places only, never who placed a pixel.

The page keeps the history it loaded in the browser, so the next time it loads only what is new.

## Užrakintos sritys

An administrator can lock an area of the canvas, for example to repair it after vandalism. The canvas does not mark locked areas. You find one when you try to place a pixel in it:

![A pixel in a locked area is refused](../assets/guides/locked.png)

The message **Sritis (100, 86)–(120, 104) užrakinta. Pasirink kitą langelį.** ("The area (100, 86)–(120, 104) is locked. Pick another cell.") names the corners of the area. Nothing is stored and no cooldown starts, so you can place the pixel elsewhere at once. While the page stays open, picking another cell in that area brings a reminder: **Sritis … buvo užrakinta. Gali bandyti dar kartą.** ("The area … was locked. You can try again.") The lock may have been lifted since.

## Naudojimas telefone

The site works in the browser of a phone; there is no app to install.

- **Held upright**, the palette wraps into two rows of eight colours, with the place button under it.
- **Held sideways**, the palette and the button stand to the right of the canvas, so the canvas keeps its height.
- Pinch to zoom, drag with one finger to move, tap to pick. Held sideways there is no loupe: zoom in to pick a single cell exactly.

![Upright: the loupe over the selected cell](../assets/guides/phone.png)

![Held sideways: the palette right of the canvas](../assets/guides/phone-landscape.png)

## Ryšio problemos

The page keeps a live connection to the server. When it is not up, the place of the green dot shows its state:

| Text                                                                       | Meaning                                                                                                                                                                                     |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Jungiamasi…** ("Connecting…")                                            | The page is opening the connection.                                                                                                                                                         |
| **Ryšys nutrūko, jungiamasi iš naujo…** ("Connection lost, reconnecting…") | The connection dropped. The colours of the canvas fade until it is back. The page reconnects by itself and then paints everything it missed.                                                |
| **Atnaujinama kas kelias sekundes** ("Updating every few seconds")         | The live connection is refused, for example when very many people use one network. The page asks for new pixels every few seconds instead and tries the live connection again now and then. |

![The connection dropped: the canvas fades while the page reconnects](../assets/guides/reconnecting.png)

![Updating every few seconds instead of live](../assets/guides/polling.png)

You do not need to reload. A pixel is sent apart from the live connection: when it cannot reach the server, the page tries twice more and then says **Pikselio padėti nepavyko. Bandyk dar kartą.** ("The pixel could not be placed. Try again."). The cell stays selected for the next try.

If the canvas cannot load at all, the page says **Nepavyko užkrauti drobės** ("The canvas could not be loaded") with **Bandyti dar kartą** ("Try again").

## Jūsų paskyra

The account button at the top right opens the menu with your address, **Tvarkyti paskyrą** ("Manage account") and **Atsijungti** ("Sign out").

![The account menu](../assets/guides/user-menu.png)

**Tvarkyti paskyrą** opens Clerk's account window in Lithuanian. **Profilis** ("Profile") holds the picture and the e-mail addresses; **Saugumas** ("Security") holds the password, passkeys, the devices that are signed in, and deleting the account.

![The account window](../assets/guides/profile.png)

### Atsijungimas

Open the account menu and press **Atsijungti**. The sign-in screen appears. To sign out another device, open **Tvarkyti paskyrą** → **Saugumas** → **Aktyvūs įrenginiai** ("Active devices") and choose **Atsijungti įrenginyje** ("Sign out of the device") at that device.

### Paskyros ištrynimas

1. Open **Tvarkyti paskyrą** → **Saugumas**.
2. Under **Ištrinti paskyrą** ("Delete account") press **Ištrinti paskyrą**.
3. Type `Ištrinti paskyrą` into the field, as the window asks, and confirm.

![Deleting the account](../assets/guides/delete-account.png)

Clerk deletes the account at once, and you are signed out. The pixels you placed stay on the canvas and in its history. VU/place marks its own record of you as deleted but does not erase it: if you sign up again later with the same address, you get your old account back, with its history.

What is stored about you and for how long is in [Operations and security](operations.md).

## Problemų sprendimas

What the page shows when something is refused or fails, the answer of the server behind it, and what to do.

| What you see                                                                                                   | Why                                                                                                                                                   | What to do                                                    |
| -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| The sign-in screen, although you were signed in                                                                | The server answered `401 unauthenticated`: the session expired (after 7 days), you signed out on another tab, or an administrator ended your sessions | Sign in again                                                 |
| **Patvirtink VU el. paštą** ("Verify your VU e-mail")                                                          | `403 email_not_allowed` or `email_not_verified`: the account has no verified VU address                                                               | [Add and verify a VU address](#vu-adreso-pridėjimas)          |
| **Tinka tik @vu.lt arba @\*.vu.lt adresai … be „+“ ženklo** ("Only @vu.lt or @*.vu.lt addresses, without „+“") | The address you typed is not a VU address, or it has a `+`                                                                                            | Type your VU address without the `+` part                     |
| **Ši paskyra užblokuota.** ("This account is blocked.")                                                        | `403 banned`: an administrator blocked the account                                                                                                    | Contact the VU/place team                                     |
| The button counts down **Kitas pikselis po …**                                                                 | `429` with code `cooldown`: your cooldown still runs, also when the last pixel came from another tab or device                                        | Wait; the button offers the cell again by itself              |
| **Sritis (…)–(…) užrakinta. Pasirink kitą langelį.**                                                           | `423 locked`: an administrator locked that area                                                                                                       | Pick a cell outside the area                                  |
| **Pikselio padėti nepavyko. Bandyk dar kartą.**                                                                | The server could not be reached, failed, or refused the pixel for another reason, such as too many requests                                           | Try again in a moment                                         |
| **Nepavyko užkrauti drobės**                                                                                   | The canvas could not be loaded                                                                                                                        | Check the internet connection and press **Bandyti dar kartą** |
| **Ryšys nutrūko, jungiamasi iš naujo…**                                                                        | The live connection dropped                                                                                                                           | Nothing: the page reconnects by itself                        |
| **Ši nuoroda nebegalioja arba jau panaudota** on the sign-up form                                              | The invitation expired or was already used                                                                                                            | Sign in, or join the waitlist again                           |

![A blocked account: the page shows the refusal instead of the canvas](../assets/guides/banned.png)

> [!TODO]
> Where should a blocked user, or anyone with a question, write to? The site names no contact address yet: add it here and to the blocked screen.
