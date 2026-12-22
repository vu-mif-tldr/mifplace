# Kūrėjo vadovas

Viskas, ko reikia norint dirbti su VU/place savo kompiuteryje. Produkcinė aplinka: [deploy/README.md](deploy.md). API sutartis: [api.md](api.md).

## Paruošimas

Node 24.7 ar naujesnė (`.nvmrc`) ir npm 11+. Visos komandos vykdomos iš saugyklos šakninio katalogo.

```bash
nvm use
npm install
npm run setup   # .env from .env.example, creates data/mifplace.db
npm run dev     # backend on :3000, frontend on :5173
```

`npm run setup` galima paleisti pakartotinai: esamas `.env` paliekamas, pritaikomos tik naujos migracijos. Kad galėtumėte prisijungti, prieš `npm run dev` įrašykite į `.env` Clerk kūrimo egzemplioriaus (development instance) slaptąjį raktą (žr. [Be prieigos prie Clerk Dashboard](#be-prieigos-prie-clerk-dashboard)).

Jei atsisiuntus pakeitimus (pull) kataloge `db/migrations/` atsirado naujų failų, dar kartą paleiskite `npm run setup` (arba `npm run db:setup:dev -w db`): backend pats migracijų netaiko, o su sena duomenų baze paleidžiamas sustoja su SQLite klaida, pavyzdžiui, `no such column: clerk_user_id`.

**Be vietinio diegimo:** GitHub → Code → Codespaces → Create codespace on main. Kūrimo konteineris (dev container) pats paleidžia `npm ci` ir `npm run setup`, tada užtenka `npm run dev`. Codespaces valandos skaičiuojamos kiekvienam asmeniui atskirai, todėl nenaudojamą codespace sustabdykite.

### Senesnės darbo kopijos atnaujinimas

Prieš pereinant prie npm workspaces (pull request #26 ir #52) kiekvienas paketas turėjo savo `node_modules`, nustatymai buvo `backend/.env`, o duomenų bazė – `backend/data/`. Atsisiuntus pakeitimus:

```bash
nvm use
rm -rf node_modules backend/node_modules frontend/node_modules backend/package-lock.json frontend/package-lock.json
npm install
mv backend/.env .env && mv backend/data data   # or skip this to start with a new database
npm run setup
npm run setup:mcp -- --force                   # only if you use the MCP server
```

Tada iš `.env` ištrinkite eilutę `MIGRATIONS_DIR`. Jei turite savo darbo šaką, perkelkite ją (rebase) ant `main`; [saugyklos struktūra](#saugyklos-struktūra) rodo, kur atsidūrė failai.

## Saugyklos struktūra

| Darbo sritis (workspace) | Kas                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `shared`                 | API schemos ir tipai (zod), drobės geometrija, žr. [shared/README.md](../../../shared/README.md)                              |
| `db`                     | SQLite prieiga (`MifDb`), migracijos, `db:setup`, žr. [db/README.md](../../../db/README.md)                                   |
| `backend`                | Express serveris: HTTP API, produkcinėje aplinkoje pateikia ir sukompiliuotą frontend                                         |
| `frontend`               | Vue programa                                                                                                                  |
| `mcp`                    | MCP serveris Claude Code, tik skaitymui                                                                                       |
| `tools`                  | Tik kūrimui skirti scenarijai (pradinių duomenų įkėlimas, paletės eksportas, apkrovos testas), į Docker atvaizdą neįtraukiami |

Kataloge `scripts/` yra Node scenarijai, kuriuos vykdo `setup`, `setup:mcp` ir `clean`; `prototypes/` saugomi ankstesni tyrimai (MP-34). `docs/assets/` laikomas https://vu.place QR kodas: [qr-vu-place.svg](../../assets/qr-vu-place.svg) spaudai ir skaidrėms, [qr-vu-place.png](../../assets/qr-vu-place.png) (1200×1200) ten, kur SVG netinka.

## Komandos

Vykdomos iš šakninio katalogo. Komandas su `-w <workspace>` galima vykdyti ir vienai darbo sričiai, pavyzdžiui, `npm test -w backend`.

| Komanda                                         | Ką daro                                                                                                        |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                   | Backend ir frontend su automatiniu perkrovimu (vienam iš jų – `dev:backend`, `dev:frontend`)                   |
| `npm run check`                                 | Tipų tikrinimas, lint, formatavimo patikra, testai: tai, ką vykdo CI                                           |
| `npm test` / `npm run test:coverage`            | Visų darbo sričių testai / su padengimu kataloge `<workspace>/coverage/`                                       |
| `npm run format`                                | Prettier visai saugyklai                                                                                       |
| `npm run build`                                 | Sukompiliuoja `shared`, `db`, `backend`, `frontend` į `dist/`                                                  |
| `npm start -w backend`                          | Paleidžia sukompiliuotą serverį (prieš tai `npm run build`)                                                    |
| `npm run clean` / `npm run clean:all`           | Pašalina kompiliavimo rezultatus / ir `node_modules` (po to vėl `npm install`)                                 |
| `npm run setup`                                 | Sukuria `.env` ir duomenų bazę, pritaiko migracijas                                                            |
| `npm run db:setup:dev -w db`                    | Sukuria duomenų bazę ir pritaiko dar nepritaikytas migracijas (`db:setup:prod` vykdo `dist/`)                  |
| `npm run db:palette:export -w tools -- [file]`  | Įrašo paletę į `.hex` failą arba išveda į stdout                                                               |
| `npm run db:seed:dev -w tools -- <picture.png>` | Užpildo drobę PNG paveikslėliu, žr. [Paveikslėlio įkėlimas](#paveikslėlio-įkėlimas)                            |
| `npm run db:seed:demo -w tools -- [file]`       | Nauja duomenų bazė su istorija, kurią galima peržiūrėti, žr. [Demonstracinė istorija](#demonstracinė-istorija) |
| `npm run icons -w tools`                        | Sugeneruoja favicon, programos piktogramas ir logotipus iš tinklelio faile `tools/src/app-icon.ts`             |
| `npm run load -- <scenario>`                    | Apkrovos testas su k6 sukompiliuotam backend, žr. [load-test.md](load-test.md)                                 |
| `npm run setup:mcp`                             | Sukuria `.mcp.json` šiai darbo kopijai (`-- --force` jį perrašo)                                               |

Frontend testai vykdomi Node aplinkoje. Vue komponento (`frontend/src/**/*.vue`) testas jį prijungia (mount) su `@vue/test-utils` ir prasideda eilute `// @vitest-environment happy-dom`, kad gautų DOM; happy-dom nieko nematuoja, todėl `ResizeObserver` ir `getBoundingClientRect` reikia pakeisti pakaitalais (stub) (žr. `CanvasView.test.ts`).

Svetainės nuorodos paveikslėlį pokalbių programose (`frontend/public/og-image.png`, 1200 × 630, `og:image` faile `frontend/index.html`) iš `tools/og-image.html` nupiešia Chrome, šriftai imami iš `node_modules`. macOS sistemoje, po pakeitimo:

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --user-data-dir="$(mktemp -d)" \
  --hide-scrollbars --allow-file-access-from-files --virtual-time-budget=3000 --window-size=1200,630 \
  --screenshot="$PWD/frontend/public/og-image.png" "file://$PWD/tools/og-image.html"
```

## Nustatymai (`.env`)

Šakniniame kataloge yra vienas `.env` (`.env.example` kopija). Jį skaito backend, `db:setup`, įrankiai ir MCP serveris. Kintamieji iš apvalkalo (shell), Docker ar `.mcp.json` turi pirmenybę prieš failą.

| Kintamasis                | Numatyta    | Paskirtis                                                                                  |
| ------------------------- | ----------- | ------------------------------------------------------------------------------------------ |
| `DB_PATH`                 | nėra        | SQLite failas, privalomas. Santykinis kelias skaičiuojamas nuo saugyklos šakninio katalogo |
| `PORT`                    | `3000`      | Backend prievadas                                                                          |
| `HOST`                    | `127.0.0.1` | Backend adresas; Docker aplinkoje `0.0.0.0`                                                |
| `PIXEL_COOLDOWN_SECONDS`  | `60`        | Vienas pikselis vienam asmeniui per tiek sekundžių; `0` išjungia pauzę                     |
| `CANVAS_SNAPSHOT_EVENTS`  | `10000`     | Po tiek įvykių išsaugoti drobę kitam paleidimui; `0`: niekada pagal įvykių skaičių         |
| `CANVAS_SNAPSHOT_SECONDS` | `300`       | ...arba taip dažnai, jei kas nors pasikeitė; `0`: niekada pagal laiką                      |
| `WS_*`                    | žr. toliau  | Tiesioginiai atnaujinimai per WebSocket                                                    |

WebSocket nustatymai (`WS_BATCH_MS`, `WS_IDLE_PING_MS`, `WS_PONG_TIMEOUT_MS`, `WS_LIVENESS_CHECK_MS`, `WS_MAX_CONNECTIONS`, `WS_MAX_CONNECTIONS_PER_USER`, `WS_MAX_BACKLOG`, `WS_MAX_BUFFERED_BYTES`, `WS_MAX_BUFFERED_TOTAL`, `WS_ALLOWED_ORIGINS`) aprašyti `.env.example`; numatytosios reikšmės yra tokios, kaip [api.md](api.md), o `WS_MAX_BUFFERED_BYTES` ir `WS_MAX_BUFFERED_TOTAL` (256 KiB ir 64 MiB) – kaip `.env.example`. Jei reikšmė nėra teigiamas sveikasis skaičius, serveris paleidžiamas sustoja. `PIXEL_COOLDOWN_SECONDS` priima sveikąjį skaičių nuo 0 iki 86400; bet kokia kita reikšmė taip pat sustabdo serverį. Tai pauzė, kol administratorius nustato kitą (`POST /api/admin/cooldown`, žr. [api.md](api.md)); ši saugoma duomenų bazėje ir nuo tada turi pirmenybę. `TRUST_PROXY`, `ALLOWED_EMAIL_DOMAINS`, `ADMIN_EMAILS` ir Clerk raktai aprašyti ten pat.

**Drobė paleidžiant** (MP-166). Serveris laiko drobę atmintyje ir paleidžiant ją atkuria iš lentelėje `canvas_snapshot` (migracija 016) išsaugotos drobės ir po jos įvykusių įvykių, todėl paleidimo trukmė neauga kartu su įvykių žurnalu. Drobė išsaugoma po `CANVAS_SNAPSHOT_EVENTS` įvykių arba kas `CANVAS_SNAPSHOT_SECONDS`, jei kas nors pasikeitė, taip pat paleidžiant ir išjungiant (`backend/src/canvas-snapshot.ts`). Abu nustatymai priima sveikąjį skaičių, `0` išjungia atitinkamą sąlygą, sekundžių – ne daugiau kaip 86400. Išsaugota drobė yra tik įvykių žurnalo kopija (ADR-0001): jei jos nėra, jos dydis nesutampa su drobės dydžiu arba jos paskutinio įvykio su tuo pačiu laiku žurnale nėra (atkurta atsarginė kopija, ADR-0003), paleidžiant, kaip ir anksčiau, perskaitomas visas žurnalas, o priežastį nurodo serverio žurnalo eilutė `Canvas loaded up to event … from …` (`restoreCanvas` faile `backend/src/canvas-log.ts`). Ištrinti šią eilutę iš lentelės visada saugu.

**Ribos.** `RATE_LIMIT_*` nustatymai prisijungusio naudotojo užklausas skaičiuoja pagal naudotoją, o užklausas be sesijos – pagal IP, todėl visa auditorija už vieno universiteto adreso neribojama kartu (MP-167); lentelė pateikta [api.md](api.md). Užklausos turinio dydžio ribos nustatytos faile `backend/src/request-limits.ts`. Atmesta užklausa (`429`, `413`, atmestas tiesioginis ryšys) palieka backend žurnale vieną eilutę, `Refused 429 POST /api/pixels: RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE, user 1`, ne dažniau kaip kartą per minutę vienam klientui ir ribai (`backend/src/rejections.ts`). Naujai ribai nustatymo pavadinimas suteikiamas `limiter()` (pagal IP, kai naudotojas dar nežinomas) arba `perClient()` (pagal naudotoją, be sesijos – pagal IP) faile `rate-limits.ts`; būtent šį pavadinimą rodo žurnalo eilutė.

## Paskyros

Prisijungimą tvarko Clerk: jis saugo paskyras, slaptažodžius ir el. pašto kodus, sesijas ir laukiančiųjų sąrašą bei siunčia visus el. laiškus. Backend lentelėje `users` (migracija 007, `clerk_user_id` nuo 012) laiko po vieną eilutę kiekvienam asmeniui – pikseliams, vaidmenims ir blokavimams. Kodas yra kataloge `backend/src/auth/`: `clerk.ts` (Clerk, vietinė paskyra, `GET /api/auth/me`), `guard.ts` (`requireSession`), `admin.ts`. Lentelės `waitlist` (006) ir `sessions` (007) pašalintos migracijose 013 ir 014; `email_tokens` ir `users.password_hash` liko nuo prisijungimo slaptažodžiu, backend jų nebenaudoja.

- **Raktai:** `CLERK_PUBLISHABLE_KEY` ir `CLERK_SECRET_KEY` faile `.env`, iš kūrimo egzemplioriaus Clerk Dashboard → API keys (`pk_test_`/`sk_test_`). Viešasis raktas (publishable key) nėra slaptas ir jau įrašytas `.env.example`, todėl `npm run setup` perkelia jį į `.env`; pridėti reikia tik slaptąjį raktą. Be jo backend į kiekvieną užklausą atsako „Publishable key is missing“ arba Clerk klaida, ir niekas negali prisijungti. Niekada nenaudokite produkcinių raktų (`pk_live_`/`sk_live_`) savo kompiuteryje: jie veikia tik `vu.place` ir paveiktų tikras paskyras.
- **Puslapis gauna viešąjį raktą** iš backend, `GET /api/auth/config` (`frontend/src/main.ts`), o ne kompiliavimo metu, todėl vienas Docker atvaizdas veikia su bet kuriuo Clerk egzemplioriumi. Paleidus `npm run dev`, Vite persiunčia `/api` į backend, todėl pakanka `.env`. Clerk vadovuose siūlomas `VITE_CLERK_PUBLISHABLE_KEY`; šis projektas jo neskaito.
- **Išbandymas vietoje:** atidarykite `http://127.0.0.1:5173` ir prisijunkite per Clerk. Kūrimo egzempliorius turi savo paskyras, atskiras nuo produkcinių. Ar užsiregistruoti gali bet kas, ar tik iš laukiančiųjų sąrašo patvirtinti asmenys, nustatoma egzemplioriaus nustatymuose (Clerk Dashboard → Restrictions), o ne kode; paskyrą taip pat galima pridėti skiltyje Users.
- **Kas gali naudotis drobe:** Clerk paskyra su patvirtintu adresu iš `ALLOWED_EMAIL_DOMAINS` (numatyta `vu.lt` ir jo subdomenai), be `+` dalies. Per pirmąją naujo asmens užklausą backend paklausia Clerk Backend API patvirtintų adresų ir sukuria vietinę eilutę (`resolveSessionUser` faile `clerk.ts`, `upsertClerkUser` faile `db/src/db.ts`); jei eilutė su tuo adresu jau yra (nuo prisijungimo slaptažodžiu), ji susiejama. Be Clerk sesijos atsakymas yra `401 unauthenticated`; prisijungęs asmuo, kuriam drobe naudotis negalima, gauna `403` su `email_not_verified`, `email_not_allowed` arba `banned`.
- **Puslapis** (`frontend/src/App.vue`) palaukia Clerk (`@clerk/vue`), užklausia `GET /api/auth/me`, tada rodo drobę (`CanvasPage.vue`) arba `components/AuthScreen.vue`: atsijungusiam – prisijungimą, o šalia – egzemplioriaus registracijos režimo mygtuką: Open režimu **Registruotis** (Clerk registracijos forma), Waitlist režimu **Užsirašyti į laukimo sąrašą** (`openWaitlist()`), Invite-only režimu jokio. Clerk neturi viešo būdo sužinoti režimą, todėl jis skaitomas iš įkelto Clerk `__internal_environment`; jei vėlesnėje clerk-js versijoje jis pasikeis, puslapis rodys **Registruotis**, kurio forma pati paklūsta režimui; esant `email_not_allowed` ar `email_not_verified` – formą, kuri prideda VU adresą prie Clerk paskyros ir patvirtina jį Clerk el. pašto kodu; kitais atvejais – atsisakymo priežastį ir Clerk `UserButton`. API užklausos siunčia Clerk žetoną antraštėje `Authorization: Bearer` (`authFetch` faile `auth.ts`), WebSocket – Clerk slapuką `__session`. Lietuviški tekstai yra `texts.ts` (`authTexts`). Clerk langai (prisijungimas, laukiančiųjų sąrašas, naudotojo meniu ir profilis) lietuviški dėl `clerkLocalization.ts`, kuris perduodamas `clerkPlugin` faile `main.ts`: Clerk neturi `lt-LT`, todėl išversta tik tai, ką rodo šis egzempliorius, o kiti raktai rodomi angliškai. Jų išvaizda (tamsiai bordo kortelės, baltas tekstas ir mygtukas, Space Grotesk antraštės, `logo.svg`) aprašyta `clerkAppearance.ts`, kuris perduodamas ten pat. Tas pats logotipas, įkeltas į Clerk Dashboard (`logo.png`), rodomas el. laiškuose ir Account Portal. `clerkLocalization.test.ts` tikrina kiekvieną raktą ir vietos žymeklį (placeholder) pagal Clerk `enUS`; atnaujinus `@clerk/vue`, languose gali atsirasti naujų angliškų eilučių, kol jos nebus pridėtos. El. laiškai (kodai, laukiančiųjų sąrašas, kvietimai) yra Clerk šablonai, redaguojami Clerk Dashboard → Customization → Emails (mūsų lietuviški – kataloge `deploy/clerk-emails/`).
- **Viskam reikia sesijos:** kiekvienam `/api` maršrutui, išskyrus `GET /api/auth/me` ir `GET /api/auth/config`, ir WebSocket. Naujas maršrutas uždarytas savaime (`requireSession`, prijungtas faile `backend/src/app.ts`); užklausos naudotojas yra `sessionUser(res)`: vietinis `id`, `role` ir Clerk `sessionId`. Užklausa, kuri ką nors keičia, taip pat turi ateiti iš puslapio kilmės (origin) (`sameOrigin`). Naudojant `curl`, žetoną paimkite prisijungusio puslapio naršyklės konsolėje, `await Clerk.session.getToken()`, ir siųskite kaip `Authorization: Bearer <token>`; jis galioja minutę. Administratorius vietoj jo gali siųsti ilgai galiojantį Clerk API raktą (`ak_…`): `getIdentity` faile `clerk.ts` jam nesuteikia `sessionId`, o `resolveSessionUser` jį atmeta, jei savininkas nėra administratorius ([deploy.md](deploy.md#administratorių-api-raktai)).
- **Administratoriai** – tai paskyros, kurių patvirtinti adresai įrašyti `ADMIN_EMAILS`: backend paleidžiamas suteikia jiems vaidmenį ir atima jį iš visų kitų, taip pat suteikia, kai sąraše esantis adresas prisijungia pirmą kartą (norėdami išbandyti administratoriaus maršrutus vietoje, įrašykite ten savo Clerk kūrimo paskyros adresą ir paleiskite backend iš naujo). Maršrutai – `/api/admin/*` [api.md](api.md), kodas – `backend/src/auth/admin.ts`. Užblokavus paskyrą ir per `POST /api/admin/users/:id/sessions/end` atšaukiamos jos Clerk sesijos ir uždaromi jos tiesioginiai ryšiai; sesijų skaičiai taip pat gaunami iš Clerk. Kai Clerk neveikia arba užtrunka ilgiau nei 5 s, atšaukimas atsako `502 clerk_unavailable` (tiesioginiai ryšiai vis tiek uždaromi), o skaičius yra `null`. Kiekvienas veiksmas įrašomas į lentelę `admin_log` (migracijos 008, 009, 011), užrakintos sritys – į `canvas_locks` (011). Administratoriaus ekranų kol kas nėra.
- **Pauzę** (vienas pikselis vienam asmeniui per `PIXEL_COOLDOWN_SECONDS`, FR-8) serveris tikrina toje pačioje transakcijoje, kurioje išsaugo pikselį (`appendEvent` faile `db/src/db.ts`), skaičiuodamas nuo paskutinio naudotojo įvykio žurnale; `backend/src/cooldown.ts` nustato jos trukmę ir naudotojo būseną. Administratoriams pauzės nėra (FR-14). Kito būdo apeiti pauzę nėra. Pakartotinė pikselio užklausa, kurios atsakymas pasimetė, siunčia tą patį `requestId` ir vietoj `429` gauna pirmąjį pikselį (ta pati transakcija, migracijos 010 stulpelis `events.request_id`, [api.md](api.md) „Retries“).
- **Produkcinė aplinka** naudoja produkcinį Clerk egzempliorių (`pk_live_`/`sk_live_` faile `app.env`, [deploy/README.md](deploy.md)). Jo registracijos režimas – Open nuo 2026-12-18 (nuo paleidimo 2026-12-12 – Waitlist): užsiregistruoti gali bet kas, o drobė atsidaro su patvirtintu VU adresu. Waitlist režimu Clerk Dashboard patvirtintas asmuo gauna Clerk kvietimą, kaip ir skiltyje Users pakviestas asmuo. Kvietimo nuoroda veda į patį puslapį, o ne į Clerk Account Portal (kuris lieka angliškas): egzemplioriaus registracijos kelias yra `/sign-up` programos domene (Clerk Dashboard → Paths → Sign-up; egzemplioriaus konfigūracijos `paths.sign_up`), todėl Clerk nukreipia asmenį į `https://vu.place/sign-up?__clerk_ticket=…`. Kitos jo nuorodos – į prisijungimą, laukiančiųjų sąrašą ir po atsijungimo iš visų sesijų – veda į `/` (`paths.sign_in`, `paths.waitlist`, `paths.after_sign_out_all`, [deploy/README.md](deploy.md)). Backend ten taip pat pateikia puslapį (`app.ts`), o `App.vue` rodo `components/SignUpScreen.vue` – lietuvišką Clerk `<SignUp />`, kuris pats nuskaito kvietimo bilietą (ticket): adresas jau patvirtintas, todėl prašoma tik slaptažodžio. `/sign-up` be bilieto arba jau prisijungus tampa `/` (`signUpPage.ts`).
- **Taisyklės ir privatumo politika** (FR-26) yra atskiri puslapiai už programos ribų, kaip 404 puslapis: `frontend/public/terms.html` ir `privacy.html` (lietuviškai, išvaizda – `legal.css`). Juos adresais `/terms` ir `/privacy` be sesijos pateikia backend (`LEGAL_PAGES` faile `shared/src/legal.ts`, `app.ts`) ir Vite kūrimo serveris (`vite.config.ts`). Nuorodos į juos yra po prisijungimo kortele ir registracijos forma (`components/LegalLinks.vue`), paskyros meniu (`TopBar.vue`) ir Clerk langų apačioje (`termsPageUrl`, `privacyPageUrl` faile `clerkAppearance.ts`). Clerk registracijos forma prašo pažymėti sutikimą su abiem: Clerk Dashboard → Compliance → Legal (egzemplioriaus konfigūracijos `compliance.legal_consent`: `enabled`, `terms_of_service_url`, `privacy_policy_url`, pilni adresai: kūrimo egzemplioriuje `http://127.0.0.1:5173/terms`, produkcinėje aplinkoje `https://vu.place/terms`). Privatumo politika aprašo, ką šis kodas daro su asmens duomenimis: keiskite ją kartu su kodu (kas saugoma, žurnalai, tvarkytojai, kas lieka ištrynus paskyrą).
- **Clerk ištrintos paskyros** čia pažymimos (`users.deleted_at`, migracija 015; iš eilutės niekas neištrinama, o vėl užsiregistravus tuo adresu žymė panaikinama): per webhook `POST /api/webhooks/clerk`, kai nustatytas `CLERK_WEBHOOK_SIGNING_SECRET`, ir tikrinant per Clerk Backend API kiekvieno paleidimo metu (`backend/src/auth/clerk-deleted.ts`). Clerk negali pasiekti `localhost`, todėl vietoje vyksta tik patikra paleidžiant; testai webhook turinį pasirašo patys (`clerk-deleted.test.ts`).
- **Naudotojas 0** – sisteminis naudotojas pradinių duomenų scenarijams: jis neturi adreso ir Clerk paskyros, todėl niekas negali juo prisijungti.
- **Jokių adresų žurnaluose:** paskyrų kodas į žurnalus rašo tik naudotojų id.

### Be prieigos prie Clerk Dashboard

Clerk programos „VU/place“ raktus mato tik jos savininkas. Komandos nariui Dashboard nereikia, užtenka kūrimo egzemplioriaus slaptojo rakto:

1. Paprašykite savininko **kūrimo** egzemplioriaus `CLERK_SECRET_KEY` (`sk_test_…`). Jis perduodamas asmenine žinute arba per slaptažodžių tvarkyklę, niekada ne per git, užduotį (issue) ar grupės pokalbį.
2. Paruoškite aplinką kaip įprasta (`npm install`, `npm run setup`), tada įrašykite raktą į `.env`: `CLERK_SECRET_KEY=sk_test_…`. `CLERK_PUBLISHABLE_KEY` jau yra iš `.env.example`.
3. `npm run dev`, atidarykite `http://127.0.0.1:5173` ir užsiregistruokite savo `@vu.lt` adresu. Kūrimo egzempliorius priima bet ką (registracijos režimas „public“, kaip ir produkcinis nuo 2026-12-18), kodas ateina el. paštu. Norėdami išbandyti administratoriaus maršrutus, įrašykite tą adresą į `ADMIN_EMAILS` ir paleiskite backend iš naujo.

Kūrimo raktas pasiekia tik kūrimo egzempliorių: jo bandomąsias paskyras, o ne `vu.place` naudotojus. Vis dėlto tai pilnas to egzemplioriaus raktas, todėl kam nors palikus komandą savininkas jį pakeičia (Dashboard → API keys), o visi atnaujina `.env`. Savininkas taip pat gali pridėti komandos narį prie darbo srities Clerk Dashboard, tada šis raktus nusikopijuoja pats.

## Duomenų bazė

- **Migracijos:** `db/migrations/NNN_name.sql`, taisyklės – [db/migrations/README.md](../../../db/migrations/README.md). `npm run setup` pritaiko naujas.
- **Kas rašo:** kol backend veikia, jis yra vienintelis procesas, rašantis į duomenų bazę (ADR-0005). `db:seed:dev` vykdykite sustabdę backend; skaityti (eksportas, MCP) galima bet kada.
- **Peržiūra:** per MCP serverį (žr. toliau) arba `sqlite3 data/mifplace.db`.

### Kitas drobės dydis

Dydis saugomas lentelėje `canvas` (numatyta 128×128) ir nuskaitomas paleidžiant, todėl jį pakeitę paleiskite backend iš naujo ir perkraukite puslapį. Keiskite jį tik naujoje duomenų bazėje: pozicija yra `y * width + x`, todėl seni pikseliai pasislinktų.

```bash
export DB_PATH=./data/canvas-200x100.db
npm run db:setup:dev -w db
node -e "require('better-sqlite3')(process.env.DB_PATH).prepare('UPDATE canvas SET width = ?, height = ?').run(200, 100)"
npm run dev
```

`DB_PATH` iš apvalkalo turi pirmenybę prieš `.env`, todėl naująją duomenų bazę naudoja tik šis terminalas.

### Paveikslėlio įkėlimas

Kiekvienas PNG pikselis tampa naudotojo 0 įvykiu. Paveikslėlis nekonvertuojamas, todėl paruoškite jį paletės spalvomis:

1. `npm run db:palette:export -w tools -- palette.hex`
2. Pikselių grafikos redaktoriuje, pavyzdžiui, [Image-to-Pixel](https://tezumie.github.io/Image-to-Pixel/editor/), importuokite `palette.hex`, nustatykite drobės dydį, eksportuokite PNG masteliu 1.
3. `npm run db:seed:dev -w tools -- picture.png` (backend sustabdytas).

Paveikslėlis dedamas nuo viršutinio kairiojo kampo; už drobės ribų esanti dalis praleidžiama. Paletėje nesanti spalva sustabdo scenarijų dar prieš ką nors įrašant. Santykiniai failų vardai skaičiuojami nuo katalogo, kuriame įvesta komanda. Pakartotinai įkeliant piešiama ant viršaus; norint tuščios drobės, duomenų bazę reikia sukurti iš naujo.

### Demonstracinė istorija

Režimui „Istorija“ (MP-49) reikia žurnalo, kuris kinta laikui bėgant, o įkelto paveikslėlio visi pikseliai padėti tuo pačiu momentu. `db:seed:demo` sukuria atskirą duomenų bazę su tokiu žurnalu:

```bash
npm run db:seed:demo -w tools            # data/history-demo.db; -- --replace to make it again
DB_PATH=./data/history-demo.db npm run dev
```

Apie 27 000 naudotojo 0 pikselių nuo 09:00 prieš keturias dienas iki dešimties minučių iki scenarijaus paleidimo:

- **Paveikslėlis** piešiamas tokia tvarka: pirmą dieną Lietuvos vėliava ir dangus, saulė, tada kalnai, žolė ir MIF ženklas, medis ir širdis, paskutinę dieną – „2026“.
- **Tempas:** daug veiklos per pertraukas tarp paskaitų ir vakare, naktį beveik ramu.
- **Pavieniai pikseliai** bet kuria spalva užpiešiami maždaug per valandą.
- **Violetinis antpuolis** trečią vakarą uždengia pusę ženklo ir maždaug po trijų valandų atmušamas.

Visas žurnalas numatytuoju greičiu atkuriamas per maždaug 18 s. Be `--replace` scenarijus niekada neperrašo esamo failo, todėl negali per klaidą pakeisti `.env` nurodytos duomenų bazės. Paveikslėlis nupieštas 128 × 128 drobei ir migracijos 003 paletei (`tools/src/demo-history.ts`).

## MCP serveris

MCP serveris Claude Code, skirtas tik skaitymui. Jis skaito duomenų bazę per `@mifplace/db`, todėl jam nereikia veikiančio backend.

- **Paruošimas:** `npm run setup:mcp`, tada paleiskite Claude Code iš naujo arba vėl prijunkite serverį komanda `/mcp`. `DB_PATH` jis ima iš `.env`.
- **Įrankiai:** `canvas_size`, `palette`, `pixel_history` (vieno langelio įvykiai). **Išteklius:** `mifplace://schema` (SQL schema).
- **Nepasileidžia:** `.mcp.json` iš laikų prieš #52 rodo į `backend/data/`. Paleiskite `npm run setup:mcp -- --force`.

## Redaktorius

VS Code su plėtiniais Prettier (`esbenp.prettier-vscode`), ESLint (`dbaeumer.vscode-eslint`) ir Vue (`Vue.volar`). `.vscode/` juos rekomenduoja ir įjungia formatavimą su Prettier išsaugant failą.

## Pull request ir CI

`main` apsaugota: dirbkite atskiroje šakoje ir atidarykite pull request. CI kiekvienam pull request vykdo `npm run check`, kompiliavimą ir testus su padengimu, taip pat `npm audit`, CodeQL ir automatinę Claude kodo peržiūrą. Docker atvaizdas kompiliuojamas tik tada, kai pull request keičia Dockerfile arba priklausomybes (žr. [deploy/README.md](deploy.md)).

- **Padengimas** siunčiamas į [Codecov](https://codecov.io/gh/vu-mif-tldr/mifplace), po vieną žymą (flag) kiekvienai darbo sričiai. Komponentai ir ignoruojami įėjimo taškai aprašyti `codecov.yml`. Patikros yra informacinės ir sujungimo (merge) neblokuoja.
- **Testų rezultatai** (JUnit) siunčiami į Codecov Test Analytics, kur matyti nepavykę, nestabilūs ir lėti testai.
- **`package-lock.json` konfliktai:** žr. [troubleshooting.md](../../troubleshooting.md).

### Versijos

Kiekvienas sujungimas į `main` publikuoja atvaizdą `main` ir `sha-<commit>`, bet versijos nesukuria. Versija `X.Y.Z` išleidžiama rankiniu būdu: Actions → „Release“ → Run workflow šakoje `main`, pasirinkus **patch_x_y_Z** (Z didėja), **minor_x_Y_z** (Y didėja, Z grįžta į 0) arba **major_X_y_z** (X didėja, Y ir Z grįžta į 0), skaičiuojant nuo paskutinės žymos (tag). Išleidžiamas paskutinis `main` commit, kai jo „Docker image“ vykdymas sėkmingas.

Išleidimas to commit atvaizdui prideda Docker žymas `X.Y.Z` ir `X.Y` (be perkompiliavimo) ir sukuria git žymą `vX.Y.Z` su GitHub release, kuriame išvardyti pull request nuo ankstesnės versijos. Kode versija niekur nesaugoma: kiekvieno `package.json` `version` lieka `1.0.0`, o atvaizdas jos nežino. Atvaizdas žino tik savo commit (pirmuosius 7 maišos simbolius): tai `GET /health` laukas `commit` (ne Docker kompiliavime – `dev`).

## Daugiau informacijos

- [api.md](api.md): HTTP ir WebSocket sutartis.
- [load-test.md](load-test.md): apkrovos testas, jo rezultatai ir nustatytos ribos.
- Reikalavimai (FR, NFR): [Confluence](https://tldr-mif.atlassian.net/wiki/spaces/MP/pages/6193154).
- Architektūriniai sprendimai (ADR): [Confluence](https://tldr-mif.atlassian.net/wiki/spaces/MP/pages/9076737).
