# Eksploatavimas ir saugumas

VU/place veikia kaip vienas Docker konteineris vienoje virtualiojoje mašinoje (VM), už Caddy ir Cloudflare tarpinio serverio, o duomenys laikomi viename SQLite faile. Šis skyrius skirtas tam, kas sistemą prižiūri: kaip susijusios jos dalys, kokie yra nustatymai, kaip išleidžiama versija, grąžinama ankstesnė versija ir atkuriami duomenys, ką stebėti, kaip apsaugota paslauga ir ką ji saugo apie žmones. Komandos žingsnis po žingsnio pateiktos E priede [Diegimo instrukcija](../appendices/deploy.md).

## Produkcinė aplinka

Prieš pasiekdama programą, užklausa pereina tris grandis: Cloudflare, Caddy serveryje ir programos konteinerį, kuris drobę laiko atmintyje, o duomenis – SQLite.

```mermaid
%%{init: {"flowchart": {"rankSpacing": 30, "nodeSpacing": 18, "padding": 6}, "themeVariables": {"fontSize": "17px"}}}%%
flowchart LR
    U(["Naršyklė"]) -->|"HTTPS"| CF["Cloudflare<br/>tarpinis serveris"]
    CF -->|"HTTPS"| CA["Caddy<br/>serveryje"]
    CA --> APP["Konteineris<br/>app, 2 GiB"]
    APP --> VOL[("SQLite<br/>tome data")]
    APP -.->|"kopija"| BK["backups/<br/>serveryje"]
    U -->|"prisijungimas"| CL["Clerk"]
    APP <-->|"API, webhook"| CL
    GH["Container<br/>Registry"] -.->|"atsisiuntimas"| APP
```

| Dalis                 | Kas tai ir ką daro                                                                                                                                                                                                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domenas ir DNS        | `vu.place`, užregistruotas Spaceship; DNS – Cloudflare (nemokamas planas). `vu.place` ir `www` eina per Cloudflare tarpinį serverį; Clerk įrašai (`clerk`, `accounts`, `clkmail*`, DKIM) – tik DNS, kaip reikalauja Clerk                                                  |
| Cloudflare            | Užbaigia naršyklių TLS ryšį, filtruoja atakas, perduoda naudotojo adresą antraštėje `CF-Connecting-IP`, metus laiko puslapio paketo failus (`/assets`, MP-64). SSL režimas **Full (strict)**, mažiausia TLS versija 1.2, Browser Cache TTL „Respect Existing Headers“      |
| VM                    | netcup VPS, 4 vCPU (AMD EPYC-Genoa, KVM), 8 GB atminties, x86_64. Ugniasienė `ufw`: tik SSH, 80/tcp, 443/tcp ir 443/udp (HTTP/3)                                                                                                                                           |
| Caddy                 | Veikia serveryje kaip sisteminė paslauga ir aptarnauja ir kitas svetaines, todėl į `/etc/caddy/Caddyfile` tik pridedama. Pats gauna Let's Encrypt sertifikatus, pasitiki tik Cloudflare adresų intervalais, glaudina atsakymus (`zstd`, `gzip`), nustato saugumo antraštes |
| Programos konteineris | Atvaizdas `ghcr.io/vu-mif-tldr/mifplace`, vienas procesas: HTTP API, WebSocket `/api/ws` ir sukompiliuotas Vue puslapis. Publikuojamas tik adresu `127.0.0.1:3002`, todėl jo negalima pasiekti apeinant Caddy                                                              |
| Duomenys              | SQLite failas `/data/mifplace.db` vardiniame tome `data` (WAL režimas). Jis išlieka iš naujo sukūrus konteinerį ir atnaujinus atvaizdą                                                                                                                                     |
| Clerk                 | Registracija (laukiančiųjų sąrašas), prisijungimas, sesijos, visi el. laiškai. Programa per Clerk Backend API gauna patvirtintus adresus ir atšaukia sesijas; ištrynus paskyrą, Clerk iškviečia programos webhook                                                          |

**Konteineris apsaugotas** faile `deploy/compose.prod.yaml`: `read_only: true` (rašyti galima tik į `/data` ir atmintyje laikomą `/tmp`), `cap_drop: ALL`, `no-new-privileges`, naudotojas `node` vietoj root, `mem_limit: 2048m`, `restart: unless-stopped`, o žurnalai rotuojami po 3 failus po 10 MB. 2 GiB riba – tai apkrovos testo didžiausias atminties suvartojimas, 340 MiB, ir atsarga branduolio TCP buferiams lėtiems klientams; atminties nutekėjimas perkrauna konteinerį, užuot nustūmęs VM į swap.

**Vienas procesas, vienas failas.** Sistema sukurta kaip vienas Node procesas su drobe atmintyje (ADR-0005), todėl duomenų bazės failą gali naudoti tik vienas konteineris: niekada negalima paleisti dviejų tame pačiame tome. Todėl atnaujinant senas konteineris sustabdomas prieš paleidžiant naują, ir svetainė kelias sekundes neveikia.

## Konfigūracija

Visi nustatymai yra aplinkos kintamieji. Serveryje jie laikomi faile `/srv/mifplace-prod/app.env` (teisės `600`, ne git'e); kitų numatytąsias reikšmes nustato atvaizdas. Repozitorijos faile `.env.example` išvardyti visi nustatymai su numatytosiomis reikšmėmis ir paaiškinimais; ši lentelė juos tik įvardija. Slaptieji pažymėti; jų reikšmės yra tik `app.env` ir Clerk Dashboard.

| Nustatymas                   | Numatytoji reikšmė                  | Paskirtis                                                                                                              |
| ---------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| CLERK_PUBLISHABLE_KEY        | nėra                                | Produkcinės Clerk instancijos viešasis raktas (`pk_live_…`); neslaptas, jį gauna puslapis                              |
| CLERK_SECRET_KEY             | nėra                                | **Slaptas.** Clerk Backend API raktas (`sk_live_…`): patvirtinti adresai, sesijų skaičius, sesijų atšaukimas           |
| CLERK_WEBHOOK_SIGNING_SECRET | nėra                                | **Slaptas.** Juo pasirašomas `user.deleted` webhook (`whsec_…`). Nenustačius maršruto nėra                             |
| ALLOWED_EMAIL_DOMAINS        | `vu.lt`                             | Domenai, kurių patvirtinti adresai gali žaisti, įskaitant subdomenus; neteisinga reikšmė sustabdo paleidimą            |
| ADMIN_EMAILS                 | nėra                                | Administratorių adresai, atskirti kableliais; taikomi kiekvieno paleidimo metu, visi kiti netenka šios rolės           |
| PIXEL_COOLDOWN_SECONDS       | 60                                  | Pauzė tarp dviejų to paties žmogaus pikselių, nuo 0 iki 86 400 s; administratoriaus nustatyta reikšmė turi pirmenybę   |
| DB_PATH                      | privaloma                           | SQLite failas vietinėje failų sistemoje (WAL); atvaizde `/data/mifplace.db`                                            |
| PORT, HOST                   | 3000                                | Kur serveris klausosi; atvaizde `HOST` yra `0.0.0.0`                                                                   |
| TRUST_PROXY                  | nenustatyta                         | Kas gali nustatyti `X-Forwarded-For`; produkcinėje aplinkoje `uniquelocal` reiškia pasitikėjimą Caddy per Docker tiltą |
| CANVAS_SNAPSHOT_EVENTS       | 10 000                              | Po tiek įvykių drobė išsaugoma greitam paleidimui (MP-166); taip pat paleidžiant ir išjungiant                         |
| CANVAS_SNAPSHOT_SECONDS      | 300                                 | … arba po tiek sekundžių, jei kas nors pasikeitė                                                                       |
| WS_BATCH_MS                  | 100                                 | Per šį laiką išsaugoti pikseliai išsiunčiami viena žinute                                                              |
| WS_ONLINE_MS                 | 2000                                | Atidarytų puslapių skaičius siunčiamas ne dažniau kaip kas tiek                                                        |
| WS_IDLE_PING_MS              | 15 000                              | Tylus ryšys po šio laiko patikrinamas ping signalu …                                                                   |
| WS_PONG_TIMEOUT_MS           | 10 000                              | … ir nutraukiamas, jei per šį laiką negaunamas pong; tikrinama kas `WS_LIVENESS_CHECK_MS` (5000)                       |
| WS_MAX_CONNECTIONS           | 2000                                | Iš viso atvirų WebSocket ryšių; viršijus – `503`                                                                       |
| WS_MAX_CONNECTIONS_PER_USER  | 10                                  | Vieno žmogaus atvirų WebSocket ryšių, skaičiuojant visas korteles ir įrenginius; viršijus – `429`                      |
| WS_MAX_BUFFERED_BYTES        | 256 KiB                             | Klientas, turintis daugiau neišsiųstų baitų, atjungiamas ir jungiasi iš naujo                                          |
| WS_MAX_BUFFERED_TOTAL        | 64 MiB                              | Visų siuntimo eilių bendra atmintis; ją viršijus atjungiami labiausiai atsilikę klientai                               |
| WS_MAX_BACKLOG               | 10 000                              | Puslapis, atsilikęs daugiau įvykių, iš naujo įkelia drobės momentinę kopiją, užuot atsisiuntęs praleistus įvykius      |
| WS_ALLOWED_ORIGINS           | nėra                                | Kilmės (origin), leidžiamos be paties puslapio kilmės (tik kūrimui)                                                    |
| RATE_LIMIT_…                 | kiekvienam galiniam taškui atskirai | Užklausų per minutę, žr. [Užklausų ribos](#užklausų-ribos)                                                             |
| APP_COMMIT                   | `dev`                               | Commit, kurį rodo `GET /health`; nustatomas kuriant atvaizdą                                                           |
| MIFPLACE_TAG                 | `main`                              | Faile `.env` šalia `compose.yaml`, ne `app.env`: veikiančio atvaizdo žyma; versija ją užfiksuoja                       |

Pakeitimas faile `app.env` įsigalioja įvykdžius `sudo docker compose up -d`, kuri iš naujo sukuria konteinerį.

## Versijos, atnaujinimai ir grąžinimas

Serveris niekada nieko nekompiliuoja: atvaizdą sukuria CI, o serveris jį atsisiunčia. Versija – tai žyma ant atvaizdo, kuris jau veikė kaip `main`.

1. **Kūrimas.** Kiekvienas sujungimas į `main` paleidžia `docker.yml`, kuris sukuria atvaizdą platformai `linux/amd64` ir publikuoja jį su žymomis `main` ir `sha-<commit>` (7 simboliai).
2. **Versijos išleidimas.** Rankiniu būdu: GitHub → Actions → „Release“ → Run workflow šakoje `main`, pasirenkant `patch_x_y_Z`, `minor_x_Y_z` ar `major_X_y_z` (didžioji raidė rodo, kuri dalis didėja). `release.yml` prideda žymas `X.Y.Z` ir `X.Y` prie paskutinio `main` commit atvaizdo jo neperkurdamas ir sukuria git žymą `vX.Y.Z` su GitHub release, kuriame išvardyti sujungti pull request. Dabartinė versija – v0.5.0.
3. **Atnaujinimas.** Serveryje, kataloge `/srv/mifplace-prod`: duomenų bazė nukopijuojama SQLite online backup būdu (visada prieš versiją, kuri atneša migraciją), tada vykdoma `sudo docker compose pull` ir `sudo docker compose up -d`. Paleistas naujas konteineris pritaiko dar nepritaikytas migracijas. Tada `curl -s http://127.0.0.1:3002/health` rodo naują commit.
4. **Grąžinimas į ankstesnę versiją.** Faile `.env` užfiksuojama ankstesnė versija (`MIFPLACE_TAG=0.4.1`) ir vykdoma `sudo docker compose up -d`. Migracijos vyksta tik pirmyn: jei naujesnė versija jau pritaikė migraciją, senesnis atvaizdas atsisako pasileisti („Database schema version N is newer than the code supports“), ir pirmiausia reikia atkurti prieš atnaujinimą padarytą kopiją ([Atsarginės kopijos ir atkūrimas](#atsarginės-kopijos-ir-atkūrimas)).

Diegimas neautomatizuotas (MP-45, Won't fix: projektas baigiamas): 3 žingsnį atlieka žmogus, turintis `sudo` teises serveryje.

## Atsarginės kopijos ir atkūrimas

Duomenų bazė kopijuojama rankiniu būdu prieš kiekvieną atnaujinimą; reguliarių atsarginių kopijų nėra. Kasdienė atsarginė kopija (MP-73) kol kas neplanuojama, o jei atsiras, liks toje pačioje VM: ji padėtų po nepavykusio atnaujinimo ar klaidos, bet ne praradus VM. Kopija daroma programai veikiant, SQLite online backup būdu per `better-sqlite3` konteinerio viduje, todėl ji nuosekli net tada, kai rašomi pikseliai. Ji įrašoma į `/srv/mifplace-prod/backups/pre-update-<time>.db`, toje pačioje VM.

**Atkūrimas**: sustabdyti konteinerį, ištrinti `-wal` ir `-shm` failus šalia duomenų bazės tome, nukopijuoti atsarginę kopiją ant `mifplace.db` (į esamą failą, kad išliktų jo savininkas), paleisti konteinerį. Komandos pateiktos diegimo instrukcijoje. Atkurta kopija senesnė už tai, ką jau matė puslapiai; po jos ėję įvykių identifikatoriai bus išduoti iš naujo. Kiekvienas puslapis saugo savo paskutinio įvykio id ir laiko žymą, todėl pastebi neatitikimą, gauna `reset` ir iš naujo įkelia drobės momentinę kopiją (ADR-0003).

**Atsarginė kopija turi apimti** vienintelį failą: įvykių žurnalą (kiekvieną kada nors padėtą pikselį), paskyras, administratoriaus veiksmų žurnalą, užraktus ir nustatymus. Jame išsaugotą drobę galima išmesti: kitas paleidimas ją atkurs iš žurnalo.

Taigi įvykių žurnalas, o kartu ir visa drobės istorija, yra vienoje vietoje. Tai pagrindinė paslaugos rizika ir priežastis, kodėl NFR-5 neįvykdytas.

## Būsenos patikra, žurnalai ir stebėsena

`GET /health` parodo, ar atsako programa ir jos duomenų bazė, ir keletą pigių skaičių apie procesą. Jam netaikoma užklausų riba ir nereikia sesijos.

```json
{
  "status": "ok",
  "warnings": [],
  "commit": "f31f091",
  "DB": { "status": "ok", "latencyMs": "0.02" },
  "WS": {
    "open": 0,
    "buffered": 0,
    "bufferedMemory": 0,
    "slowDropped": 0,
    "overBudgetDropped": 0,
    "terminated": 0
  },
  "uptimeSeconds": 86400,
  "memory": { "rssMb": 180, "limitMb": 2048 },
  "eventLoop": { "p99Ms": 3.4 },
  "disk": { "freeMb": 31500 },
  "canvas": { "unsavedEvents": 120, "saveFailing": false }
}
```

`status` yra `ok` su HTTP `200`, `degraded` taip pat su `200`, kai serveris veikia, bet `warnings` kažką nurodo (mažai vietos diske, atmintis prie konteinerio ribos, lėtas įvykių ciklas, nepavykęs drobės išsaugojimas ar pikselio įrašymas), arba `down` su `503`, kai nepavyksta užklausa į duomenų bazę. Perspėjimų ribos ir visi laukai aprašyti [API priede](../appendices/api.md#būsena-get-health). Netikėtai mažas `uptimeSeconds` rodo perkrovimą. Administratoriui `GET /api/admin/health` rodo tą patį su detalėmis: pilnus atminties ir disko skaičius, duomenų bazės ir WAL dydžius, kada išsaugota drobė ir paskutinių klaidų pranešimus. `WS` rodo atvirų WebSocket ryšių skaičių, jiems eilėje laukiančius baitus ir jų užimamą atmintį, taip pat kiek klientų atjungta dėl per didelio lėtumo, viršyto atminties biudžeto ar negauto pong. Atvaizdo `HEALTHCHECK` jį kviečia kas 30 s; rezultatą rodo `sudo docker compose ps`. Docker perkrauna konteinerį, kai procesas baigiasi (`restart: unless-stopped`), bet ne tada, kai jis tik pažymėtas kaip neveikiantis tinkamai (unhealthy).

**Žurnalai** rašomi į standartinę išvestį, juos saugo Docker, daugiausia 3 × 10 MB: `sudo docker compose logs -f`. Naudingiausios eilutės:

| Eilutė prasideda                                                | Reiškia                                                                                                                                                                                    |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Database:`, `Canvas loaded up to event …`, `Server running at` | Paleidimas: schemos versija, kaip atkurta drobė ir per kiek ms                                                                                                                             |
| `Accounts: Clerk (vu.lt)`, `Clerk webhook:`, `Clerk accounts`   | Leidžiami domenai, ar įjungtas webhook, paleidžiant rastos Clerk ištrintos paskyros                                                                                                        |
| `Administrators:`, `Pixel cooldown:`, `Locked areas:`           | Iš `ADMIN_EMAILS` sinchronizuoti administratoriai, galiojanti pauzė, galiojantys užraktai                                                                                                  |
| `Refused 429 …`, `Refused 413 …`, `Refused 423 …`               | Viršyta užklausų riba, per didelis užklausos turinys, pikselis užrakintoje srityje: riba ir klientas (naudotojo id arba IP), ne dažniau kaip kartą per minutę kiekvienam klientui ir ribai |
| `Admin 3 blocked user 42` ir panašios                           | Kiekvienas administratoriaus veiksmas, taip pat įrašomas į lentelę `admin_log`                                                                                                             |
| `… failed:`                                                     | Netikėta klaida su steko pėdsaku (stack trace); klientas gavo `500` be detalių                                                                                                             |

Caddy nerašo `vu.place` prieigos žurnalo (svetainės bloke nėra `log` direktyvos); paties Caddy pranešimai matomi per `sudo journalctl -u caddy`.

**Stebėsena.** Be būsenos patikros ir žurnalų, perspėjimų nėra: niekam nepranešama, kai svetainė nustoja veikti. Išorinė `https://vu.place/health` patikra kas kelias minutes su perspėjimu komandai suplanuota kaip MP-169. Iki tol Cloudflare valdymo skydelis rodo srautą ir užklausas, kurias jis užblokavo ar papildomai patikrino (Security → Events).

## Saugumas

Kiekvienas sluoksnis atmeta, ką gali, dar prieš tai pamatant kitam: Cloudflare filtruoja atakas, Caddy kliento adresu laiko tik tą, kurį perduoda Cloudflare, o programa tikrina kiekvienos užklausos sesiją, kilmę, ribas ir dydį.

### Visur HTTPS

Naršyklės su Cloudflare bendrauja per HTTPS, o Cloudflare su Caddy – per HTTPS, tikrindamas sertifikatą (**Full (strict)**); Caddy sertifikatus išduoda Let's Encrypt. Caddy pats peradresuoja HTTP į HTTPS, išskyrus sertifikato išdavimo patikrinimą (challenge). Kiekviename atsakyme yra:

- `Strict-Transport-Security: max-age=31536000` (naršyklės metus naudoja tik HTTPS);
- `X-Content-Type-Options: nosniff`;
- `Referrer-Policy: strict-origin-when-cross-origin`;
- `Content-Security-Policy: frame-ancestors 'none'` (puslapio negalima įterpti į rėmelį, todėl drobei negresia clickjacking).

Programos prievadas klausosi tik adresu `127.0.0.1`: Docker apeina `ufw`, todėl visose sąsajose publikuotas prievadas būtų pasiekiamas be TLS ir be Cloudflare.

### Prisijungimas ir kas gali žaisti

Slaptažodžių nesaugome. Paskyras tvarko Clerk: registraciją per Clerk laukiančiųjų sąrašą (kiekvieną žmogų administratorius patvirtina Clerk Dashboard), prisijungimą slaptažodžiu ar el. pašto kodu, sesijas ir visus el. laiškus. Visiems `/api` maršrutams, išskyrus `/health`, `/api/auth/me`, `/api/auth/config` ir webhook, reikia galiojančios Clerk sesijos; Clerk tarpinė programinė įranga (middleware) sesijos žetono parašą tikrina vietoje. Maršrutai pagal nutylėjimą uždari: vėliau pridėtam maršrutui sesijos reikia be jokio papildomo nurodymo.

Be Clerk, programa reikalauja:

- **patvirtinto** adreso domene iš `ALLOWED_EMAIL_DOMAINS` (`vu.lt` ir jo subdomenai, pvz., `mif.stud.vu.lt`), be `+` simbolio, kad viena pašto dėžutė negalėtų sukurti daug paskyrų;
- kad paskyra nebūtų **užblokuota**: užblokuotos paskyros užklausos atmetamos visada, kad ir kokias Clerk sesijas ji turėtų, o jos WebSocket ryšiai iškart uždaromi.

**Rolės.** Jų yra dvi: `user` ir `admin`. Administratoriai – tai būtent tos patvirtintos paskyros, kurių adresai yra `ADMIN_EMAILS`; rolė skaitoma iš duomenų bazės per kiekvieną užklausą, todėl atimta rolė iškart nustoja galioti. Tik administratoriai gali naudoti `/api/admin` (blokuoti ir atblokuoti paskyras, baigti jų sesijas, nustatyti pauzę, užrakinti ir atkurti sritis); kiekvienas veiksmas įrašomas į `admin_log`.

### Kilmės (Origin) patikra

Užklausa, kuri ką nors keičia, turi ateiti iš mūsų pačių puslapio. Kiekvienai užklausai, išskyrus `GET` ir `HEAD`, ir kiekvienam WebSocket ryšio atnaujinimui (upgrade) serveris palygina antraštę `Origin` su serverio adresu (host); svetima kilmė gauna `403 forbidden_origin`. Naršyklė su tokiomis užklausomis visada siunčia `Origin`, o kitos svetainės puslapis jos suklastoti negali, todėl kita svetainė negali pasinaudoti prisijungusio lankytojo sesija (CSRF). Vienintelė išimtis – Clerk webhook: jį pasirašo Clerk (Svix parašas, ne senesnis kaip 5 minučių), o serveris parašą patikrina prieš skaitydamas užklausos turinį.

### Užklausų ribos

Kiekvienas galinis taškas turi savo ribą per minutę; ją viršijus atsakymas yra `429`. Užklausa su patvirtinta sesija skaičiuojama jos naudotojui, be jos – IP adresui (MP-167), todėl auditorija už vieno universiteto adreso neribojama kaip vienas klientas. Ribos tik sustabdo skriptą, kuris užverčia API užklausomis; 60 s pauzė tarp pikselių yra žaidimo taisyklė ir tikrinama atskirai.

| Galinis taškas                                          | Nustatymas (`RATE_LIMIT_…`)                         | Skaičiuojama pagal | Numatytoji riba per minutę |
| ------------------------------------------------------- | --------------------------------------------------- | ------------------ | -------------------------: |
| `POST /api/pixels`                                      | `PIXELS_PER_USER_PER_MINUTE`                        | naudotoją          |                         60 |
| `POST /api/pixels` be sesijos                           | `PIXELS_PER_MINUTE`                                 | IP                 |                        300 |
| `GET /api/canvas`                                       | `CANVAS_PER_MINUTE`                                 | naudotoją          |                         20 |
| `GET /api/events` (apklausa kaip atsarginis būdas)      | `EVENTS_PER_MINUTE`                                 | naudotoją          |                         60 |
| `GET /api/history` (režimas „Istorija“)                 | `HISTORY_PER_MINUTE`                                | naudotoją          |                         60 |
| `GET /api/palette`, `/api/canvas/size`, `/api/cooldown` | `PALETTE_…`, `CANVAS_SIZE_…`, `COOLDOWN_PER_MINUTE` | naudotoją          |                     po 120 |
| `GET /api/auth/me`                                      | `AUTH_PER_USER_PER_MINUTE`                          | naudotoją          |                        120 |
| `GET /api/auth/config`, `/me` be sesijos                | `AUTH_PER_MINUTE`                                   | IP                 |                       2400 |
| `/api/admin/*`, kartu                                   | `ADMIN_PER_MINUTE`                                  | naudotoją          |                        120 |
| Visi sesijos reikalaujantys `/api` maršrutai, kartu     | `SESSION_PER_USER_PER_MINUTE`                       | naudotoją          |                        600 |
| Tas pats be patvirtintos sesijos                        | `SESSION_PER_MINUTE`                                | IP                 |                        600 |
| `POST /api/webhooks/clerk`                              | `WEBHOOK_PER_MINUTE`                                | IP                 |                         60 |
| Puslapis, jo failai, 404 puslapis                       | `OTHER_PER_MINUTE`                                  | IP                 |                     20 000 |

`GET /health` riba netaikoma. WebSocket vietoj to riboja `WS_MAX_CONNECTIONS` (2000) ir `WS_MAX_CONNECTIONS_PER_USER` (10). IPv6 adresas skaičiuojamas pagal jo /56 prefiksą, todėl pakeitus adreso pabaigą skaičiavimas iš naujo nepradedamas. Numatytosios reikšmės yra `backend/src/rate-limits.ts`; `rate-limit.test.ts` tikrina, kad 1000 prisijungusių naudotojų už vieno adreso per vieną minutę gali atidaryti puslapį ir padėti pikselį, o vienas skriptas vis tiek atmetamas.

### Užklausų dydžio ribos

Užklausa, didesnė, nei leidžia jos maršrutas, atmetama dar neperskaičius jos iki galo, todėl klientas negali priversti serverio laikyti didelio turinio atmintyje (`backend/src/request-limits.ts`):

| Kas                                     |   Riba | Atsakymas ją viršijus    |
| --------------------------------------- | -----: | ------------------------ |
| `POST /api/pixels` JSON turinys         |  1 KiB | `413`                    |
| `/api/admin/*` JSON turinys             |  4 KiB | `413`                    |
| `POST /api/webhooks/clerk` JSON turinys | 64 KiB | `413`                    |
| Užklausos eilutė ir antraštės kartu     |  8 KiB | `431` (Node, be turinio) |
| Kliento WebSocket žinutė                |  1 KiB | ryšys uždaromas, `1009`  |

Turinys, kuris nėra galiojantis JSON, gauna `400`, kita nei UTF-8 koduotė – `415`. Netikėta klaida grąžinama kaip `500` su bendru pranešimu; steko pėdsakas patenka tik į žurnalą.

### Slaptieji duomenys

Produkcinės aplinkos paslaptys yra Clerk slaptasis raktas ir webhook pasirašymo paslaptis. Jos yra tik Clerk Dashboard ir serverio faile `app.env` (savininkas root, teisės `600`); jų nėra nei git'e, nei atvaizde, nei CI. Atvaizdas viešas ir neturi nieko slapto. CI kūrimui nereikia jokių mūsų paslapčių: atvaizdus jis įkelia su GitHub integruotu žetonu, o padengimo duomenis į Codecov siunčia naudodamas GitHub OIDC tapatybę. Automatinė kodo peržiūra naudoja vieną repozitorijos paslaptį – savo Claude Code žetoną. Vietiniam kūrimui naudojama atskira Clerk kūrimo instancija; jos slaptasis raktas duodamas paprašius ir niekada neįtraukiamas į commit (žr. [Kūrėjo vadovas](../appendices/development.md)).

### Priklausomybės ir kodo skenavimas

- `npm audit --audit-level=high` vykdomas CI per kiekvieną pull request ir nepavyksta radus žinomą didelio ar kritinio lygio pažeidžiamumą.
- Repozitorijai įjungti Dependabot perspėjimai: GitHub praneša apie pažeidžiamą priklausomybę.
- CodeQL skenuoja kodą per kiekvieną pull request, kiekvieną push į `main` ir kas savaitę.
- Atvaizdas paremtas `node:24-bookworm-slim` (Node versija iš `.nvmrc`). Rankiniu būdu perkūrus atvaizdą (Actions → „Docker image“ → Run workflow), paimamas pataisytas bazinis atvaizdas be kodo pakeitimų.
- `package-lock.json` užfiksuoja kiekvieną versiją; CI ir atvaizdas priklausomybes diegia su `npm ci`.

Dependabot saugumo atnaujinimai (automatiniai pull request) ir GitHub paslapčių skenavimas (secret scanning) išjungti.

## Privatumas

VU/place apie žmogų saugo tik tiek, kiek reikia žaidimui: adresą, kad būtų žinoma, kas gali žaisti, ir id prie kiekvieno pikselio, kad būtų galima taikyti pauzę ir atitaisyti vandalizmo padarinius. Niekas kitas nemato, kas padėjo pikselį.

**Ką saugo mūsų duomenų bazė** (pagal `db/migrations/`):

| Lentelė      | Asmens duomenys                                                                                                                                                                                                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| users        | Patvirtintas el. pašto adresas ir kada jis patvirtintas, Clerk naudotojo id, rolė, kada sukurta paskyra, blokavimas su laiku ir priežastimi, kada ištrinta Clerk paskyra (`deleted_at`). `password_hash` liko nuo ankstesnio prisijungimo slaptažodžiu (Argon2id maiša, niekada ne pats slaptažodis); per Clerk sukurtos paskyros jo neturi |
| events       | Kiekvienas pikselis: naudotojo id, langelis, spalva, laikas ir atsitiktinis užklausos id, sugeneruotas puslapio                                                                                                                                                                                                                             |
| admin_log    | Kuris administratorius ką padarė kuriam naudotojo id, kada, ir blokavimo priežastis                                                                                                                                                                                                                                                         |
| canvas_locks | Kuris administratorius užrakino ir atrakino sritį                                                                                                                                                                                                                                                                                           |

Nesaugomi jokie vardai, IP adresai ar įrenginių duomenys. Pačią paskyrą saugo Clerk: adresus, prisijungimo būdus, sesijas ir laukiančiųjų sąrašą. Cloudflare ir Caddy mato lankytojų IP adresus perdavimo metu.

**Pikselio autorystė niekada neskelbiama (NFR-11).** Joks API atsakymas, WebSocket žinutė ar puslapis nerodo, kas padėjo pikselį: drobės momentinėje kopijoje yra spalvos, tiesioginio atnaujinimo žinutėje – `[eventId, position, colorId]`. Pikselio naudotojo id yra tik duomenų bazėje – pauzei ir administratoriams: atkūrimo bandomasis vykdymas išvardija paskyras, kurios keitė sritį, kad administratorius galėtų užblokuoti vandalą.

**Žurnaluose nėra el. pašto adresų.** Žurnalo eilutė naudotoją įvardija vietiniu id (`user 42`) arba Clerk id; atmesta užklausa be sesijos įvardijama IP adresu. Užklausų turinys niekada nerašomas į žurnalą. Docker saugo daugiausia 30 MB žurnalų, paskui ištrina seniausius.

**Paskyros ištrynimas.** Žmogus ištrina savo paskyrą Clerk profilyje (arba tai padaro administratorius Clerk Dashboard). Tada Clerk iškviečia `POST /api/webhooks/clerk`, o programa nustato `users.deleted_at` ir uždaro to žmogaus tiesioginius ryšius. Jei webhook buvo praleistas, programa tokias paskyras randa kito paleidimo metu, paklausdama Clerk, kurie jos naudotojai dar egzistuoja. Vietinė eilutė paliekama tokia, kokia yra, su adresu ir pikseliais: pikseliai yra bendro paveikslo ir jo istorijos dalis, o blokavimas turi galioti ir tada, jei tuo pačiu adresu užsiregistruojama iš naujo. Iš naujo užsiregistravęs tuo pačiu adresu, žmogus grįžta į tą pačią paskyrą.

**BDAR (GDPR).** Privatumo politika (https://vu.place/privacy, FR-26) nurodo, kad ištrintos paskyros adresas, Clerk ID ir blokavimas saugomi metus po ištrynimo arba iki projekto pabaigos, jei ji ateina anksčiau (teisėtas interesas), paskui ištrinami, o pikseliai lieka be ryšio su žmogumi. Ji taip pat nurodo, kad baigiant projektą ištrinama duomenų bazė (paskyros su adresais, Clerk ID ir blokavimais, pikselių istorija su autoriais, `admin_log`), visos jos atsarginės kopijos serveryje ir Clerk programa su visomis paskyromis. Duomenų valdytojas – Dmitrij Kosmakov, kontaktas privacy@vu.place. Ištrynimo po metų, taip pat senesnių nei metai atsarginių kopijų ištrynimo, kode nėra ir nebus (MP-171, Won't fix): projektas bus uždarytas 2027 m. pradžioje, per vieną–tris mėnesius, todėl nė viena ištrinta paskyra ir nė viena kopija metų nesulauks. Iki uždarymo prašymai ištrinti žmogaus duomenis tvarkomi rankiniu būdu. Politikos teksto teisininkas neperžiūrėjo: MP-168 uždaryta be šios peržiūros. Pažymėtina, kad žmogus negali paprasčiausiai pradėti iš naujo kitu adresu: studentas turi tik vieną `@vu.lt` adresą, todėl užsiregistravus iš naujo visada grįžtama į senąją paskyrą, kartu su blokavimu.

## Veiksmai incidento metu

### Svetainė neveikia

1. `curl -sI https://vu.place` iš išorės. Cloudflare klaidos puslapis parodo, kur problema: **521** – Caddy atmetė ryšį, **522** – VM neatsakė, **525/526** – nepavyko TLS tarp Cloudflare ir Caddy, **502** – Caddy nepasiekė programos.
2. Serveryje `cd /srv/mifplace-prod`, tada `curl -s http://127.0.0.1:3002/health`. `"DB":{"status":"down"}` rodo į tomą ar diską (`df -h`). `degraded` su `disk_low` ar `writes_failing` taip pat rodo į diską; klaidos pranešimą parodo `GET /api/admin/health` arba `sudo docker compose logs app | grep "Insert failed"`.
3. `sudo docker compose ps` ir `sudo docker compose logs --tail 100 app`. Nuolat persikraunantis konteineris žurnalo pabaigoje parodo priežastį, pavyzdžiui, migracijos klaidą ar neteisingą `ALLOWED_EMAIL_DOMAINS`.
4. `sudo systemctl status caddy` ir `sudo journalctl -u caddy -n 50` – Caddy ir jo sertifikatams patikrinti.
5. Jei kaltas paskutinis atnaujinimas, grąžinti ankstesnę versiją ([Versijos, atnaujinimai ir grąžinimas](#versijos-atnaujinimai-ir-grąžinimas)). Kitu atveju `sudo docker compose up -d` vėl paleidžia konteinerį.
6. Niekada nevykdyti `sudo docker compose down -v`: ši komanda ištrina produkcinę duomenų bazę.

### Piktnaudžiavimas ar vandalizmas

1. Rasti paskyrą: `sudo docker compose logs app | grep Refused` parodo, kas atsitrenkia į ribas ar užrakintą sritį; `GET /api/admin/users?query=` randa paskyrą pagal adresą.
2. Ją užblokuoti: `POST /api/admin/users/:id/block` su priežastimi. Blokavimas galioja iškart ir uždaro paskyros ryšius.
3. Apsaugoti sritį: `POST /api/admin/locks` su stačiakampiu; kol užraktas nenuimtas, ten pikselius gali dėti tik administratoriai.
4. Ją sutvarkyti: `POST /api/admin/restore` grąžina iki 4096 langelių sritį į būseną, kokia ji buvo tam tikru momentu, naujais įvykiais žurnale.
5. Užplūdus naujų paskyrų bangai, laikinai padidinti pauzę: `POST /api/admin/cooldown`.
6. Užplūdus užklausoms iš daugelio adresų, gali padėti Cloudflare režimas **Under Attack**, bet jis taip pat tikrina ir Clerk webhook: pirmiausia reikia pridėti `/api/webhooks/clerk` praleidimo taisyklę (žr. diegimo instrukcijos skyrių „Clerk webhook“).

Kiekvienas iš šių kreipinių paaiškintas skyriuje [Administratoriaus vadovas](admin-guide.md).

### Clerk sutrikimas

Clerk būseną galima patikrinti adresu <https://status.clerk.com>. Kol Clerk neveikia:

- niekas negali prisijungti ar užsiregistruoti, o pirmą kartą besijungiantis žmogus negali gauti vietinės paskyros (programa negali sužinoti patvirtinto adreso);
- prisijungusių puslapių sesijos žetonai tikrinami be Clerk, bet jie trumpalaikiai ir puslapis juos atnaujina per Clerk, todėl žetonui pasibaigus puslapiai grįžta į prisijungimo ekraną;
- blokavimas toliau galioja; sesijų atšaukimas atsako `502 clerk_unavailable`, o vėliau pakartojus `sessions/end` atšaukimas užbaigiamas;
- programa pasileidžia, net jei negali paklausti Clerk apie ištrintas paskyras; tai nurodoma žurnale.

Drobei, įvykių žurnalui ir viskam, kas jau išsaugota, tai neturi įtakos. Mūsų pusėje nieko daryti nereikia; Clerk vėl pradėjus veikti, žmonės prisijungia iš naujo.
