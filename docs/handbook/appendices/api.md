# API aprašas

**Paskirtis:** susitarti dėl HTTP ir WebSocket formatų, kad frontend ir backend būtų galima kurti nepriklausomai.

## 1. HTTP galiniai taškai

**Užklausų ribos.** Kiekvienas galinis taškas turi savo ribą, skaičiuojamą atskirai; ją viršijus atsakoma `429` su įprastu turiniu `{"success":false,"error":"..."}`, be `code` (`POST /api/pixels` [pauzės](#pauzė) atsakymas `429` jį turi). Ribos nustatomos `.env` faile (`RATE_LIMIT_*`, žr. [`.env.example`](../../../.env.example)).

**Kam skaičiuojama.** Užklausa su patvirtinta Clerk sesija skaičiuojama jos naudotojui, užklausa be sesijos — kliento IP adresui (MP-167). Universiteto Wi-Fi visą auditoriją pastato už vieno adreso, todėl prisijungusiųjų užklausos niekada neribojamos pagal IP: 1000 studentų už vieno adreso gali atidaryti puslapį ir kiekvienas padėti po pikselį per minutę. Ribos pagal IP paliktos ten, kur niekas nežinomas: užklausoms be sesijos (vienas botas ar scenarijus) ir puslapiui su jo failais bei `GET /api/auth/config`, kuriuos naršyklė parsisiunčia prieš prisijungdama; šios ribos pritaikytos auditorijai. Naudotojas, kuris keičia adresus, išlaiko savo skaičių.

| Galinis taškas                           | Nustatymas                               | Skaičiuojama pagal          | Numatytoji |
| ---------------------------------------- | ---------------------------------------- | --------------------------- | ---------- |
| `GET /api/palette`                       | `RATE_LIMIT_PALETTE_PER_MINUTE`          | naudotoją (be sesijos — IP) | 120/min    |
| `GET /api/canvas/size`                   | `RATE_LIMIT_CANVAS_SIZE_PER_MINUTE`      | naudotoją (be sesijos — IP) | 120/min    |
| `GET /api/canvas`                        | `RATE_LIMIT_CANVAS_PER_MINUTE`           | naudotoją (be sesijos — IP) | 20/min     |
| `GET /api/cooldown`                      | `RATE_LIMIT_COOLDOWN_PER_MINUTE`         | naudotoją                   | 120/min    |
| `GET /api/events`                        | `RATE_LIMIT_EVENTS_PER_MINUTE`           | naudotoją (be sesijos — IP) | 60/min     |
| `GET /api/history`                       | `RATE_LIMIT_HISTORY_PER_MINUTE`          | naudotoją (be sesijos — IP) | 60/min     |
| `POST /api/pixels`                       | `RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE`  | naudotoją                   | 60/min     |
| `POST /api/pixels` be sesijos            | `RATE_LIMIT_PIXELS_PER_MINUTE`           | IP                          | 300/min    |
| `/api/admin/*` (visi kartu)              | `RATE_LIMIT_ADMIN_PER_MINUTE`            | naudotoją                   | 120/min    |
| Visi `/api` maršrutai su sesija, kartu   | `RATE_LIMIT_SESSION_PER_USER_PER_MINUTE` | naudotoją                   | 600/min    |
| Tas pats be patvirtintos sesijos         | `RATE_LIMIT_SESSION_PER_MINUTE`          | IP                          | 600/min    |
| `GET /api/auth/me`                       | `RATE_LIMIT_AUTH_PER_USER_PER_MINUTE`    | naudotoją                   | 120/min    |
| `GET /api/auth/config`, `/me` be sesijos | `RATE_LIMIT_AUTH_PER_MINUTE`             | IP, kiekvienam atskirai     | 2400/min   |
| `POST /api/webhooks/clerk`               | `RATE_LIMIT_WEBHOOK_PER_MINUTE`          | IP                          | 60/min     |
| Puslapis, jo failai, 404 puslapis        | `RATE_LIMIT_OTHER_PER_MINUTE`            | IP                          | 20 000/min |

Maršrutai, kuriems reikia sesijos (žr. „Sesijos“ toliau), skaičiuojami kartu dar prieš tikrinant sesiją, todėl kiekviena užklausa suskaičiuojama prieš tai, kai patikra į ją atsako: pagal naudotoją, kai užklausa turi patvirtintą Clerk sesiją (taip pat tokią, kurią patikra paskui atmeta, pvz., užblokuotos paskyros), pagal IP, kai sesijos neturi. Be sesijos į jas atsakoma `401`, kol pasiekiama `RATE_LIMIT_SESSION_PER_MINUTE`, paskui — `429`. Lentelės „be sesijos — IP“ svarbu tik serveryje be paskyrų (testuose). Pirmą kartą atidarant puslapį parsisiunčiama iki maždaug 18 failų, todėl `RATE_LIMIT_OTHER_PER_MINUTE` leidžia maždaug tūkstančiui naršyklių už vieno adreso atidaryti jį per tą pačią minutę. `GET /health` ribos neturi. WebSocket `/api/ws` vietoj to ribojamas `WS_MAX_CONNECTIONS` ir `WS_MAX_CONNECTIONS_PER_USER`.

Šios ribos tik sustabdo API užtvindantį scenarijų. Nė viena jų nėra pauzė tarp dviejų pikselių: tai žaidimo taisyklė, į kurią atsako pats `POST /api/pixels`; riba naudotojui skaičiuoja kiekvieną užklausą, taip pat ir pauzės atmestas, ir lieka gerokai virš to, ką leidžia pauzė.

**Dydžio ribos.** JSON turinys, didesnis, nei priima maršrutas, atmetamas su `413` dar neperskaičius jo iki galo (žr. „Neperskaitomas turinys“ toliau): 1 KiB `POST /api/pixels`, 4 KiB `/api/admin/*`, 64 KiB `POST /api/webhooks/clerk`. Užklausos eilutė ir antraštės kartu gali užimti 8 KiB; viršijus Node atsako `431` be turinio. Kliento WebSocket pranešimas gali būti iki 1 KiB (klientai jų nesiunčia; viršijus ryšys uždaromas su `1009`).

**Atmestos užklausos registruojamos serverio žurnale**, po vieną eilutę užklausai: `Refused 429 POST /api/pixels: RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE, user 42`. Joje nurodoma būsena, metodas, kelias be užklausos parametrų (query string), riba (jos nustatymas, `body limit 1024 bytes` arba `webhook signature`) ir klientas: naudotojo id po sesijos patikros (`user 42`), Clerk naudotojo id prieš ją (`clerk user_2abc`, ribos, skaičiuojamos prieš patikrą), kitaip — IP. Niekada ne el. pašto adresas ir ne turinys. Kad nuolat siunčiantis klientas neužpildytų žurnalo, vienas klientas pagal vieną ribą registruojamas ne dažniau kaip kartą per minutę.

**Sesijos.** Kiekvienam `/api` maršrutui reikia asmens, kuriam leidžiama naudotis drobe, Clerk sesijos ([Paskyros](#paskyros-apiauth)): Clerk žetono kaip `Authorization: Bearer <token>`, kurį siunčia puslapis, arba Clerk slapuko `__session`, kurį naršyklė siunčia pati. Išimtys — `GET /api/auth/me`, `GET /api/auth/config` ir [`POST /api/webhooks/clerk`](#clerk-webhook-post-apiwebhooksclerk), kurį vietoj to pasirašo Clerk; `GET /health` taip pat viešas. Vėliau pridėtas maršrutas savaime yra uždaras.

| Būsena | Turinys                                                                      | Atvejis                                                                                                           |
| ------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `401`  | `{"success":false,"code":"unauthenticated","error":"Not signed in."}`        | Nėra Clerk sesijos: ji neatsiųsta, baigė galioti arba buvo atšaukta                                               |
| `403`  | `{"success":false,"code":"banned","error":"This account is blocked."}`       | Prisijungęs, bet atmestas: taip pat `email_not_verified`, `email_not_allowed` (žr. [Paskyros](#paskyros-apiauth)) |
| `403`  | `{"success":false,"code":"forbidden_origin","error":"This request must..."}` | Ne `GET` užklausa iš kitos svetainės puslapio                                                                     |

`401` atsakoma prieš suskaičiuojant maršruto ribą pagal IP. Gavęs jį, puslapis rodo prisijungimo ekranus, o gavęs `403` iš `GET /api/auth/me` — atmetimo ekraną. `POST /api/pixels` išsaugo pikselį su sesijos naudotoju (FR-19).

**Neperskaitomas turinys.** Kiekvienas maršrutas, priimantis JSON turinį (`POST /api/pixels`, `/api/admin/*`), ir čia atsako įprastu klaidos turiniu, niekada HTML puslapiu; `/api/admin/*` prideda kodą `invalid_request`. Niekieno nenumatyta klaida yra `500` su `"error":"Internal server error"` (kodas `internal` po `/api/auth/*` ir `/api/admin/*`); išsami informacija patenka tik į serverio žurnalą.

| Būsena | `error`                  | Atvejis                                                   |
| ------ | ------------------------ | --------------------------------------------------------- |
| `400`  | `Malformed JSON body`    | `Content-Type: application/json`, bet ne galiojantis JSON |
| `413`  | `Request body too large` | Turinys didesnis, nei priima maršrutas (žr. aukščiau)     |
| `415`  | `Unsupported charset`    | `Content-Type` nurodytas `charset`, kuris nėra `utf-*`    |

### `GET /api/palette`

Frontend paletės prašo **vieną kartą, pirmą kartą įkeliant puslapį**. Paletę jis laiko vietoje ir įprastų pikselių atnaujinimų metu iš naujo jos neparsisiunčia. Ją vėl gali parsisiųsti perkrovus puslapį arba aiškiai inicializavus viską iš naujo.

**200 OK** — galimos spalvos:

```json
[
  { "id": 1, "color": "#000000" },
  { "id": 5, "color": "#FFFFFF" },
  { "id": 12, "color": "#FF0000" }
]
```

`id` yra spalvos identifikatorius, o `color` — eilutė `#RRGGBB`. ID gali eiti ne iš eilės. **Bet koks neigiamas spalvos ID reiškia nenudažytą pikselį ir negali būti priskirtas paletės spalvai**. Klientai negali naudoti masyvo indeksų kaip spalvų ID.

**Klaida:** `500 Internal Server Error`, jei paletės gauti nepavyksta:

```json
{ "success": false, "error": "Internal server error" }
```

### `GET /api/canvas/size`

Drobės dydis serveriui veikiant nesikeičia. Backend jį nuskaito iš duomenų bazės vieną kartą paleidimo metu ir pateikia iš atminties. Frontend jo prašo **vieną kartą, pirmą kartą įkeliant puslapį**, kartu su palete, ir laiko vietoje. Po `reset` jo iš naujo neprašoma; perkrovus puslapį arba aiškiai inicializavus viską iš naujo, jį galima parsisiųsti vėl.

**200 OK** — drobės matmenys:

```json
{ "width": 3, "height": 2 }
```

Langelis adresuojamas jo pozicija `pos = y * width + x`, skaičiuojant nuo viršutinio kairiojo kampo; galiojančios pozicijos: `0 <= pos < width * height`.

**Klaida:** `500 Internal Server Error`, jei dydžio gauti nepavyksta:

```json
{ "success": false, "error": "Internal server error" }
```

### `GET /api/canvas`

Frontend **visos drobės momentinės kopijos prašo vieną kartą, pirmą kartą įkeliant puslapį**, kartu su palete ir drobės dydžiu. Įprastiems atnaujinimams jis šio galinio taško **neapklausia**. Vėlesni pikselių pakeitimai ateina per WebSocket. Visos momentinės kopijos vėl prašoma po `reset` arba aiškiai inicializavus viską iš naujo.

**200 OK** — dabartinė drobės momentinė kopija:

```json
{
  "pixels": [5, 12, -1, -2, 5, -3],
  "eventId": 102,
  "timestamp": 1760000000000
}
```

- Momentinėje kopijoje **nėra** drobės matmenų: frontend juos jau turi iš `GET /api/canvas/size`.
- `pixels`: **plokščias spalvų ID masyvas**. Masyvo indeksas yra pikselio `pos`; masyvo ilgis lygiai `width * height` (matmenys iš `GET /api/canvas/size`).
- Bet kokia neigiama reikšmė (`colorId < 0`) reiškia nenudažytą pikselį, piešiamą drobės fono spalva. Paletės spalvų ID turi būti neneigiami; `0` yra galiojantis spalvos ID.
- `eventId`, `timestamp`: nurodo **paskutinį įvykį, įtrauktą į šią momentinę kopiją**. `timestamp` yra Unix laiko žymė milisekundėmis. Kai įvykių žurnalas tuščias, abu lygūs `0`.

Momentinė kopija ir jos `eventId`/`timestamp` turi atitikti **tą patį įvykių istorijos tašką**. Frontend neturi praleisti atnaujinimų tarp HTTP momentinės kopijos ir WebSocket prenumeratos.

**Klaida:** `500 Internal Server Error`, jei drobės momentinės kopijos įkelti nepavyksta:

```json
{ "success": false, "error": "Internal server error" }
```

Serveris negali grąžinti dalinės momentinės kopijos su `200 OK`.

**Glaudinimas.** Serveris laiko momentinę kopiją jau serializuotą ir suglaudintą gzip, kol kitas įvykis ją pakeičia (MP-165), todėl 2000 vienu metu įkeliamų puslapių nekuria ir neglaudina kiekvienas tos pačios drobės. Klientas, priimantis gzip (bet kuri naršyklė), gauna ją su `Content-Encoding: gzip`, bet kuris kitas — gryną JSON; abu su `Vary: Accept-Encoding`. Caddy suglaudintą atsakymą perduoda tokį, koks jis yra, o glaudina tik gryną.

### `POST /api/pixels`

Frontend apskaičiuoja `pos` pagal drobės plotį, gautą iš `GET /api/canvas/size`. Jis siunčia **`pos`, o ne `x` ir `y`**. `colorIndex` yra paletės `id`, o ne jos indeksas paletės masyve.

**Užklausa:** `Content-Type: application/json`

```json
{ "pos": 4, "colorIndex": 12, "requestId": "3b241101-e2bb-4255-8caf-4136c566a962" }
```

Backend tikrina, ar `pos` yra sveikasis skaičius intervale `0 <= pos < width * height` ir ar `colorIndex` yra sveikasis skaičius, atitinkantis esamą paletės ID. Serveris negali pasitikėti kliento skaičiavimais jų nepatikrinęs. `requestId` neprivalomas, žr. [Pakartotinės užklausos](#pakartotinės-užklausos-requestid).

**201 Created:** įvykio id ir [pauzė](#pauzė), kuri prasideda nuo šio pikselio.

```json
{
  "success": true,
  "eventId": 103,
  "cooldownMs": 60000,
  "nextPlacementAt": 1760000060000,
  "retryAfterMs": 60000
}
```

**Klaidų atsakymai:**

| Būsena | Atvejis                                                 | JSON atsakymas                                                                              |
| ------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `400`  | Netinkamas turinys, trūksta lauko arba jo tipas netinka | `{"success":false,"error":"colorIndex: Invalid input: expected number, received string"}`   |
| `400`  | Turinys nėra galiojantis JSON                           | `{"success":false,"error":"Malformed JSON body"}`                                           |
| `413`  | Turinys didesnis nei 1 KiB                              | `{"success":false,"error":"Request body too large"}`                                        |
| `400`  | Pozicija už drobės ribų                                 | `{"success":false,"error":"pos: pos must be less than 16384 (canvas 128x128)"}`             |
| `400`  | Sveikasis skaičius, kuris nėra paletės ID               | `{"success":false,"error":"Color not in palette"}`                                          |
| `422`  | `requestId` jau naudotas kitam pikseliui                | `{"success":false,"code":"request_id_reused","error":"This requestId was already used..."}` |
| `423`  | Langelis yra [užrakintoje srityje](#užrakintos-sritys)  | `{"success":false,"code":"locked","error":"An administrator locked this area: ...",...}`    |
| `429`  | Naudotojo pauzė dar nesibaigė                           | `{"success":false,"code":"cooldown","error":"Wait 45 s before placing another pixel.",...}` |
| `429`  | Pasiekta riba pagal IP arba naudotoją (be `code`)       | `{"success":false,"error":"Too many pixel submissions, please try again later."}`           |
| `500`  | Nepavyko įrašyti į duomenų bazę                         | `{"success":false,"error":"Insert failed"}`                                                 |

Turinys tikrinamas užklausos schema iš `@mifplace/shared` (`PlacePixelRequestSchema`, paskui pozicijos patikra `positionSchema`). Šios patikros `400` pateikia schemos pranešimą viena eilute, `field: message`, kelias problemas sujungdamas `; ` (`zodErrorMessage`). Tiksli formuluotė ateina iš schemos ir gali keistis kartu su ja; klientai ją rodo, bet neanalizuoja. `Color not in palette` ir `Insert failed` yra fiksuotos backend eilutės.

### Pakartotinės užklausos: `requestId`

Kai atsakymas į `POST /api/pixels` prarandamas (nutrūko tinklas, `5xx`, serveris buvo paleistas iš naujo), klientas negali žinoti, ar pikselis buvo padėtas. Jis siunčia užklausą dar kartą, su tuo pačiu `requestId` (MP-71, NFR-4):

- **`requestId`:** eilutė, kurią klientas sukuria vienam padėjimui, 16–64 raidės, skaitmenys, `-` arba `_` (`RequestIdSchema` iš `@mifplace/shared`); puslapis siunčia `crypto.randomUUID()`. Jis dedamas į turinį, o ne į antraštę, pvz., `Idempotency-Key`: užklausos schema jį tikrina kartu su kitais laukais, ir klientas negali atsiųsti id be turinio, kuriam jis priklauso. Neprivalomas: be jo kiekviena užklausa yra naujas pikselis, kaip senesniems puslapiams ir `curl`. Netinkamas formatas yra `400`, kaip ir bet kurio kito lauko.
- **Pakartojimas** (naudotojas jau turi pikselį su šiuo `requestId`, tuo pačiu `pos` ir `colorIndex`): `201` su pirmojo pikselio `eventId` ir dabartine [pauzės](#pauzė) būsena, skaičiuojama nuo to pikselio. Niekas neišsaugoma, pauzė netikrinama (pakartojimas ir yra tas pikselis, kuris ją pradėjo) ir niekas vėl nesiunčiama per [WebSocket](#2-websocket--apiws). Tai galioja ir po serverio paleidimo iš naujo, be jokio laiko apribojimo: id saugomas kartu su įvykiu žurnale (`events.request_id`, migracija 010), o unikalus indeksas ant `(user_id, request_id)` leidžia duomenų bazei atmesti antrą pikselį su tuo pačiu id. Skirtingų naudotojų id nesusikerta.
- **Tas pats `requestId` su kitu `pos` ar `colorIndex`:** `422` su `code` `request_id_reused`, niekas neišsaugoma. Naujam pikseliui reikia naujo id.
- **Puslapis** (`placePixel` faile `frontend/src/api.ts`) kartoja užklausą, kai atsakymas neateina arba atsakymas yra `5xx`: du kartus, po 0,5 s ir 1,5 s, visada su tuo pačiu `requestId`. `4xx` jis niekada nekartoja: `400`, `401`, `423` ar `429` nuo pakartotinio prašymo nepasikeis.
- **Užraktas, pridėtas po pirmosios užklausos,** jos pakartojimo neatmeta: pikselis buvo padėtas prieš užraktą, ir pakartojimas atsako juo.

### Pauzė

Vienas asmuo per vieną pauzę padeda vieną pikselį (FR-8). Serveris tai tikrina kiekvienam `POST /api/pixels` toje pačioje duomenų bazės transakcijoje, kuri išsaugo pikselį, todėl keli skirtukai, lygiagrečios užklausos ar API kviečiantis scenarijus negali padėti dviejų (NFR-8). Pauzė skaičiuojama nuo paskutinio naudotojo pikselio įvykių žurnale. Administratoriams pauzės nėra (FR-14).

- **Trukmė:** `PIXEL_COOLDOWN_SECONDS` (numatytoji `60`; `0` pauzę išjungia), kol administratorius nustato kitą su `POST /api/admin/cooldown` ([Administratoriai](#administratoriai-apiadmin)). Ta reikšmė išsaugoma ir galioja nuo kito pikselio, taip pat po paleidimo iš naujo. Pikselis lyginamas su trukme, galiojančia jo padėjimo metu: sutrumpinta pauzė laukiantį naudotoją atlaisvina iš karto.
- **Būsena** pateikiama kiekviename atsakyme apie padėjimą, tie patys trys laukai (`CooldownStateSchema` iš `@mifplace/shared`):

| Laukas            | Reikšmė                                                                                                                     |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `cooldownMs`      | Šio naudotojo dabartinė trukmė ms (eigos juostai); `0` administratoriui arba kai pauzė išjungta                             |
| `nextPlacementAt` | Kada bus priimtas kitas pikselis, Unix ms pagal serverio laikrodį; `null`, kai jį galima padėti dabar                       |
| `retryAfterMs`    | Tas pats kaip laukimo trukmė nuo atsakymo momento, kad klientas su netikslu laikrodžiu galėtų skaičiuoti atgal; `0` — dabar |

**Atmesta:** `429` su antrašte `Retry-After` (sveikos sekundės, suapvalinta į didesnę pusę) ir, be įprasto turinio, `code` `cooldown` bei būsena. Niekas neišsaugoma. Ribos pagal IP ir naudotoją taip pat atsako `429`, bet be `code`: būtent `code` juos atskiria.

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

`error` yra angliškas, skirtas kūrėjams; puslapis savo tekstą sudaro iš `retryAfterMs`.

**`GET /api/cooldown`:** prisijungusio naudotojo būsena, skirta ką tik atsidariusiam puslapiui (po perkrovimo, naujame skirtuke). Reikia sesijos; `200`:

```json
{ "success": true, "cooldownMs": 60000, "nextPlacementAt": 1760000060000, "retryAfterMs": 44500 }
```

**Puslapis** (`frontend/src/useCooldown.ts`) skaičiuoja `retryAfterMs` atgal pagal `performance.now()` ir, kol pauzė tęsiasi, pikselių nededa. Būseną jis ima iš kiekvieno atsakymo į pikselį (`201` ir pauzės `429`) ir klausia `GET /api/cooldown`, kai atsidaro, kai skirtukas vėl tampa matomas ir kai atsistato tiesioginis ryšys. Tai daugiausia kelios užklausos per minutę.

### Istorija: `GET /api/history`

Puslapio režimas „Istorija“ atkuria drobę iš įvykių žurnalo (FR-20, MP-49). Jis skaito žurnalą šiuo maršrutu, dalimis nuo pradžios, ir pats jį atkuria; serveris žurnalą tik skaito (MP-111). Puslapis laiko tai, ką perskaitė, taip pat tarp apsilankymų (IndexedDB), todėl vėl atidarius režimą prašoma tik vėliau atsiradusių įvykių.

```text
GET /api/history?afterEventId=0&afterTimestamp=0
```

Abu parametrai privalomi ir sudaro kontrolinį tašką, kaip ir [`/api/ws`](#prisijungimas-ir-tęsimas): `0`/`0` yra žurnalo pradžia, bet kuris kitas — žurnalo įvykis su jo laiku. Atsakyme yra daugiausia 50 000 įvykių po kontrolinio taško, žurnalo tvarka (pagal id, kaip serveris jį atkuria):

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

- **Stulpeliai vietoj įrašų.** Įvykis `i` nudažo langelį `positions[i]` (kaip `toPosition`) paletės spalva `colorIds[i]`. Visi trys masyvai visada vienodo ilgio. Administratoriaus atkūrimai yra tokie pat įvykiai kaip ir kiti, todėl jie čia irgi yra.
- **Laikai kaip žingsniai.** Įvykio `i` laikas lygus įvykio `i - 1` laikui plius `timeDeltas[i]`; prieš pirmąjį įvykį eina užklausos kontrolinis taškas (`afterTimestamp`), todėl pirmoje dalyje pirmasis žingsnis yra pirmojo pikselio Unix laikas milisekundėmis. Žingsnis gali būti neigiamas: žurnalas surikiuotas pagal id, o atgal pasukęs serverio laikrodis pikseliui suteikia ankstesnį laiką nei prieš jį buvusiam.
- **`eventId`, `timestamp`:** paskutinis dalies įvykis, kitos užklausos kontrolinis taškas; jei dalis tuščia — pačios užklausos kontrolinis taškas. **`lastEventId`:** naujausias žurnalo įvykis tuo metu, kai dalis buvo skaitoma, eigos juostai. Istorijoje yra daugiau, kol `eventId` už jį mažesnis.
- **Jokių vardų.** Istorija nesako, kas padėjo pikselį (NFR-11); naudotojų joje nėra.
- **`409`** su `{"success":false,"code":"history_changed","error":"..."}`: žurnale nėra įvykio su kontrolinio taško id ir laiku. Buvo atkurta atsarginė kopija ir id išduoti iš naujo ([ADR-0003](https://tldr-mif.atlassian.net/wiki/spaces/MP/pages/17727489)), todėl iki šiol perskaitytos dalys gali nebūti šio žurnalo dalimis: reikia pradėti iš naujo nuo `0`/`0`.
- **`400`** su įprastu klaidos turiniu, kai trūksta parametro arba jis nėra neneigiamas sveikasis skaičius.

**Podėlis.** Pilna dalis yra uždara žurnalo atkarpa, o žurnalas tik auga (ADR-0001), todėl ji pateikiama su `Cache-Control: private, max-age=3600`: puslapis, per valandą vėl atidarantis režimą „Istorija“, serverio vėl neklausia. Paskutinė dalis, kuri nepilna ir auga su kiekvienu pikseliu, pateikiama su `no-store`, kaip ir klaidos. Per tą valandą atkurta atsarginė kopija gali palikti išsaugotą dalį, kuri nebeatitinka žurnalo; tada po jos einanti dalis gauna `409`.

**Dydis ir laikas.** Išmatuota žurnale su 1 000 000 įvykių (apkrovos testo pradiniai duomenys, su atsitiktiniais tarpais tarp pikselių): 20 dalių, kiekviena perskaitoma ir užkoduojama vidutiniškai per 6 ms (daugiausia per 10 ms), iš viso 11,3 MB JSON, 4,4 MB tokio, kokį suglaudintą siunčia Caddy. Kaip ir kiekvienam `/api` maršrutui, reikia sesijos.

**Puslapyje.** Laikrodžio mygtukas šalia pikselio dėjimo mygtuko atidaro režimą toje pačioje drobėje, su tuo pačiu priartinimu ir tempimu; juosta po ja tampa grotuvu (`components/HistoryDock.vue`, aritmetika — `timelapse.ts`). Jis groja žurnalą id tvarka, nuo drobės tokios, kokia ji buvo ties „Nuo“, iki drobės ties „Iki“ (pagal nutylėjimą visas žurnalas, abu laikai — sveikomis minutėmis, vietos laiku). Greitis — kiek žurnalo parodo viena grojimo sekundė, nuo minutės iki paros; puslapis parenka lėčiausią greitį, kuriuo laikotarpis sugrojamas per minutę ar greičiau. Pertrauka žurnale (naktis) grojama ne ilgiau kaip sekundę. Groti ir sustabdyti galima mygtuku arba tarpo klavišu, bet kurį momentą parinkti — slankikliu. Tuo metu nieko padėti negalima, o tiesioginiai pikseliai piešiami nematomai, be išryškėjimo efektų, švieselių ir veiklos juostos; „Grįžti į gyvą drobę“ arba Escape vėl parodo gyvą drobę. Kiekvienas kadras piešiamas kaip vienas vaizdas (`drawCells` faile `canvas.ts`). Su tais pačiais 1 000 000 įvykių puslapis 20 dalių perskaito ir išanalizuoja maždaug per 25 ms neskaičiuojant tinklo, laiko jas tipizuotuose masyvuose po 16 baitų įvykiui (26 MB su vieta, į kurią masyvai auga), o ilgiausias grojimo kadras užtrunka mažiau nei 0,5 ms; grįžimas atgal slankikliu atkuria drobę nuo tuščios per 2 ms (Node 24, M serijos Mac).

**Kopija naršyklėje** (`historyCache.ts`). Perskaitytas žurnalas taip pat laikomas IndexedDB, todėl po perkrovimo ar kito apsilankymo metu puslapis jį skaito iš ten ir serverio klausia tik nuo savo kontrolinio taško. Milijono įvykių 4,4 MB tada parsisiunčiami vieną kartą, o ne per kiekvieną apsilankymą.

- **Saugojimas:** blokai po 50 000 įvykių ir meta įrašas su ilgiu ir kontroliniu tašku. Pilnas blokas niekada nesikeičia, todėl išsaugant rašomas tik paskutinis blokas, naujieji ir meta įrašas, vienoje transakcijoje.
- **Nepavykęs išsaugojimas:** transakcija atšaukiama visa, todėl kopija išlaiko tai, ką turėjo, o kitas išsaugojimas vėl rašo tą pačią pabaigą, ne visą kopiją.
- **Prašymas išsaugoti:** po pirmojo išsaugojimo puslapis prašo naršyklės išlaikyti svetainės duomenis (`navigator.storage.persist()`), kad pritrūkus vietos diske jie nebūtų išvalyti. Chrome ir Safari sprendžia patys, Firefox klausia naudotojo; neigiamas atsakymas nieko daugiau nekeičia.
- **Kodėl kopija negali nepastebimai skirtis nuo žurnalo:** žurnalas tik auga, o atkurta atsarginė kopija id išduoda iš naujo. Jei kopijos kontrolinis taškas (id ir laikas) yra žurnale, kopija yra jo pradžia. Kitaip serveris atsako `409`, puslapis perskaito žurnalą nuo pradžios ir pakeičia visą kopiją.
- **Tai tik podėlis:** be IndexedDB, privačiame lange, kai diskas pilnas arba kai naršyklė išvalė svetainės duomenis (Safari po 7 dienų be apsilankymo), puslapis skaito žurnalą iš serverio, kaip ir be kopijos.
- **Nieko asmeniško nesaugoma:** žurnale nėra naudotojų, ir jis vienodas visiems prisijungusiems.

### Paskyros: `/api/auth/*`

Paskyras tvarko Clerk: registraciją (produkcinėje aplinkoje atvira nuo 2026-12-18; lemia Clerk egzemplioriaus registracijos režimas), prisijungimą, slaptažodžius ir el. pašto kodus, sesijas ir visus el. laiškus. Serveris neturi jiems skirtų maršrutų. Savo duomenų bazėje (`users`) jis laiko po vieną eilutę kiekvienam asmeniui — pikseliams, vaidmeniui ir blokavimui — ir atsako į du maršrutus:

| Maršrutas              | Sėkmė                                                                      |
| ---------------------- | -------------------------------------------------------------------------- |
| `GET /api/auth/me`     | `200` su `user`: kas prisijungęs ir gali naudotis drobe                    |
| `GET /api/auth/config` | `200` su `publishableKey`: Clerk viešasis raktas puslapiui, sukurtam be jo |

```json
{ "success": true, "user": { "email": "jonas@mif.stud.vu.lt", "role": "user" } }
```

`role` yra `user` arba `admin`. Schemos yra `@mifplace/shared` (`auth.ts`). Abu maršrutai atsako su `Cache-Control: no-store`.

**Taisyklės**

- **Kas gali naudotis drobe:** Clerk paskyra su patvirtintu adresu `ALLOWED_EMAIL_DOMAINS` domene ar jo subdomenuose (pagal nutylėjimą `vu.lt`), ir ne tokiu, kuriame prieš `@` yra `+` (toks adresas pasiekia tą pačią pašto dėžutę, todėl vienas asmuo galėtų turėti daug paskyrų). Paskyra gali turėti ir kitų adresų: serveris ima pirmąjį patvirtintą leidžiamą adresą, pirmiausia — pagrindinį. Adresų kraštuose pašalinami tarpai, raidės paverčiamos mažosiomis.
- **Vietinė paskyra** sukuriama per pirmąją asmens užklausą, su patvirtintais adresais, kuriuos serveris gauna iš Clerk Backend API. Ankstesnio prisijungimo slaptažodžiu paskyra su tuo pačiu adresu vietoj to susiejama su Clerk paskyra, todėl jos pikseliai lieka jos.
- **Vaidmenys:** `user` arba `admin` patvirtintoms paskyroms, kurių adresai yra `ADMIN_EMAILS`. Serveris sąrašą pritaiko kiekvieną kartą paleidžiamas ir kai toks adresas prisijungia pirmą kartą; iš sąrašo išbrauktas adresas vaidmenį praranda kitą kartą paleidus serverį.
- **Užblokuotas paskyras** (`POST /api/admin/users/:id/block`) atmeta kiekvienas maršrutas, nesvarbu, ar yra Clerk sesija.
- **API raktai** skirti administratoriams, `curl` ir Bruno užklausoms: paskyros [Clerk API raktas](https://clerk.com/docs/guides/development/machine-auth/api-keys), siunčiamas kaip `Authorization: Bearer ak_…`, kiekviename `/api` maršrute veikia kaip jo savininko sesija ir nesibaigia po minutės. Kito žmogaus arba vaidmenį praradusio administratoriaus raktui atsakoma `403 forbidden`. WebSocket priima tik sesijas. Serveris raktą tikrina Clerk per kiekvieną užklausą, todėl atšauktas raktas nustoja veikti iš karto; `sessions/end` raktų neatšaukia. Kaip raktą sukurti ir atšaukti: [diegimo aprašas](deploy.md#administratorių-api-raktai).
- **Paskyros ištrynimas** vyksta Clerk: asmuo ją ištrina savo Clerk profilyje arba administratorius — Clerk Dashboard. Clerk apie tai praneša serveriui per [webhook](#clerk-webhook-post-apiwebhooksclerk), o serveris pažymi vietinę paskyrą kaip ištrintą (`deletedAt`) ir uždaro jos tiesioginius ryšius. Niekas joje neištrinama: adresas, ryšys su Clerk naudotoju, vaidmuo, blokavimas ir pikseliai lieka. Iš naujo užsiregistravęs Clerk su tuo pačiu adresu, asmuo grįžta į šią paskyrą, vėl aktyvią, su savo pikseliais ir su blokavimu, jei toks yra. Ištrynimas, kurio webhook neatėjo (serveris neveikė, galinis taškas nebuvo sukonfigūruotas), aptinkamas kitą kartą paleidus serverį: serveris klausia Clerk, kurie iš su juo susietų naudotojų dar egzistuoja, ir likusius pažymi taip pat.
- **Tik ta pati svetainė:** ne `GET` užklausa su kitos svetainės `Origin` antrašte atmetama (`403 forbidden_origin`). Paties puslapio pagrindinis kompiuteris (host) leidžiamas, `WS_ALLOWED_ORIGINS` prideda kitų.

**Klaidos** turi įprastą turinį ir `code`, pagal kurį puslapis gali parinkti savo tekstą. Tokius pačius atsakymus pateikia kiekvienas maršrutas, kuriam reikia sesijos:

```json
{
  "success": false,
  "code": "email_not_allowed",
  "error": "A verified vu.lt email address (without \"+\") is required."
}
```

| Būsena | `code`               | Atvejis                                                                   |
| ------ | -------------------- | ------------------------------------------------------------------------- |
| `401`  | `unauthenticated`    | Nėra Clerk sesijos arba ji baigė galioti ar buvo atšaukta                 |
| `403`  | `email_not_verified` | Prisijungta prie Clerk, bet paskyra neturi patvirtinto adreso             |
| `403`  | `email_not_allowed`  | Joks patvirtintas adresas neleidžiamas: kitas domenas arba adresas su `+` |
| `403`  | `banned`             | Paskyra užblokuota                                                        |
| `429`  | nėra                 | Pasiekta riba pagal IP (žr. užklausų ribas aukščiau)                      |
| `503`  | `internal`           | `config`: serveris neturi `CLERK_PUBLISHABLE_KEY`                         |
| `500`  | `internal`           | Visa kita, pvz., Clerk Backend API klaida pirmojo prisijungimo metu       |

### Clerk webhook: `POST /api/webhooks/clerk`

Clerk jį kviečia, kai naudotojas ištrinamas (įvykis `user.deleted`), kad serveris galėtų pažymėti tą paskyrą kaip ištrintą (žr. „Paskyros ištrynimas“ aukščiau). Jam nereikia nei sesijos, nei tos pačios svetainės `Origin`: užklausą pasirašo Clerk (Svix antraštės `svix-id`, `svix-timestamp`, `svix-signature`) galinio taško paslaptimi `CLERK_WEBHOOK_SIGNING_SECRET`. Be šio nustatymo maršruto nėra (jis atsako kaip bet kuris `/api` maršrutas be sesijos, `401`), ir serveris tai praneša žurnale paleidimo metu. Sukonfigūravimas Clerk Dashboard: [deploy/README.md](deploy.md#pirmasis-diegimas).

| Būsena | Turinys                                                                  | Atvejis                                                                                                          |
| ------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `200`  | `{"success":true}`                                                       | `user.deleted`: paskyra pažymėta kaip ištrinta, arba tokiam Clerk naudotojui paskyros nėra, arba ji jau pažymėta |
| `200`  | `{"success":true}`                                                       | Bet koks kitas įvykis: nieko nevyksta                                                                            |
| `400`  | `{"success":false,"error":"Invalid webhook signature"}`                  | Parašo nėra, jis neteisingas arba senesnis nei 5 minutės                                                         |
| `400`  | `{"success":false,"error":"user.deleted without a user id"}`             | Pasirašytas `user.deleted` be `data.id`                                                                          |
| `413`  | `{"success":false,"error":"Request body too large"}`                     | Turinys didesnis nei 64 KiB                                                                                      |
| `429`  | `{"success":false,"error":"Too many requests, please try again later."}` | `RATE_LIMIT_WEBHOOK_PER_MINUTE`                                                                                  |
| `500`  | `{"success":false,"error":"Internal server error"}`                      | Duomenų bazės klaida                                                                                             |

Po bet kokio atsakymo, kuris nėra `2xx`, Clerk vėliau siunčia įvykį dar kartą, todėl po `500` ar atmesto parašo (neteisinga paslaptis `app.env`) įvykis, ištaisius klaidą, neprarandamas. Parašas apima tikslius turinio baitus, todėl serveris jį tikrina prieš analizuodamas JSON. Žurnale kiekvienam įvykiui įrašoma viena eilutė su vietiniu naudotojo id, niekada su adresu: `Clerk webhook: user 42 was deleted in Clerk, the account is marked deleted`.

### Būsena: `GET /health`

Viešas, be sesijos ir be užklausų ribos: Docker `HEALTHCHECK` (kas 30 s), apkrovos testui ir išorinei stebėsenai. Todėl jis skaito tik tai, kas pigu (skaitiklius atmintyje, proceso atmintį, kelis `stat` kvietimus, `SELECT 1`), niekada nekreipia į Clerk ir nerodo nei klaidų pranešimų, nei failų vardų, nei nustatymų; jie yra [`GET /api/admin/health`](#būsena-administratoriams-get-apiadminhealth). Atsakymas niekada nesaugomas podėlyje (`Cache-Control: no-store`) ir baigiasi naujos eilutės simboliu, todėl po `curl -s` komandinės eilutės raginimas prasideda atskiroje eilutėje (taip pat ir `GET /api/admin/health`).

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

| `status`   | HTTP  | Atvejis                                                              |
| ---------- | ----- | -------------------------------------------------------------------- |
| `ok`       | `200` | Viskas gerai                                                         |
| `degraded` | `200` | Serveris veikia, bet tai, kas nurodyta `warnings`, reikia patikrinti |
| `down`     | `503` | `SELECT 1` nepavyko: duomenų bazė neatsako (`DB.status` yra `down`)  |

`degraded` sąmoningai yra `200`: Docker konteinerį laiko veikiančiu tinkamai ir neperkrauna, o išorinė stebėsena mato būseną ir priežastį. `warnings` pateikiami šia tvarka:

| Perspėjimas           | Kada                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `disk_low`            | Duomenų bazės diske laisva mažiau nei 1 GiB. Diskui prisipildžius SQLite atmeta kiekvieną pikselį, nors `SELECT 1` dar atsako |
| `memory_high`         | Rezidentinė atmintis viršija 80 % konteinerio ribos (`mem_limit`); pasiekus ribą konteineris nutraukiamas                     |
| `event_loop_slow`     | Įvykių ciklo vėlavimo 99-asis procentilis per paskutinę minutę viršija 200 ms: laukia kiekviena užklausa ir žinutė            |
| `canvas_save_failing` | Paskutinis drobės išsaugojimas kitam paleidimui nepavyko (MP-166); perspėjimas dingsta po kito sėkmingo išsaugojimo           |
| `writes_failing`      | Per paskutines 5 minutes pikselio įrašymas nepavyko ne dėl pauzės, užrakto ar pakartoto `requestId`                           |

Laukai:

- `commit`: pirmieji 7 atvaizdo commit simboliai (`dev`, kai paleista ne iš Docker atvaizdo).
- `DB.latencyMs`: kiek truko `SELECT 1`, eilutė su dviem skaitmenimis po kablelio.
- `WS`: atviri WebSocket ryšiai, jiems eilėje laukiantys baitai ir jų užimama atmintis (bendras paketas skaičiuojamas vieną kartą), taip pat kiek klientų atjungta dėl per didelio lėtumo, viršyto atminties biudžeto ar negauto pong.
- `uptimeSeconds`: nuo serverio paleidimo. Netikėtai mažas skaičius reiškia perkrovimą, pavyzdžiui, konteinerį, nutrauktą pasiekus atminties ribą.
- `memory.rssMb`: proceso rezidentinė atmintis MiB; `limitMb`: konteinerio riba, `null`, kai jos nėra.
- `eventLoop.p99Ms`: įvykių ciklo vėlavimas per paskutinę pilną minutę (pirmą minutę po paleidimo — iki šiol).
- `disk.freeMb`: laisva vieta duomenų bazės diske; `disk` yra `null`, kai jos perskaityti nepavyksta.
- `canvas.unsavedEvents`: įvykiai, kurių išsaugota drobė dar neturi ir kuriuos kitas paleidimas atkurtų iš žurnalo; `saveFailing` — kaip `canvas_save_failing`.

Be stebėsenos objekto (atskirų maršrutų testuose) atsakymas baigiasi ties `WS`.

#### Būsena administratoriams: `GET /api/admin/health`

Ta pati patikra su viskuo, ką serveris apie save žino, [administratoriui](#administratoriai-apiadmin): pilni skaičiai baitais, klaidų pranešimai ir keli nustatymai. Kaip ir kiti administratoriaus maršrutai, jis yra už sesijos patikros ir administratoriaus užklausų ribos ir atsako `200`, kad ir kokia būsena (`401` be sesijos, `403` visiems kitiems).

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

Laikai — Unix milisekundės, dydžiai — baitai. Be to, ką rodo `GET /health`:

- `startedAt`, `node`: kada serveris paleistas ir jo Node versija.
- `memory`: `process.memoryUsage()` be pakeitimų: rezidentinė atmintis, naudojamas ir rezervuotas V8 heap, atmintis už heap ribų ir vien Buffer objektuose; `limit` — konteinerio riba, `null`, kai jos nėra.
- `eventLoop`: paskutinio pilno `windowSeconds` ilgio lango vėlavimo mediana, 99-asis procentilis ir didžiausias vėlavimas.
- `disk`: laisva ir visa vieta; `database`: duomenų bazės failas ir jo įrašymo žurnalas (WAL).
- `canvas`: paskutinis įvykis atmintyje ir jo laikas (`null` iki pirmo pikselio), paskutinis išsaugotos drobės įvykis ir kada ji išsaugota (`0` ir `null`, kai neišsaugota), taip pat paskutinis nepavykęs išsaugojimas, kuris lieka ir po vėlesnio sėkmingo (perspėjimas dingsta).
- `writes`: nuo paleidimo nepavykę pikselių įrašymai, neskaitant pauzės, užrakto ir pakartoto `requestId`, ir paskutinis iš jų. Kiekvienas taip pat įrašomas į žurnalą kaip `Insert failed:`.
- `start`: kiek paleidžiant truko drobės sukūrimas atmintyje ir kiek įvykių atkurta iš žurnalo.
- `clerkWebhook`: ar įjungtas `POST /api/webhooks/clerk` (`CLERK_WEBHOOK_SIGNING_SECRET`).

### Administratoriai: `/api/admin/*`

Ką administratorius gali daryti su paskyromis (FR-13), pauze (FR-16) ir drobe (FR-15, FR-17). Administratoriaus ekranų dar nėra: maršrutai kviečiami su administratoriaus Clerk sesija, pavyzdžiui, iš puslapio naršyklės konsolės, kur naršyklė Clerk slapuką `__session` siunčia pati. Kiekvienas veiksmas įrašomas į lentelę `admin_log` (kas, ką, kam, kada; pauzės pakeitimas — su nauja reikšme, drobės veiksmas — su detalėmis JSON formatu).

| Maršrutas                                | Turinys            | Ką daro                                                                                                |
| ---------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------ |
| `GET /api/admin/users?query=<text>`      | nėra               | Iki 20 paskyrų, kurių adrese yra tekstas; skaičius taip pat randa naudotoją su tokiu id, jį pirmą      |
| `POST /api/admin/users/:id/block`        | `{ "reason" }`     | Užblokuoja paskyrą: ji negali prisijungti, jos Clerk sesijos atšaukiamos, tiesioginiai ryšiai uždaromi |
| `POST /api/admin/users/:id/unblock`      | nėra               | Panaikina blokavimą                                                                                    |
| `POST /api/admin/users/:id/sessions/end` | nėra               | Atjungia visas paskyros naršykles (atšaukia jos Clerk sesijas); savininkas gali vėl prisijungti        |
| `GET /api/admin/cooldown`                | nėra               | Galiojanti [pauzė](#pauzė)                                                                             |
| `POST /api/admin/cooldown`               | `{ "cooldownMs" }` | Nustato pauzę serveriui veikiant                                                                       |
| `GET /api/admin/locks`                   | nėra               | Galiojančios [užrakintos sritys](#užrakintos-sritys), seniausios pirmos                                |
| `POST /api/admin/locks`                  | `{ "area" }`       | Užrakina sritį: nuo kito pikselio ten pikselius dėti gali tik administratoriai (`201`)                 |
| `DELETE /api/admin/locks/:id`            | nėra               | Panaikina užraktą                                                                                      |
| `POST /api/admin/restore`                | žr. toliau         | [Atkuria sritį](#srities-atkūrimas) tokią, kokia ji buvo tam tikru momentu                             |
| `GET /api/admin/health`                  | nėra               | [Serverio būsena](#būsena-administratoriams-get-apiadminhealth) su detalėmis                           |

`:id` yra paskyros `id` iš paieškos. Paieška atsako `{"success":true,"users":[...]}`, kiti maršrutai — `{"success":true,"user":{...}}` su paskyra po veiksmo (`sessions/end` prideda `ended`, žr. toliau):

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

`deletedAt` — kada savininkas ištrynė savo Clerk paskyrą ([Paskyros](#paskyros-apiauth)); naudojamos paskyros — `null`. Ištrinta paskyra vis tiek randama ir gali būti užblokuota, todėl blokavimas galioja, jei asmuo vėl užsiregistruoja su tuo pačiu adresu.

Laikai — Unix milisekundės. `sessions` yra prisijungusių naršyklių skaičius: aktyvios paskyros sesijos Clerk, kurių serveris klausia kiekvienai paskyrai, kurią pateikia atsakyme (paieškos atveju — visoms iš karto). Jis lygus `null`, kai Clerk grąžino klaidą arba neatsakė per 5 sekundes, ir su Clerk nesusietai paskyrai (eilutei, likusiai iš senojo prisijungimo slaptažodžiu, be `clerk_user_id`); `null` reiškia „nežinoma“, ne `0`. Po blokavimo ar `sessions/end` jis lygus `0` (arba `null` su Clerk nesusietai paskyrai).

Blokavimas ir `sessions/end` palaukia, kol Clerk atšauks visas aktyvias paskyros sesijas, tada uždaro jos tiesioginius ryšius (WebSocket, uždarymo kodas `4401`) ir tik tada atsako. `sessions/end` atsako, kiek sesijų Clerk atšaukė:

```json
{ "success": true, "user": { "id": 12, "sessions": 0, "...": "..." }, "ended": 2 }
```

Su Clerk nesusietai paskyrai Clerk nieko neklausiama: `ended` lygus `0`, `sessions` — `null`, o jos tiesioginiai ryšiai vis tiek uždaromi.

Kai Clerk grąžina klaidą arba neatsako per 5 sekundes, abu maršrutai atsako `502` su kodu `clerk_unavailable`, o tiesioginiai ryšiai vis tiek uždaromi. Po blokavimo blokavimas vis tiek galioja (paskyra atmetama per kiekvieną užklausą, nesvarbu, ar yra Clerk sesija); gali likti tik jos Clerk sesijos, todėl `error` tekstas nurodo `sessions/end`. `sessions/end` galima tiesiog pakartoti: jis atšaukia tai, kas dar aktyvu. Kiekvienas bandymas įrašomas į `admin_log` (`block`, `end_sessions`), taip pat kai Clerk paskui grąžino klaidą.

Pauzės maršrutai priima ir atsako milisekundėmis. `cooldownMs` yra sveikasis skaičius nuo `0` (išjungta) iki `86400000` (para) arba `null`, norint grįžti prie `PIXEL_COOLDOWN_SECONDS`. Abu atsako:

```json
{ "success": true, "cooldownMs": 30000, "defaultCooldownMs": 60000, "setByAdmin": true }
```

`defaultCooldownMs` yra `PIXEL_COOLDOWN_SECONDS`, `setByAdmin` nurodo, ar `cooldownMs` yra administratoriaus nustatyta reikšmė.

| Būsena | `code`              | Atvejis                                                                                                                                                                    |
| ------ | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | `invalid_request`   | Nėra `query`, nėra `reason`, `cooldownMs` už leistino intervalo arba paskyra yra administratoriaus (pirma reikia išbraukti adresą iš `ADMIN_EMAILS`)                       |
| `400`  | `invalid_request`   | `area`, kuri nėra drobėje arba kurios kampai sukeisti; atkūrimas, didesnis nei 4096 langeliai, be momento arba su dviem, arba su `at` už žurnalo ribų                      |
| `401`  | `unauthenticated`   | Nėra sesijos                                                                                                                                                               |
| `403`  | `forbidden`         | Prisijungęs naudotojas nėra administratorius                                                                                                                               |
| `404`  | `not_found`         | Nėra paskyros su tokiu id (taip pat naudotojui 0); nėra galiojančio užrakto su tokiu id                                                                                    |
| `502`  | `clerk_unavailable` | Blokavimas ar `sessions/end`: Clerk grąžino klaidą arba neatsakė per 5 sekundes, paskyros sesijos gali būti neatšauktos (blokavimas galioja, tiesioginiai ryšiai uždaryti) |

Vaidmuo skaitomas iš duomenų bazės per kiekvieną užklausą, todėl atimtas vaidmuo iš karto nustoja veikti.

#### Sritys

`area` yra langelių stačiakampis, `x0..x1` ir `y0..y1`, abu galai įskaitant, todėl vienas langelis yra `{"x0":5,"y0":7,"x1":5,"y1":7}`. Kampai turi būti tvarkingi (`x0 <= x1`, `y0 <= y1`) ir drobėje (`x1 < width`, `y1 < height`). Schema — `CanvasAreaSchema` iš `@mifplace/shared`.

#### Užrakintos sritys

Užrakinta sritis (FR-17) atmeta visų, išskyrus administratorius, pikselius. Serveris užraktą tikrina toje pačioje duomenų bazės transakcijoje, kuri išsaugo pikselį, prieš [pauzę](#pauzė). Todėl jis atmeta ir pikselį, atsiųstą akimirką po užrakinimo, kad ir iš kiek skirtukų jis siunčiamas. Užraktai saugomi duomenų bazėje (`canvas_locks`, migracija 011) ir galioja po paleidimo iš naujo, kol administratorius juos panaikina. Panaikinus eilutė lieka su įrašu, kas ir kada užraktą panaikino.

`POST /api/admin/locks` su `{ "area": {...} }` atsako `201`. Jei užraktas lygiai tiems patiems langeliams jau galioja, atsakoma `200` su tuo užraktu ir naujas nepridedamas, todėl panaikinus jį vieną kartą sritis atrakinama. Persidengiančios sritys yra atskiri užraktai. `GET` atsako `{"success":true,"locks":[...]}`, o `DELETE /api/admin/locks/:id` atsako `200` su panaikintu užraktu:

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

Naudotojo pikselį srityje serveris atmeta su `423` ir `code` `locked`. Jis nieko neišsaugo ir pauzės nepradeda. Puslapis pagal `area` praneša, kuri sritis užrakinta („Sritis (10, 20)–(25, 31) užrakinta. Pasirink kitą langelį.“), atleidžia langelį ir užklausos nekartoja.

```json
{
  "success": false,
  "code": "locked",
  "error": "An administrator locked this area: pixels cannot be placed here for now.",
  "area": { "x0": 10, "y0": 20, "x1": 25, "y1": 31 }
}
```

Drobė užrakintų sričių dar nerodo. Naudotojas jas randa bandydamas ten padėti pikselį.

#### Srities atkūrimas

`POST /api/admin/restore` grąžina sritį į tokią būseną, kokia ji buvo tam tikru momentu (FR-15), pavyzdžiui, po vandalizmo. Pirmiausia sritį reikia užrakinti, kitaip vandalas gali tuoj pat vėl ją užpiešti.

```json
{ "area": { "x0": 10, "y0": 20, "x1": 25, "y1": 31 }, "at": 1760000000000, "blankColorId": 1 }
```

- **Momentas** nurodomas lygiai vienu iš dviejų laukų. `at` yra laikas Unix ms ir reiškia naujausią pikselį, padėtą tuo metu ar anksčiau. `eventId` yra įvykio id iš žurnalo, o `0` — tuščia drobė prieš pirmąjį pikselį. Kai nurodytas `at`, serveris ima įvykį su didžiausiu id, kurio laikas ne vėlesnis nei `at`. `400` atsakoma į `eventId` po paskutinio įvykio ir į `at` prieš pirmąjį pikselį arba vėliau nei serverio laikrodis. Todėl laikas sekundėmis vietoj milisekundžių sukelia klaidą, o ne atkuria sritį į tuščią drobę.
- **`dryRun: true`** (bandomasis vykdymas) atsako, ką atkūrimas padarytų, ir nieko nerašo: jokių pikselių, jokio tiesioginio pranešimo, jokios administratoriaus veiksmų žurnalo eilutės. Jį verta paleisti pirmiausia. Atsakymas nurodo, kurį momentą serveris parinko (`toEventId` ir jo laikas `toEventAt`), ir kas po jo dėjo pikselius srityje (`changedBy`). Jei `changedBy` yra ir sąžiningų naudotojų, momentas per ankstyvas.
- **Laukai:** turinyje yra tik `area`, vienas momentas, `blankColorId` ir `dryRun`. Bet koks kitas laukas, turinyje ar `area` viduje, yra `400`, kuris jį įvardija, todėl su klaida parašytas `dry_run` niekada nepaleidžia tikro atkūrimo.
- **Ką jis rašo:** langelis, kurio spalva dabar skiriasi nuo spalvos tuo momentu, gauna naują administratoriaus pikselį su užklausos laiku. Atkūrimas nieko netrina ir nekeičia (ADR-0001). Istorija išlaiko jo atšauktus pikselius ir po jų einantį atkūrimą, o timelapse (FR-20) ir langelio istorija rodo abu. Nepasikeitę langeliai nieko negauna. Užrakinta sritis atkūrimo nesustabdo.
- **Tuščioje drobėje nudažyti langeliai:** langelis, kuris tuo momentu neturėjo spalvos, o dabar turi, negali vėl tapti nenudažytas, nes tam nėra įvykio. Be `blankColorId` jis išlaiko savo spalvą, o atsakymas jį įskaičiuoja į `blankCells`. `blankCells` taip pat skaičiuoja tokius langelius, kurie jau turi tuščio langelio spalvą, todėl jis gali būti didesnis už `written`. Su `blankColorId` (paletės id) langelis gauna tą spalvą. Langelis be spalvos ir tada, ir dabar bet kuriuo atveju nieko negauna.
- **Atkūrimo atšaukimas:** tą pačią sritį reikia atkurti į jo atsakymo `firstEventId - 1`. Kiekvienas langelis atgauna spalvą, kurią turėjo prieš atkūrimą, taip pat ir nudažyti `blankColorId`. Pikseliai, padėti srityje po atkūrimo, taip pat dingsta. Atkūrimas, kuris nieko neįrašė, turi `firstEventId` `null`, ir atšaukti nėra ko.
- **Dydis ir laikas:** daugiausia 4096 langeliai (64 x 64) per užklausą; didesnei sričiai reikia kelių užklausų. Riba vieną atkūrimą apriboja vienu maždaug 70 KB tiesioginiu pranešimu. Išmatuota su 1 000 000 įvykių: 64 x 64 atkūrimas, keičiantis kiekvieną langelį, užtrunka apie 9 ms. Bandomasis vykdymas taip pat perskaito kiekvieną srities pikselį po momento: grįžimas į pirmąjį to žurnalo įvykį, 537 000 pikselių, užtruko apie 120 ms. Abu vykdomi rašymo transakcijoje, todėl kitos užklausos tuo metu laukia.
- **Atidaryti puslapiai** naujus pikselius gauna per [WebSocket](#2-websocket--apiws) kaip ir bet kuriuos kitus, viename `pixels` pranešime (atkūrimas yra vienas žingsnis, o serveris tai, kas atsirado per 100 ms, siunčia kartu). Vėliau prisijungiantis puslapis praleistus įvykius atsisiunčia iš žurnalo.
- **Administratoriaus veiksmų žurnalas** gauna vieną `restore` eilutę. Joje yra sritis, momentas (`toEventId` ir `at`, jei jis nurodytas), `blankColorId` ir `blankCells`. Taip pat — kiek pikselių atkūrimas įrašė ir pirmojo bei paskutiniojo id, kurie eina iš eilės.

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

`toEventId` yra panaudotas momentas, o `toEventAt` — jo laikas (`0` atveju `null`). `changedBy` čia lygus `null`: jį pateikia tik bandomasis vykdymas, kaip sąrašą tų, kurie po momento dėjo pikselius srityje, daugiausia pikselių padėjusius pirmus, su jų pirmojo pikselio ten id ir pirmojo bei paskutiniojo pikselio laikais (`[{ "userId": 42, "pixels": 39, "firstEventId": 5121, "firstAt": 1760000190000, "lastAt": 1760000370000 }]`). Atkūrimas į `firstEventId - 1` grąžina sritį į būseną prieš pat tam naudotojui pradedant. `changes` — kiek langelių skiriasi nuo momento: bandomajame vykdyme — langeliai, kurie būtų įrašyti, kitaip — tas pats, kas `written`. `firstEventId` ir `lastEventId` lygūs `null`, kai nieko neįrašyta. `blankCells` skaičiuoja tuščioje drobėje nudažytus langelius (žr. aukščiau).

#### Administratoriaus sesija žingsnis po žingsnio

Administratoriaus puslapio dar nėra (MP-152). Prisijunkite kaip administratorius, atidarykite naršyklės konsolę drobės puslapyje ir įklijuokite po vieną bloką, prieš kitą perskaitę kiekvieno atsakymą. Iškvietimai veikia dėl paties puslapio kilmės (origin) ir Clerk slapuko `__session`. `area` kampai yra koordinatės, kurias puslapis rodo po pele ir lupoje.

Pagalbinės funkcijos, vieną kartą. `admin` bet kokio atmetimo atveju išmeta klaidą su serverio nurodyta priežastimi, todėl nepavykęs žingsnis ten ir sustoja.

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

1. Sustabdykite vandalą. Išsaugokite `lock.id` 5 žingsniui.

```js
const { lock } = await admin('POST', '/locks', { area });
```

2. Peržiūrėkite visus, kurie piešė srityje nuo tuščios drobės, ir suraskite vandalo eilutę. `blankColorId: 1` (balta, kaip puslapis piešia tuščią langelį) taip pat išvalo tai, kas buvo prikeverzota langeliuose, kurių niekas nebuvo nudažęs; be jo tie langeliai lieka, įskaičiuoti į `blankCells`.

```js
const all = await admin('POST', '/restore', { area, eventId: 0, blankColorId: 1, dryRun: true });
console.table(
  all.changedBy.map((row) => ({ ...row, from: time(row.firstAt), to: time(row.lastAt) }))
);
```

3. Peržiūrėkite atkūrimą į momentą prieš pat pirmąjį vandalo pikselį (čia vandalas yra naudotojas 42; `GET /api/admin/users?query=42` parodo paskyrą).

```js
const vandalId = 42; // put the userId of the vandal's row from the table of step 2 here
const vandal = all.changedBy.find((row) => row.userId === vandalId);
if (!vandal) throw new Error(`user ${vandalId} is not in the table of step 2`);
const moment = { eventId: vandal.firstEventId - 1, blankColorId: 1 };
const dry = await admin('POST', '/restore', { area, ...moment, dryRun: true });
console.log(`back to ${time(dry.toEventAt)}: ${dry.changes} cells change`);
console.table(dry.changedBy);
```

4. Atkurkite. Atsakymas nurodo, kiek langelių įrašyta; išsaugokite `firstEventId` atšaukimui.

```js
const restored = await admin('POST', '/restore', { area, ...moment });
console.log(`written: ${restored.written}, first event ${restored.firstEventId}`);
```

5. Tik jei momentas buvo neteisingas, atšaukite atkūrimą. Kai sritis saugi, panaikinkite užraktą.

```js
// await admin('POST', '/restore', { area, eventId: restored.firstEventId - 1 });
// await admin('DELETE', `/locks/${lock.id}`);
```

Momento parinkimas: šiek tiek per vėlyvas momentas palieka pirmuosius vandalo pikselius vietoje, o `changedBy` to parodyti negali, nes jame išvardyti tik pikseliai po momento. Todėl 2 žingsnis pradeda nuo tuščios drobės, o 3 žingsnis naudoja vandalo `firstEventId - 1`. Jei sąžiningas naudotojas piešė srityje vandalui jau pradėjus, 3 žingsnio lentelėje jis taip pat yra: jo pikseliai ten taip pat dingsta. Vietoj `eventId` tinka ir `at` (laikas Unix ms), pavyzdžiui, `Date.now() - 10 * 60_000`; laikas prieš pirmąjį pikselį duoda `400`, kuris tai ir pasako.

## 2. WebSocket — `/api/ws`

WebSocket pristato **pikselių atnaujinimus iš serverio klientui**. Klientai pikselius deda per HTTP `POST /api/pixels`. Ryšys taip pat naudoja standartinius WebSocket **ping/pong valdymo kadrus** ryšio būsenai tikrinti; tai nėra programos JSON pikselių pranešimai.

**Tik prisijungusiems lankytojams.** Protokolo keitimo (upgrade) užklausai reikia asmens, kuriam leidžiama naudotis drobe, Clerk slapuko `__session`, kurį naršyklė siunčia pati (arba antraštės `Authorization: Bearer`); kitaip serveris vietoj protokolo keitimo atsako `401`. Kai administratorius užblokuoja paskyrą ar užbaigia jos sesijas, serveris uždaro jos ryšius su kodu `4401`. Naršyklė nemato, kodėl protokolo keitimas atmestas, todėl kai ryšys uždaromas su `4401` arba naujas nepriimamas, puslapis klausia `GET /api/auth/me` ir, jei niekas neprisijungęs, rodo prisijungimo ekranus; kitaip jis toliau jungiasi iš naujo, kaip aprašyta toliau. Paprastas ryšio nutrūkimas, pvz., serverio paleidimas iš naujo, puslapių klausti neverčia.

### Prisijungimas ir tęsimas

**Pirmasis prisijungimas po momentinės kopijos:**

```text
/api/ws?afterEventId=102&afterTimestamp=1760000000000
```

Du neprivalomi tęsimo parametrai sudaro vieną loginį kontrolinį tašką:

- **Pateikti abu:** serveris patikrina įvykio ID ir laiko žymę, siunčia įvykius griežtai **po** to kontrolinio taško (praleistų įvykių atsiuntimas), tada tęsia naujais tiesioginiais įvykiais.
- **Nepateiktas nė vienas:** serveris po prisijungimo siunčia **tik naujus įvykius**; istorijos jis nekartoja.
- **Pateiktas tik vienas, netinkamos reikšmės, nežinomas ID, nesutampanti laiko žymė arba per senas kontrolinis taškas** (atsilieka daugiau nei `WS_MAX_BACKLOG` įvykių, pagal nutylėjimą 10 000)**:** serveris siunčia `reset`.

Atskiri `eventId` ir `timestamp` pakeičia ankstesnį bendrą lauką `cursor`. Laiko žymė lieka būtina, kad po duomenų bazės atkūrimo būtų galima aptikti pakartotinai panaudotus ID (ADR-0003, R2).

### `pixels` — praleistų įvykių atsiuntimas po atsijungimo

Kai klientas vėl prisijungia po atsijungimo, serveris eilės tvarka atsiunčia jo praleistus įvykius. Pavyzdys:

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

Kiekvienas įrašas yra `[eventId, pos, colorId]`. Klientas taiko įvykius eilės tvarka ir išsaugo `eventId` bei `timestamp` **tik sėkmingai pritaikęs** paketą. Serveris neturi palikti tarpo tarp praleistų įvykių atsiuntimo ir tiesioginio pristatymo. Klientas neturi pritaikyti to paties įvykio du kartus: tiesioginis paketas yra vienas pranešimas visiems klientams ir gali pakartoti įvykius iki kliento kontrolinio taško (išsaugotus prieš jam prisijungiant, išsiųstus po to), todėl klientas praleidžia kiekvieną įvykį, kurio `eventId` nėra didesnis už jo kontrolinį tašką.

### `pixels` — tiesioginiai atnaujinimai visiems prisijungusiems klientams

Kai bet kuris naudotojas sėkmingai padeda pikselį per `POST /api/pixels`, backend įrašo įvykį ir siunčia jį **visiems prisijungusiems klientams, įskaitant siuntėją**, kaip tiesioginio atnaujinimo paketo dalį:

```json
{
  "type": "pixels",
  "pixels": [[105, 1, 5]],
  "eventId": 105,
  "timestamp": 1760000000200
}
```

Serveris tiesioginius pakeitimus sugrupuoja kas **100 ms** ir siunčia JSON tekstinį pranešimą **tik tada, kai pasikeitė bent vienas pikselis**. Jis siunčia pasikeitusius įvykius, **o ne visą drobę, paletę ar matmenis**. Praleistiems įvykiams ir tiesioginiams atnaujinimams naudojama ta pati pranešimo forma, kad frontend galėtų naudoti vieną apdorojimo funkciją; skiriasi tik tai, _kada_ įvykiai siunčiami.

### `reset` — tęsti neįmanoma

```json
{ "type": "reset" }
```

Siunčiamas, kai tęsimo kontrolinis taškas netinkamas, nežinomas, nesutampa arba per daug atsilieka; tada serveris uždaro ryšį (kodas 1000). Klientas paprašo naujos `GET /api/canvas` momentinės kopijos ir vėl prisijungia su nauju `eventId` ir `timestamp`. Paletės ir drobės dydžio iš naujo įkelti nereikia.

### `online` — kiek puslapių prisijungę

```json
{ "type": "online", "count": 7 }
```

`count` yra atvirų tiesioginių ryšių skaičius, įskaitant gaunantį puslapį: atidaryti puslapiai, ne žmonės (vienas žmogus su dviem skirtukais skaičiuojamas du kartus; prieš prisijungimą žmonių atskirti neįmanoma). Puslapis jį gauna iškart po prisijungimo (po praleistų įvykių `pixels`, jei jų yra; ne su `reset`), o kiekvienas puslapis jį gauna vėl, kai skaičius pasikeičia, ne dažniau kaip kas `WS_ONLINE_MS` (pagal nutylėjimą 2 sekundės) ir tik jei jis skiriasi nuo paskutinio to puslapio gauto skaičiaus, todėl puslapis niekada negauna to paties skaičiaus du kartus iš eilės. Kontrolinio taško jis neliečia. Puslapis jį rodo, kol yra prisijungęs.

### Ping/pong — ryšio gyvybės signalas

**Backend kiekvienam WebSocket ryšiui paleidžia gyvybės signalo (heartbeat) laikmatį**. Kai **15 sekundžių** nevyksta jokia kita veikla, jis siunčia standartinį WebSocket **ping valdymo kadrą**. Klientas atsako **pong valdymo kadru**; naršyklių WebSocket realizacijos paprastai tai daro automatiškai, be programos JavaScript kodo.

- **Serveris → klientas:** WebSocket `ping` valdymo kadras (ne JSON).
- **Klientas → serveris:** WebSocket `pong` valdymo kadras (ne JSON). Klientas programos pranešimų nesiunčia; serveris uždaro ryšį, kuris tokį atsiunčia (kodas 1003).
- **Jei pong neateina:** serveris pažymi ryšį kaip neatsakantį, uždaro jį ir atlaisvina jo išteklius. (siūloma: 10 sekundžių po ping).
- Klientas gali aptikti uždarytą ryšį ir vėl prisijungti su didėjančia delsa ir atsitiktiniu svyravimu (jitter). Nei ping, nei pong nekeičia pikselių duomenų ar išsaugoto įvykių kontrolinio taško.

**Ryšio atkūrimas:** atsijungus reikia vėl prisijungti naudojant paskutinius **sėkmingai pritaikytus** `eventId` ir `timestamp`. Jei klientas negali saugiai suderinti įvykių, jis iš naujo įkelia momentinę kopiją.

### Apklausa vietoj WebSocket: `GET /api/events`

Cloudflare, esantis prieš produkcinę aplinką, iš vieno kliento adreso išlaiko tik apie 1400 WebSocket ryšių ir į tolesnius protokolo keitimo prašymus pats atsako `503`, užklausai nepasiekiant serverio ([apkrovos testas](load-test.md), MP-163). Daug studentų už vieno universiteto adreso gali su tuo susidurti. Todėl puslapis, kurio WebSocket ryšys atmetamas **3 kartus iš eilės** (uždaromas niekada neatsidaręs), nustoja be perstojo jungtis iš naujo ir atnaujinimų klausia per HTTP, apklausos (polling) būdu:

```text
GET /api/events?afterEventId=102&afterTimestamp=1760000000000
```

Abu parametrai privalomi ir reiškia tą patį, ką ir `/api/ws`. Atsakymas yra vienas tiesioginis pranešimas, tas pats, kurį WebSocket ryšys išsiųstų pirmiausia prisijungus su tuo kontroliniu tašku, su `Cache-Control: no-store`:

- **`pixels`** su įvykiais po kontrolinio taško, kurie iki šiol buvo išsiųsti WebSocket ryšiams, eilės tvarka. Išsaugoti, bet dar neišsiųsti įvykiai ateina su kita apklausa, kaip WebSocket ryšiu jie ateina su kitu paketu. Jei nieko naujo nėra, `pixels` tuščias, o `eventId`/`timestamp` yra užklausos kontrolinis taškas.
- **`reset`**: kontrolinis taškas nežinomas, nesutampa arba atsilieka daugiau nei `WS_MAX_BACKLOG` įvykių. Puslapis vėl įkelia `GET /api/canvas` ir tęsia nuo jo kontrolinio taško.
- **`400`** su įprastu klaidos turiniu, kai trūksta parametro arba jis nėra neneigiamas sveikasis skaičius.

Kaip ir kiekvienam `/api` maršrutui, reikia sesijos (`401` priverčia puslapį klausti `GET /api/auth/me`). Šiuo būdu `online` skaičius neateina, ir apklausiantis puslapis į jį neįskaičiuojamas. Puslapis apklausia kas 2–4 sekundes (4 s su atsitiktiniu sutrumpinimu iki pusės, todėl pikselis laukia mažiau nei 4 s, neviršydamas NFR-1 nustatytų 5 s), po kiekvienos nepavykusios apklausos laukia ilgiau (dvigubindamas iki 30 s) ir kas 30–60 sekundžių vėl bando WebSocket; kai ryšys atsidaro, puslapis vėl gauna tiesioginius atnaujinimus ir nustoja apklausti. Tuo metu vietoj gyvo ryšio taško jis rodo „Atnaujinama kas kelias sekundes“.

## 3. Frontend ir backend sąveikos eiga

1. **Pirmasis puslapio įkėlimas:** kai Clerk prijungia lankytoją ir `GET /api/auth/me` atsako `200`, frontend vieną kartą paprašo `GET /api/palette`, `GET /api/canvas/size` ir `GET /api/canvas`, išsaugo paletę, matmenis, visą plokščią spalvų masyvą, `eventId` ir `timestamp`.
2. **Prenumerata:** frontend atidaro `/api/ws?afterEventId=<eventId>&afterTimestamp=<timestamp>`; backend atsiunčia nuo momentinės kopijos praleistus įvykius, tada transliuoja tiesioginius atnaujinimus.
3. **Pikselio padėjimas:** frontend apskaičiuoja `pos = y * width + x` ir siunčia `POST /api/pixels` su `pos`, `colorIndex` ir nauju `requestId` (kartojant — vėl tuo pačiu); backend patikrina užklausą, į pakartojimą atsako pirmuoju pikseliu, patikrina pauzę, išsaugo ir išsiunčia įvykį visiems prisijungusiems klientams. Atsakyme yra prasidedanti pauzė; po perkrovimo puslapis klausia `GET /api/cooldown`.
4. **Atnaujinimų taikymas:** frontend keičia tik pozicijas, nurodytas gautuose `pixels` įvykiuose; po kiekvieno atnaujinimo visos drobės iš naujo neparsisiunčia.
5. **Atkūrimas:** atsijungęs frontend vėl prisijungia su paskutiniu pritaikytu kontroliniu tašku. Gavęs `reset`, jis parsisiunčia naują visos drobės momentinę kopiją ir vėl prenumeruoja. Esamą paletę ir drobės dydį jis išlaiko, nebent reikia visiško inicializavimo iš naujo. Jei WebSocket ryšys atmetamas 3 kartus iš eilės, jis vietoj to apklausia `GET /api/events` nuo savo kontrolinio taško ir retkarčiais vėl bando WebSocket.
6. **Ryšio būsena:** po 15 sekundžių neveiklumo backend siunčia WebSocket ping kadrus; klientai atsako pong; neveikiantys ryšiai uždaromi, kad būtų atlaisvinti serverio ištekliai.
