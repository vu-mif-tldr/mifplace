# Architektūra

VU/place – tai vienas Node.js procesas vienoje virtualiojoje mašinoje (VM). Jis laiko visą drobę atmintyje, kiekvieną pikselį prieš atsakydamas įrašo į tik papildomą (append-only) įvykių žurnalą SQLite duomenų bazėje ir kiekvieną pakeitimą kas 100 ms paketais siunčia visiems atvertiems puslapiams. Prisijungimą tvarko Clerk; prieš procesą stovi Cloudflare ir Caddy. Architektūra pasirinkta fakulteto dydžio renginiui, kuriame dalyvauja 2000 žmonių, ir išmatuota pagal jį: vienas procesoriaus branduolys aptarnauja 2000 naudotojų, kurių kiekvienas deda po pikselį per minutę, o `POST /api/pixels` p95 yra 2,5 ms – keturiasdešimt kartų mažiau nei leidžiamos 100 ms ([Apkrovos testo ataskaita](../appendices/load-test.md#trumpai)).

## Trumpai

Viskas, ką daro lankytojas, per Cloudflare ir Caddy pasiekia vienintelį Node procesą; tik pats prisijungimas vyksta per Clerk.

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart TB
    user(["VU bendruomenės narys<br/>naršyklė arba telefonas"])
    subgraph laptop["Kūrėjo kompiuteris"]
        direction LR
        mcp["MCP serveris<br/>tik skaitymui"] -->|"skaito"| local[("vietinė SQLite")]
    end
    cf["Cloudflare<br/>DNS, proxy"]
    clerk["Clerk<br/>prisijungimas, el. paštas"]
    subgraph vm["VM: 4 vCPU, 8 GB"]
        direction LR
        caddy["Caddy<br/>TLS, glaudinimas"] --> node["Node 24 Docker konteineryje<br/>Express, ws,<br/>drobė atmintyje"]
        node -->|"vienintelis rašytojas"| db[("SQLite, WAL")]
    end
    user -->|"HTTPS: puslapis, /api, /api/ws"| cf
    user -->|"prisijungimo forma"| clerk
    cf --> vm
    clerk <-.->|"sesijos patikra, webhook"| vm
```

| Dalis           | Kas tai                                                                                                               | Kur apibrėžta                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Puslapis        | Vue 3 vieno puslapio programa (SPA), kurią pateikia pats backend                                                      | [`frontend/src/`](../../../frontend/src/App.vue)                                                         |
| Serveris        | Node 24, Express 5, `ws`, `better-sqlite3`: HTTP API, WebSocket, statiniai failai                                     | [`backend/src/boot.ts`](../../../backend/src/boot.ts)                                                    |
| Duomenų bazė    | Vienas SQLite failas WAL režimu: įvykių žurnalas, paskyros, nustatymai, išsaugota drobė                               | [`db/migrations/`](../../../db/migrations/README.md)                                                     |
| Bendra sutartis | API kaip zod schemos: serveris jomis tikrina užklausas, puslapis – atsakymus                                          | [`shared/src/api.ts`](../../../shared/src/api.ts)                                                        |
| Clerk           | Paskyros, laukiančiųjų sąrašas, sesijos ir visi el. laiškai; serveris saugo po vieną vietinę eilutę kiekvienam žmogui | [`backend/src/auth/clerk.ts`](../../../backend/src/auth/clerk.ts)                                        |
| Cloudflare      | DNS, TLS iki naršyklės, filtravimas; lankytojo adresą perduoda antraštėje `CF-Connecting-IP`                          | [`deploy/README.md`](../appendices/deploy.md#cloudflare-proxy)                                           |
| Caddy           | TLS iki Cloudflare, `zstd`/`gzip`, saugumo antraštės, lankytojo adresas antraštėje `X-Forwarded-For`                  | [`deploy/Caddyfile`](../../../deploy/Caddyfile)                                                          |
| MCP serveris    | Tik skaitymo įrankis Claude Code kūrėjo kompiuteryje: schema, paletė, langelio istorija                               | [`mcp/src/app.ts`](../../../mcp/src/app.ts), [Kūrėjo vadovas](../appendices/development.md#mcp-serveris) |

Sistemos dydį lemiantys skaičiai:

| Dydis                       | Reikšmė                                             | Šaltinis                                                                  |
| --------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------- |
| Drobė                       | 128 × 128 = 16 384 langeliai, 16 spalvų             | migracijos 003, 004                                                       |
| Pauzė                       | 60 s kiekvienam žmogui, administratoriams netaikoma | `PIXEL_COOLDOWN_SECONDS`, [cooldown.ts](../../../backend/src/cooldown.ts) |
| Projektinė apkrova          | 2000 naudotojų, po pikselį per minutę: 32,8 px/s    | [Apkrovos testas](../appendices/load-test.md)                             |
| Realaus laiko paketas       | kas 100 ms, tik jei kas nors pasikeitė              | `WS_BATCH_MS`                                                             |
| Atviri realaus laiko ryšiai | ne daugiau kaip 2000, 10 vienam naudotojui          | `WS_MAX_CONNECTIONS`, `WS_MAX_CONNECTIONS_PER_USER`                       |
| Įvykių žurnalo augimas      | apie 51 baitas vienam įvykiui su indeksais          | [Apkrovos testas](../appendices/load-test.md#trumpai)                     |

## Serverio komponentai

Serveris – tai viena Express programa ir vienas WebSocket serveris tame pačiame HTTP serveryje; juos sujungia [`boot.ts`](../../../backend/src/boot.ts). Kiekvienas toliau aprašytas modulis viską, ko jam reikia, gauna kaip paprastas reikšmes ar funkcijas, todėl kiekvieną galima testuoti be duomenų bazės ir be tinklo.

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart TB
    subgraph http["HTTP: app.ts"]
        guard["auth/guard.ts<br/>auth/clerk.ts"]
        admin["auth/admin.ts<br/>auth/clerk-deleted.ts"]
        limits["rate-limits.ts<br/>request-limits.ts"]
    end
    subgraph domain["Drobė"]
        log["canvas-log.ts"]
        state["canvas-state.ts<br/>canvas-snapshot.ts"]
        cool["cooldown.ts"]
        hist["history.ts"]
    end
    subgraph live["Realiu laiku: live/"]
        ls["live-server.ts<br/>catch-up.ts"]
        bc["broadcaster.ts<br/>online.ts"]
        tr["transport.ts, gateway.ts,<br/>registry.ts, liveness.ts"]
    end
    subgraph data["@mifplace/db"]
        direction LR
        mifdb["MifDb"] --> sqlite[("SQLite")]
    end
    http -->|"padėti, atkurti"| domain
    domain -->|"skelbti"| live
    domain -->|"pridėti, pakartoti, išsaugoti"| data
    http -->|"paskyros, užraktai, žurnalas"| data
    live -->|"įvykiai po kontrolinio taško"| data
```

| Modulis                                                               | Atsakomybė                                                                                                                                             |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`boot.ts`](../../../backend/src/boot.ts)                             | Nuskaito ir patikrina visus nustatymus, atveria duomenų bazę, sukuria drobę, paleidžia HTTP ir realaus laiko dalį, išjungiant išsaugo drobę            |
| [`app.ts`](../../../backend/src/app.ts)                               | Express programa: apsaugų tvarka, visi `/api` maršrutai, statinis puslapis, klaidų apdorojimas                                                         |
| [`auth/clerk.ts`](../../../backend/src/auth/clerk.ts)                 | Patikrina Clerk sesiją, susieja ją su vietine `users` eilute, pritaiko domeno apribojimą, blokavimą ir administratoriaus vaidmenį                      |
| [`auth/guard.ts`](../../../backend/src/auth/guard.ts)                 | `identify`, `requireSession`, `sameOrigin`: kas siunčia užklausą, ar ją galima praleisti, iš kur ji atėjo                                              |
| [`auth/admin.ts`](../../../backend/src/auth/admin.ts)                 | `/api/admin`: užblokuoti, atblokuoti, užbaigti sesijas, pauzė, užrakintos sritys, srities atkūrimas                                                    |
| [`auth/clerk-deleted.ts`](../../../backend/src/auth/clerk-deleted.ts) | Pažymi paskyrą ištrinta, kai tai praneša Clerk (webhook) arba kai patikra paleidžiant nustato, kad paskyros nebėra                                     |
| [`rate-limits.ts`](../../../backend/src/rate-limits.ts)               | Po vieną ribą kiekvienam galiniam taškui (endpoint), skaičiuojamą pagal naudotoją, jei yra sesija, ir pagal IP, jei jos nėra (MP-167)                  |
| [`request-limits.ts`](../../../backend/src/request-limits.ts)         | Užklausos turinio ribos kiekvienam maršrutui (1 KiB pikseliui), 8 KiB antraščių                                                                        |
| [`history.ts`](../../../backend/src/history.ts)                       | `GET /api/history`: žurnalas puslapiais (ne daugiau kaip 50 000 įvykių) istorijos režimui, be naudotojų; pilną puslapį galima valandą laikyti podėlyje |
| [`cooldown.ts`](../../../backend/src/cooldown.ts)                     | Pauzės trukmė ir naudotojo būsena; pati patikra vyksta duomenų bazės transakcijoje                                                                     |
| [`canvas-log.ts`](../../../backend/src/canvas-log.ts)                 | Žurnalas ir atmintis kartu: `placePixel`, `areaRestorer`, `restoreCanvas` paleidžiant                                                                  |
| [`canvas-state.ts`](../../../backend/src/canvas-state.ts)             | `CanvasStore`: langeliai kaip `Int32Array`, kontrolinis taškas, serializuota momentinė kopija, laikoma podėlyje iki kito pakeitimo                     |
| [`canvas-snapshot.ts`](../../../backend/src/canvas-snapshot.ts)       | `CanvasSaver`: įrašo drobę į `canvas_snapshot` kas 10 000 įvykių arba 300 s, paleidžiant ir išjungiant                                                 |
| [`live/live-server.ts`](../../../backend/src/live/live-server.ts)     | Visa realaus laiko dalis kaip vienas objektas: tęsimas prisijungus, `publish`, `eventsAfter` apklausai, `endSessions`                                  |
| [`live/broadcaster.ts`](../../../backend/src/live/broadcaster.ts)     | Surenka 100 ms laikotarpio pikselius ir išsiunčia juos vienu pranešimu                                                                                 |
| [`live/catch-up.ts`](../../../backend/src/live/catch-up.ts)           | Nusprendžia, ką gauna grįžtantis puslapis: praleistus įvykius, `reset` arba nieko                                                                      |
| [`live/gateway.ts`](../../../backend/src/live/gateway.ts)             | Ryšio atnaujinimas (upgrade): kelias, kilmė (origin), Clerk sesija, ryšių ribos                                                                        |
| [`live/registry.ts`](../../../backend/src/live/registry.ts)           | Atviri ryšiai, bendras paketo Buffer, atminties biudžetas, lėti klientai                                                                               |
| [`live/liveness.ts`](../../../backend/src/live/liveness.ts)           | Ping po 15 s tylos, atjungimas, jei per 10 s negaunamas pong                                                                                           |
| [`live/online.ts`](../../../backend/src/live/online.ts)               | Atvirų puslapių skaičius, ne dažniau kaip kas 2 s                                                                                                      |
| [`db/src/db.ts`](../../../db/src/db.ts)                               | `MifDb`: visi SQL sakiniai, transakcijos, WAL nustatymai                                                                                               |

Užklausos apsaugas praeina nustatyta tvarka ([`app.ts`](../../../backend/src/app.ts)): pirmiausia Clerk webhook (jis neturi sesijos, įrodymas yra jo parašas), tada Clerk tarpinė programinė įranga (middleware), `identify`, `/api/auth` maršrutai, viena bendra riba visiems maršrutams su sesija, `requireSession`, `sameOrigin`, administratoriaus maršrutai ir vieši maršrutai su savo ribomis. Viskas, kas po `/api` pridedama žemiau sesijos patikros, uždaroma savaime, be atskiro nurodymo.

## Pikselio kelias

Pikselis patikrinamas, įrašomas, pritaikomas atmintyje ir įtraukiamas į eilę visiems puslapiams per vieną sinchroninį įvykių ciklo (event loop) žingsnį, todėl tarp šių veiksmų niekas negali nuskaityti drobės ar prisijungti.

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
    participant P as Puslapis
    participant A as app.ts
    participant D as MifDb, SQLite
    participant M as Drobė, broadcaster
    participant O as Visi puslapiai
    P->>A: POST /api/pixels
    A->>A: ribos, sesija, patikros
    A->>D: appendEvent
    D->>D: request id, užrakintos sritys, pauzė, INSERT
    D-->>A: id, laiko žyma
    A->>M: apply, publish
    A-->>P: 201 eventId, pauzė
    Note over M: laukia iki 100 ms
    M--)O: vienas pixels pranešimas
    opt nėra atsakymo arba 5xx
        P->>A: tas pats turinys ir requestId
        A->>D: appendEvent
        D-->>A: pirmasis įvykis, pakartotas
        A-->>P: 201 su pirmuoju eventId
    end
```

Ką užtikrina kiekvienas žingsnis:

1. **Puslapis** siunčia poziciją kaip vieną skaičių, `y × width + x`, ir naują `requestId` ([`api.ts`](../../../frontend/src/api.ts)). Serveris poziciją patikrina dar kartą – puslapiu jis nepasitiki.
2. **Apsaugos** užklausą suskaičiuoja anksčiau, nei ji ką nors kainuoja. Riba – 60 užklausų per minutę vienam naudotojui – sustabdo tik scenarijų (script); tai ne pauzė.
3. **Viena transakcija** ([`db.ts`](../../../db/src/db.ts), `appendTx`) suranda `requestId`, patikrina užrakintas sritis, patikrina pauzę pagal paskutinį naudotojo įvykį žurnale ir įterpia įvykį. Ji pradedama `IMMEDIATE` režimu, todėl rašymo užraktas paimamas prieš skaitymą: dvi kortelės ar scenarijus negali abu pamatyti „pikselio dar nėra“ (NFR-8).
4. **Pirmiausia – duomenų bazė.** Jei įterpimas meta klaidą, atmintis ir realaus laiko srautas lieka nepaliesti. O jei įterpimas pavyko, atšaukti nieko nereikia: žurnalas tik papildomas, o `apply` drobėje esančiam langeliui negali nepavykti.
5. **Atsakyme** yra `eventId` ir prasidedanti pauzė (`cooldownMs`, `nextPlacementAt`, `retryAfterMs`); visos reikšmės apskaičiuojamos iš vienos laiko žymos, įrašytos kartu su įvykiu.
6. **Paketas** išsiunčiamas ne vėliau kaip po 100 ms. Siuntėjas savo pikselį gauna atgal kaip ir visi kiti; nupiešti jį dukart nekenksminga.

Atsisakymai kyla iš tos pačios transakcijos ir nieko nekeičia: `423` – [užrakintai sričiai](../appendices/api.md#užrakintos-sritys), `429` su `code: "cooldown"` ir `Retry-After` – [pauzei](../appendices/api.md#pauzė), `422` – `requestId`, panaudotam kitam pikseliui.

**Pakartojimai.** Kai atsakymas negaunamas arba gaunamas `5xx`, puslapis negali žinoti, ar pikselis padėtas. Jis tą patį turinį siunčia dar kartą po 0,5 s ir po 1,5 s su tuo pačiu `requestId` (MP-71, [api.md](../appendices/api.md#pakartotinės-užklausos-requestid)). Transakcija pirmąjį įvykį randa pagal unikalų indeksą `(user_id, request_id)` ir atsako `201` su jo `eventId`; niekas neįrašoma ir neišsiunčiama dukart, o už pakartojimą pauzė neskaičiuojama. Identifikatorius saugomas žurnale, todėl tai galioja ir serveriui persikrovus.

## Būsena: žurnalas, atmintis ir išsaugota drobė

Įvykių žurnalas – vienintelis tiesos šaltinis; visa kita yra kopijos, kurias galima išmesti ir atkurti iš žurnalo (ADR-0001).

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart TB
    post["POST /api/pixels,<br/>/api/admin/restore"]
    events[("events<br/>tik papildomas žurnalas")]
    mem["CanvasStore<br/>Int32Array, 16 384 langeliai"]
    cache["serializuota momentinė kopija<br/>JSON 38,1 KiB, gzip 11,4 KiB"]
    saved[("canvas_snapshot<br/>viena eilutė")]
    get["GET /api/canvas"]
    live["realaus laiko srautas"]
    post -->|"1. įterpti"| events
    post -->|"2. pritaikyti"| mem
    mem -->|"sukuriama per pirmą<br/>užklausą po pakeitimo"| cache
    cache --> get
    mem --> live
    mem -->|"kas 10 000 įvykių arba 300 s,<br/>paleidžiant ir išjungiant"| saved
    saved -.->|"paleidžiant, kartu su<br/>vėlesniais įvykiais"| mem
    events -.->|"paleidžiant, jei netinka<br/>jokia išsaugota drobė"| mem
```

**Įvykių žurnalas.** Kiekvienas padėjimas yra eilutė lentelėje `events`: naudotojas, spalva, pozicija, laiko žyma, neprivalomas užklausos identifikatorius. Eilutės niekada neatnaujinamos ir netrinamos; administratorius, atkurdamas sritį, prideda naujų įvykių, kurie uždengia senuosius, todėl ir pats atkūrimas lieka istorijoje. Dabartinė langelio spalva – tai naujausias jo įvykis. Kadangi niekas neprarandama, žurnalas atsako į klausimus, kurių reikia produktui: kas nuspalvino langelį (FR-19), kaip sritis atrodė tam tikru momentu (FR-15) ir kokius įvykius praleido vėl prisijungiantis puslapis (NFR-7).

**Drobė atmintyje.** [`CanvasStore`](../../../backend/src/canvas-state.ts) kiekvieno langelio spalvą laiko `Int32Array` masyve, po 4 baitus langeliui: 64 KiB drobei 128 × 128. Jis taip pat saugo **kontrolinį tašką** – paskutinio į drobę įtraukto įvykio identifikatorių ir laiko žymą. Reikia abiejų: iš atsarginės kopijos atkurta duomenų bazė gali naujam įvykiui suteikti seną identifikatorių, ir juos atskirti leidžia tik laiko žyma (ADR-0003, rizika R2). `GET /api/canvas` niekada neskaito duomenų bazės.

**Momentinė kopija – kartą po kiekvieno pakeitimo (MP-165).** Pirmoji `GET /api/canvas` užklausa po pakeitimo paverčia langelius JSON ir suglaudina juos gzip 4 lygiu; visos vėlesnės užklausos gauna tuos pačius baitus, kol kitas įvykis juos panaikina. 4 lygis yra maždaug 6 kartus greitesnis už numatytąjį zlib 6 lygį ir tik apie 5 % didesnis. Naršyklė gauna suglaudintus baitus su `Content-Encoding: gzip`, o Caddy juos perduoda toliau, užuot glaudinęs dar kartą. Šuolio metu, kai 2000 puslapių įkeliami vienu metu, tai perpus sutrumpino laiką, per kurį visiškai įkeliamas paskutinis puslapis:

| Šuolis, 1 CPU, 2026-12-14 | Puslapis p50 / p95 ms | `GET /api/canvas` p95 ms | Įvykių ciklo blokavimas ms |
| ------------------------- | --------------------- | -----------------------: | -------------------------: |
| Prieš MP-165              | 1320 / 1452           |                      570 |                       1378 |
| Po MP-165                 | 599 / 741             |                      158 |                        679 |

Šaltinis: [po MP-165](../appendices/load-test.md#po-mp-165-momentinė-kopija-vieną-kartą-po-kiekvieno-pakeitimo), pirmasis kiekvieno varianto paleidimas.

**Išsaugota drobė ir greitas paleidimas (MP-166).** Žurnalo atkūrimas vienu CPU kainuoja 0,24 µs vienam įvykiui, todėl paleidimo laikas augtų kartu su žurnalu. Dėl to [`CanvasSaver`](../../../backend/src/canvas-snapshot.ts) langelius ir kontrolinį tašką įrašo į vienos eilutės lentelę `canvas_snapshot` kas 10 000 įvykių arba 300 s, paleidžiant ir išjungiant. Kito paleidimo metu [`restoreCanvas`](../../../backend/src/canvas-log.ts) šią eilutę naudoja tik tada, jei žurnale vis dar yra jos paskutinis įvykis su ta pačia laiko žyma ir drobė yra to paties dydžio; kitaip atkuriamas visas žurnalas. Ištrinti šią eilutę visada saugu.

| Paleidimas, žurnale dešimt milijonų įvykių |            Vietoje | Docker, 1 CPU |
| ------------------------------------------ | -----------------: | ------------: |
| Visas žurnalas, be išsaugotos drobės       |            2003 ms |       2362 ms |
| Iš išsaugotos drobės, po jos 0 įvykių      |             0,2 ms |        0,2 ms |
| Iš išsaugotos drobės, po jos 10 000 įvykių | nuo 1,9 iki 3,8 ms |     nematuota |

Šaltinis: [Paleidimas ir momentinė kopija](../appendices/load-test.md#serverio-paleidimas-ir-momentinė-kopija). Paskutinė eilutė – daugiausia, ką po gedimo tenka atkurti esant numatytiesiems nustatymams.

**Vienintelis rašytojas.** Kol serveris veikia, jis yra vienintelis procesas, rašantis į duomenų bazę (ADR-0005). Būtent dėl to galima pasitikėti atmintimi: negali atsirasti eilutės, kurios nematė drobė, realaus laiko srautas ir pauzės patikra. MCP serveris savo duomenų bazę atveria tik skaitymui; kūrimo scenarijai rašo tik tada, kai serveris sustabdytas. Kaina – serverio negalima paleisti dviem egzemplioriais neperprojektavus sistemos.

## Realaus laiko atnaujinimai

Apie kitų žmonių pikselius puslapis sužino per vieną WebSocket ryšį, `/api/ws`, o kai jungtis atmetama, pereina prie apklausos (polling): kas kelias sekundes kreipiasi į `GET /api/events`. Abiem būdais perduodami tie patys pranešimai ([API aprašas, 2 skyrius](../appendices/api.md#2-websocket--apiws)).

| Serveris → puslapis | Kada                                                                                  | Turinys                                                             |
| ------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `pixels`            | Prisijungus – praleistų įvykių atsiuntimas, vėliau kas 100 ms, jei kas nors pasikeitė | `[[eventId, pos, colorId], …]` ir naujas kontrolinis taškas         |
| `reset`             | Kontrolinis taškas nežinomas, nesutampa arba atsilieka daugiau nei 10 000 įvykių      | Nieko; puslapis iš naujo įkelia momentinę kopiją ir vėl prisijungia |
| `online`            | Prisijungus, vėliau ne dažniau kaip kas 2 s, jei skaičius pasikeitė                   | Atvirų realaus laiko ryšių skaičius                                 |
| ping kadras         | Po 15 s be srauto                                                                     | Nieko; naršyklė atsako pong kadru                                   |

Visi pranešimai keliauja iš serverio į puslapį. Puslapis per jungtį nieko nesiunčia; jo atsiųstas pranešimas uždaro ryšį su kodu `1003`. Pikseliai siunčiami tik per `POST /api/pixels`.

**Prisijungimas be spragos.** Puslapis įkelia `GET /api/canvas`, nupiešia drobę ir prisijungia su savo kontroliniu tašku: `/api/ws?afterEventId=…&afterTimestamp=…`. Serveris užregistruoja ryšį ir išsiunčia praleistus įvykius tame pačiame sinchroniniame žingsnyje, todėl tarp šių veiksmų negali įsiterpti joks paketas. Praleistų įvykių atsiuntimas apima įvykius iki paskutinio, kurį jau išsiuntė broadcaster; vėlesni ateina su kitu paketu. Paketas yra vienas pranešimas visiems ir gali kartoti įvykius, kuriuos puslapis jau gavo kartu su praleistais, todėl puslapis praleidžia kiekvieną įvykį iki savo kontrolinio taško imtinai, o naują kontrolinį tašką įsimena tik pritaikęs visą pranešimą ([`live.ts`](../../../frontend/src/live.ts)).

**Puslapio ryšys** visada yra vienoje iš keturių būsenų ([`live.ts`](../../../frontend/src/live.ts)); kol ryšys yra, puslapis rodo realaus laiko indikatorių (tašką), o kai jungiamasi iš naujo arba vykdoma apklausa – pranešimą.

```mermaid
---
config:
  state:
    useMaxWidth: false
---
stateDiagram-v2
    %% Declared first, this arrow goes round the left side and crosses no other
    polling --> connected: jungtis bandoma kas 30–60 s
    connecting --> connected: jungtis atsidaro
    connecting --> reconnecting: atmesta
    connected --> reconnecting: jungtis nutrūksta
    reconnecting --> connected: atsidaro, praleistų įvykių atsiuntimas
    reconnecting --> polling: atmesta 3 kartus iš eilės
    polling --> polling: GET /api/events kas 2–4 s
```

`reset` bet kurioje būsenoje ryšį uždaro galutinai: puslapis vėl įkelia `GET /api/canvas` ir pradeda iš naujo nuo `connecting` su nauju kontroliniu tašku. Prieš jungiantis iš naujo laukiama 0,5 s, vėliau kiekvieną kartą dvigubai ilgiau, iki 30 s; kiekviena delsa atsitiktinai parenkama tarp pusės ir viso šio laiko, kad puslapiai, praradę tą patį serverį, negrįžtų tą pačią akimirką. Uždarymas su kodu `4401` (sesija baigėsi: blokavimas, atsijungimas, ištrinta paskyra) arba jungtis, kuri taip ir neatsidarė, priverčia puslapį kreiptis į `GET /api/auth/me`, ir jei niekas nebėra prisijungęs, rodomas prisijungimo ekranas.

**Vienas Buffer kiekvienam paketui (MP-164).** Broadcaster kiekvieną paketą paverčia baitais vieną kartą ir tą patį `Buffer` perduoda kiekvienai jungčiai ([`registry.ts`](../../../backend/src/live/registry.ts)). `ws` Buffer nekopijuoja, o Node jį jungčiai perduoda pagal nuorodą, todėl 2000 atsiliekančių klientų laiko vieną kiekvieno paketo kopiją, o ne 2000. Kai, kaip anksčiau, buvo siunčiama eilutė (string), Node kiekvienai jungčiai nukopijuodavo eilėje laukiantį tekstą į vietinį (native) buferį ir rezervuodavo po tris baitus kiekvienam simboliui. Atkartojamame teste su 2000 lėtų klientų, vienu CPU ir 1 GB ([MP-164](../appendices/load-test.md#mp-164-websocket-buferių-atmintis)):

| Siunčiama kaip             | Eilėje, iš viso | Buffers MiB | RSS MiB |
| -------------------------- | --------------: | ----------: | ------: |
| eilutė kiekvienai jungčiai |     245–262 MiB |     606–741 | 413–731 |
| vienas Buffer visiems      |     240–269 MiB |         1–4 | 119–139 |

**Atminties biudžetas.** Dvi ribos apriboja, kiek gali kainuoti lėti klientai. Ryšys, kurio eilėje yra daugiau nei 256 KiB, nutraukiamas (`WS_MAX_BUFFERED_BYTES`). Visos eilės kartu gali užimti 64 MiB (`WS_MAX_BUFFERED_TOTAL`), kiekvieną bendrą paketą skaičiuojant vieną kartą; registras seka kiekvieną paketą, kol paskutinė jungtis jį išsiunčia. Viršijus biudžetą, nutraukiami labiausiai atsilikę ryšiai, kol likusieji tilps. Biudžetas tikrinamas po kiekvieno paketo, po kiekvieno atskiro 16 KiB ar didesnio pranešimo (praleistų įvykių atsiuntimo) ir kas 5 s. Atjungtas puslapis vėl prisijungia ir praleistus įvykius gauna iš žurnalo, kaip po bet kurio nutrūkusio ryšio.

**Apklausa kaip atsarginis būdas (MP-163).** Apkrovos testas produkcinėje VM parodė, kad Cloudflare iš vieno kliento adreso išlaiko tik apie 1300–1480 WebSocket jungčių, o tolesnius atnaujinimus (upgrade) pats atmeta su `503`; serveris jų net nemato ([Cloudflare riba](../appendices/load-test.md#cloudflare-websocket-ryšių-riba-mp-163)). Auditorija, esanti už vieno universiteto NAT adreso, galėtų šią ribą pasiekti. Todėl puslapis, kurio jungtis atmetama 3 kartus iš eilės, kas 2–4 s kreipiasi į `GET /api/events?afterEventId=…&afterTimestamp=…`. Atsakymas yra lygiai tas pats praleistų įvykių rinkinys, kurį gautų prisijungianti jungtis, sukurtas to paties kodo (`LiveServer.eventsAfter`), todėl apklausą vykdantis puslapis nieko nepraleidžia ir grįžta prie realaus laiko ryšio neperkraudamas. Vietiniame teste, kai serveris atmesdavo jungtis virš 1400, 600 apklausą vykdančių puslapių siuntė apie 200 užklausų per sekundę, serveris naudojo 14 % branduolio, o seniausias apklausos būdu gautas įvykis savo puslapį pasiekė per 4,0 s – neviršydamas NFR-1 nustatytų 5 s.

| Nustatymas                              | Numatytoji reikšmė | Ką riboja                                                                |
| --------------------------------------- | -----------------: | ------------------------------------------------------------------------ |
| `WS_BATCH_MS`                           |             100 ms | Kiek pikselis laukia savo paketo                                         |
| `WS_MAX_CONNECTIONS`                    |               2000 | Atvirų jungčių skaičių; jį viršijus atnaujinimas gauna `503`             |
| `WS_MAX_CONNECTIONS_PER_USER`           |                 10 | Vienos paskyros kortelių ir įrenginių skaičių; jį viršijus – `429`       |
| `WS_MAX_BACKLOG`                        |             10 000 | Kiek įvykių gali būti praleistų įvykių atsiuntime, kol jis tampa `reset` |
| `WS_MAX_BUFFERED_BYTES`                 |            256 KiB | Vienos jungties neišsiųstus baitus                                       |
| `WS_MAX_BUFFERED_TOTAL`                 |             64 MiB | Visų jungčių neišsiųstus baitus, bendrą paketą skaičiuojant kartą        |
| `WS_IDLE_PING_MS`, `WS_PONG_TIMEOUT_MS` |         15 s, 10 s | Kada tylinčiai jungčiai siunčiamas ping ir kada ji nutraukiama           |
| `RATE_LIMIT_EVENTS_PER_MINUTE`          |                 60 | Vieno naudotojo apklausų skaičių                                         |

Šaltinis: [`live/config.ts`](../../../backend/src/live/config.ts), [`rate-limits.ts`](../../../backend/src/rate-limits.ts).

## Prisijungimas ir teisės

Clerk įrodo, kas yra žmogus; ką tas žmogus gali daryti, serveris sprendžia per kiekvieną užklausą pagal savo lentelę `users`.

```mermaid
---
config:
  sequence:
    useMaxWidth: false
---
sequenceDiagram
    participant P as Puslapis
    participant K as Clerk
    participant S as Serveris
    participant D as users
    P->>S: GET /api/auth/config
    S-->>P: viešasis raktas (publishable key)
    P->>K: prisijungimas
    K-->>P: sesijos žetonas
    P->>S: GET /api/auth/me, Bearer žetonas
    S->>S: patikrina žetono parašą
    S->>D: eilutė pagal clerk_user_id
    opt nauja, ištrinta arba neleidžiama
        S->>K: patvirtinti adresai
        S->>D: sukuria arba susieja, nustato vaidmenį
    end
    alt užblokuota
        S-->>P: 403 banned
    else nėra leidžiamo adreso
        S-->>P: 403 email_not_allowed
    else leidžiama
        S-->>P: 200 el. paštas ir vaidmuo
    end
    Note over P,S: kiekviena užklausa patikrą kartoja
```

- **Sesija.** Puslapis Clerk viešąjį raktą (publishable key) gauna iš `GET /api/auth/config`, todėl vienas Docker atvaizdas tinka bet kuriam Clerk egzemplioriui. Lankytojas prisijungia per Clerk Vue komponentus; kiekvienas API kvietimas neša Clerk žetoną antraštėje `Authorization: Bearer`, o WebSocket atnaujinimas – slapuką `__session`. `@clerk/express` žetono parašą tikrina su podėlyje laikomu raktu, nesikreipdamas į Clerk.
- **Leidžiami adresai.** Patvirtintas adresas domene iš `ALLOWED_EMAIL_DOMAINS` arba jo subdomene: numatytasis domenas `vu.lt` apima `mif.stud.vu.lt` ir kitus fakultetus. Adresas su `+` atmetamas, nes jis pasiekia tą pačią pašto dėžutę ir leistų vienam žmogui turėti daug paskyrų. Produkcinėje aplinkoje Clerk taip pat veikia laukiančiųjų sąrašo režimu: paskyrą gauna tik Clerk Dashboard patvirtinti žmonės.
- **Vaidmenys.** `user` arba `admin`. Administratoriai yra būtent tos patvirtintos paskyros, kurių adresai įrašyti į `ADMIN_EMAILS`; serveris šį sąrašą pritaiko kiekvieno paleidimo metu, todėl aplinkos nustatymai yra vienintelis tiesos šaltinis. Vaidmuo per kiekvieną užklausą skaitomas iš duomenų bazės, todėl atimtas vaidmuo iškart nustoja veikti. Administratoriams pauzė netaikoma, ir jie gali piešti užrakintose srityse.
- **Blokavimas.** Užblokuotą paskyrą atmeta visi maršrutai, nepaisant jos Clerk sesijos. Blokavimas, sesijų užbaigimas ir paskyros ištrynimas taip pat uždaro atviras paskyros WebSocket jungtis su kodu `4401` (`onSessionsEnded`).
- **Ištrintos paskyros.** Kai žmogus ištrina savo Clerk paskyrą, Clerk iškviečia `POST /api/webhooks/clerk` (įvykis `user.deleted`, pasirašytas galinio taško paslaptimi). Serveris vietinę eilutę pažymi ištrinta (`deleted_at`) ir nieko netrina: pikseliai išlaiko savo autorių. Ištrynimai, kurių webhook taip ir neatėjo, aptinkami kito paleidimo metu, kai serveris paklausia Clerk, kurie iš susietų naudotojų dar egzistuoja ([`clerk-deleted.ts`](../../../backend/src/auth/clerk-deleted.ts)).
- **Ta pati kilmė.** Kiekviena užklausa, išskyrus `GET`, turi ateiti iš paties puslapio (antraštė `Origin`), kaip ir kiekvienas WebSocket atnaujinimas, nes naršyklės WebSocket jungtims CORS netaiko.

## Duomenų modelis

Schema yra 16 tik pirmyn vykdomų migracijų rezultatas ([`db/migrations/`](../../../db/migrations/README.md)); kiekviena migracija taikoma atskiroje transakcijoje ir įrašoma su kontroline suma. Diagramose lentelės parodytos tokios, kokios yra po migracijos 016; laukiančiųjų sąrašo (006, pašalinta 013) ir slaptažodžių sesijų (007, pašalinta 014) lentelių nebėra.

- `events`: tik papildomas žurnalas, po vieną eilutę kiekvienam padėtam pikseliui. Indeksai: `user_id` (pauzė), `position` (langelio praeitis), unikalus `(user_id, request_id)` (pakartojimai).
- `users`: po vieną eilutę kiekvienam žmogui, su Clerk susieta per `clerk_user_id`; vaidmuo, blokavimas ir ištrynimas. Naudotojas 0 – pradinių duomenų (seed) scenarijų sistemos naudotojas.
- `palette`: 16 spalvų, `color_id` nuo 0 iki 15. Neigiamas identifikatorius drobėje reiškia nenuspalvintą langelį.
- `canvas`: dydis, viena eilutė: 128 × 128.
- `settings`: administratoriaus nustatyta pauzė, viena eilutė; `NULL` reiškia aplinkos kintamojo `PIXEL_COOLDOWN_SECONDS` reikšmę.
- `canvas_locks`: stačiakampiai, kuriuose piešti gali tik administratoriai; atrakinant užpildomi `removed_by` ir `removed_at`, o eilutė lieka.
- `admin_log`: kiekvienas administratoriaus veiksmas (užblokavimas, atblokavimas, sesijų užbaigimas, pauzės nustatymas, atkūrimas, užrakinimas, atrakinimas), niekada nekeičiamas.
- `canvas_snapshot`: išsaugota drobė greitam paleidimui, viena eilutė, pakeičiama kiekvieno išsaugojimo metu; tai žurnalo kopija, kurią galima bet kada ištrinti.
- `email_tokens`, nepavaizduota: liko nuo 2026 m. lapkričio slaptažodžio prisijungimo (ADR-0007); joks kodas į ją nebeįrašo. `users` iš to paties laikotarpio išlaiko `password_hash` ir `verified_at`.
- `schema_migrations`, nepavaizduota: pritaikytos migracijos su kontrolinėmis sumomis; ją tvarko migracijų vykdyklė.

Visos lentelės yra `STRICT`, išskyrus `events`, sukurtą migracijoje 001, ir `schema_migrations`. Kiekvienas ryšys veikia su `journal_mode = WAL`, `synchronous = NORMAL`, `foreign_keys = ON` ir `busy_timeout = 5000` ([`db.ts`](../../../db/src/db.ts)): skaitytojai niekada neblokuoja vienintelio rašytojo, o įrašytas (committed) pikselis išlieka net nulūžus procesui. Su `synchronous = NORMAL` dingus VM maitinimui gali būti prarasti paskutiniai commit, bet failas niekada nesugadinamas.

Pirmoje diagramoje parodytos lentelės, kurios nurodo viena į kitą, antroje – trys nustatymų lentelės, kurių kiekviena turi po vieną eilutę (`id = 0`) ir į nieką nenurodo.

```mermaid
---
config:
  er:
    useMaxWidth: false
---
erDiagram
    users ||--o{ events : "deda"
    palette ||--o{ events : "spalva"
    users ||--o{ admin_log : "administratorius, taikinys"
    users ||--o{ canvas_locks : "sukūrė, pašalino"
    users {
        INTEGER id PK
        TEXT clerk_user_id UK
        TEXT email UK
        TEXT role
        INTEGER banned_at
        TEXT ban_reason
        INTEGER deleted_at
        INTEGER created_at
    }
    palette {
        INTEGER color_id PK
        TEXT text
    }
    events {
        INTEGER id PK
        INTEGER user_id FK
        INTEGER color_id FK
        INTEGER position
        INTEGER timestamp
        TEXT request_id
    }
    admin_log {
        INTEGER id PK
        INTEGER admin_id FK
        TEXT action
        INTEGER target_user_id FK
        TEXT details
        INTEGER timestamp
    }
    canvas_locks {
        INTEGER id PK
        INTEGER x0
        INTEGER y0
        INTEGER x1
        INTEGER y1
        INTEGER created_by FK
        INTEGER removed_by FK
        INTEGER removed_at
    }
```

```mermaid
---
config:
  er:
    useMaxWidth: false
---
erDiagram
    canvas {
        INTEGER id PK
        INTEGER width
        INTEGER height
    }
    settings {
        INTEGER id PK
        INTEGER pixel_cooldown_ms
    }
    canvas_snapshot {
        INTEGER id PK
        INTEGER last_event_id
        INTEGER last_event_at
        INTEGER width
        INTEGER height
        BLOB pixels
        INTEGER saved_at
    }
```

## Frontend

Puslapis – Vue 3 programa iš dviejų sluoksnių: [`App.vue`](../../../frontend/src/App.vue) pagal Clerk būseną ir `GET /api/auth/me` nusprendžia, kurį ekraną rodyti, o [`CanvasPage.vue`](../../../frontend/src/CanvasPage.vue) laiko drobės būseną ir sujungia komponentus. Komponentai tik piešia ir praneša apie paspaudimus.

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart TB
    main["main.ts<br/>Clerk raktas, Clerk įskiepis"]
    app["App.vue<br/>kuris ekranas"]
    auth["AuthScreen, SignUpScreen<br/>Clerk formos, atsisakymai"]
    page["CanvasPage.vue<br/>būsena ir sujungimas"]
    view["CanvasView<br/>slinkimas, mastelis, pasirinkimas"]
    over["SelectionRing, CellLoupe,<br/>BloomLayer, CoordsLabel"]
    bar["TopBar, PaletteDock,<br/>ActivityTicker, CanvasNotice"]
    api["api.ts<br/>HTTP, schemų patikros, pakartojimai"]
    live["live.ts<br/>jungtis, pakartotinis prisijungimas, apklausa"]
    cd["useCooldown.ts<br/>atgalinis skaičiavimas"]
    hist["HistoryDock<br/>timelapse.ts, historyCache.ts"]
    main --> app
    app --> auth
    app --> page
    page --> view
    view --> over
    page --> bar
    page --> api
    page --> live
    page --> cd
    page --> hist
```

**Ryšys su serveriu.** Atsidarydamas puslapis lygiagrečiai įkelia paletę, dydį ir drobę, o kartu ir pauzės būseną. Kiekvienas atsakymas ir kiekvienas realaus laiko pranešimas prieš naudojimą patikrinamas jo zod schema iš [`@mifplace/shared`](../../../shared/src/api.ts) – ta pačia schema, kuria serveris tikrina užklausas. `401` bet kurioje vietoje grąžina puslapį į prisijungimo ekraną.

**Piešimas.** Langeliai laikomi `<canvas>` elemente, kurio puslapyje nėra, po vieną pikselį langeliui. Puslapyje matomas `<canvas>` yra peržiūros srities (viewport) dydžio ekrano pikseliais, o [`showCanvas`](../../../frontend/src/canvas.ts) paslėptąjį nukopijuoja į jį vienu `drawImage` kvietimu esamu masteliu ir poslinkiu, išjungus glotninimą. Realaus laiko pikselis – tai vienas `fillRect` paslėptoje drobėje ir viena kopija. Mastelio keitimas CSS priemonėmis su `image-rendering: pixelated` Safari naršyklėje palikdavo langelius susiliejusius.

**Mastelis ir slinkimas.** Esant masteliui 1, visa drobė telpa peržiūros srityje; mastelį galima didinti iki 20 aplink pelės žymeklį (ratuku, 1,1 karto per žingsnį) arba tarp dviejų pirštų, kad po jais esanti vieta liktų nepajudėjusi. Vienu žymikliu drobė slenkama; jos negalima nutempti už matomos srities ([`view.ts`](../../../frontend/src/view.ts)).

**Pikselio dėjimas.** Paspaudimas pasirenka langelį, o antras paspaudimas ant jo, pikselio dėjimo mygtukas arba Enter padeda pikselį (FR-7). Puslapis jį nuspalvina tik tada, kai serveris jį priima, ir pradeda atgalinį skaičiavimą pagal atsakymą. Kol vyksta atgalinis skaičiavimas, puslapis nieko nesiunčia; serveris vis tiek atmestų.

**Režimas „Istorija“** (FR-20, MP-49). Laikrodžio mygtukas tą pačią drobę paverčia įvykių žurnalo grotuvu. Režimas skirtas tik administratoriams: kitiems mygtukas nerodomas, o `GET /api/history` jiems atsako `403 forbidden`. [`timelapse.ts`](../../../frontend/src/timelapse.ts) puslapis po puslapio skaito žurnalą iš `GET /api/history` ir laiko jį tipizuotuose masyvuose, po 16 baitų įvykiui; [`HistoryDock.vue`](../../../frontend/src/components/HistoryDock.vue) yra grotuvas: paleidimas ir sustabdymas, slankiklis, greitis, laikotarpis. Įvykiai taikomi identifikatorių tvarka, kaip juos atkuria serveris, todėl paskutinis kadras yra drobė tokia, kokia ji buvo, įskaitant administratorių atkūrimus. Kiekvienas kadras piešiamas kaip vienas vaizdas. [`historyCache.ts`](../../../frontend/src/historyCache.ts) žurnalo kopiją laiko IndexedDB dalimis po 50 000 įvykių, todėl kito apsilankymo metu serverio klausiama tik nuo kopijos kontrolinio taško; gavus `409` (iš atsarginės kopijos atkurta duomenų bazė identifikatorius išdavė iš naujo), kopija pakeičiama. Esant 1 000 000 įvykių, puslapis 20 puslapių išanalizuoja maždaug per 25 ms, ilgiausias kadras trunka mažiau nei 0,5 ms, o grįžimas atgal slankikliu – 2 ms.

## Diegimas

Produkcinė aplinka – vienas konteineris vienoje VM už Caddy ir Cloudflare; atvaizdą sukuria GitHub Actions, o serveris jį tik atsisiunčia (pull).

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart TB
    subgraph edge["Prieiga"]
        direction LR
        browser(["naršyklė"]) -->|"HTTPS"| cf["Cloudflare proxy"]
    end
    subgraph build["Surinkimas"]
        direction LR
        gh["GitHub Actions<br/>sujungus į main"] --> ghcr[("ghcr.io atvaizdas")]
    end
    subgraph vm["VM: 4 vCPU, 8 GB, prievadai 22, 80, 443"]
        direction LR
        caddy["Caddy<br/>TLS, zstd, gzip,<br/>antraštės"] -->|"127.0.0.1:3002"| app["konteineris app<br/>2 GiB, tik skaitymui,<br/>migracijos, node"]
        app --> vol[("tomas data<br/>mifplace.db")]
        vol -.->|"kopija prieš<br/>atnaujinimą"| bak[("backups/")]
    end
    edge -->|"HTTPS"| vm
    build -->|"docker compose pull"| vm
```

| Išteklius            | Reikšmė                                                                                            | Kodėl                                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| VM                   | 4 vCPU AMD EPYC-Genoa su KVM, 8 GB, bendra su Caddy                                                | Caddy TLS ir glaudinimas kainuoja daugiau nei Node: šuolio metu VM iki 210 % CPU                                   |
| Konteinerio atmintis | `mem_limit: 2048m`                                                                                 | Apkrovos testuose daugiausia buvo 340 MiB; likusi dalis skirta branduolio TCP buferiams lėtiems klientams (MP-164) |
| Konteinerio teisės   | `read_only`, `cap_drop: ALL`, `no-new-privileges`, naudotojas `node`, rašo tik į `/data`           | Užvaldytas procesas gali padaryti nedaug                                                                           |
| Prievadas            | `127.0.0.1:3002`                                                                                   | Docker apeina ufw; prievadas visose sąsajose būtų atviras be TLS ir be Cloudflare                                  |
| Kliento adresas      | Caddy pasitiki tik Cloudflare adresų intervalais, programa – tik Caddy (`TRUST_PROXY=uniquelocal`) | Ribos pagal IP skaičiuoja lankytojus, o ne Cloudflare serverius                                                    |
| Paleidimas           | Pirma migracijos, tada serveris; būsenos patikra `GET /health` kas 30 s                            | Naujas atvaizdas atsineša savo schemą                                                                              |
| Programos žurnalai   | `json-file`, 3 × 10 MB                                                                             | Pagal nutylėjimą Docker žurnalus laiko neribotai                                                                   |

Atnaujinant senasis konteineris sustabdomas prieš paleidžiant naująjį: svetainė kelias sekundes neveikia, bet du procesai niekada nerašo į tą patį failą (ADR-0005). Gavęs `SIGTERM`, serveris išsaugo drobę, uždaro visas WebSocket jungtis su kodu `1001`, o puslapiai vėl prisijungia ir gauna praleistus įvykius nuo savo kontrolinių taškų. Migracijos vykdomos tik pirmyn, todėl prieš atnaujinimą, kuris atneša migraciją, instrukcija liepia nukopijuoti duomenų bazę `better-sqlite3` tiesioginės atsarginės kopijos (online backup) funkcija ([Diegimo instrukcija](../appendices/deploy.md#atnaujinimas)).

Reguliarių atsarginių kopijų nėra. Vienintelės kopijos – tos, kurios daromos prieš atnaujinimą toje pačioje VM. Kasdienės atsarginės kopijos (MP-73) greitai tikriausiai nebus, o jei ji ir atsiras, taip pat liks šioje VM, todėl neapsaugos nuo pačios VM praradimo.

## Svarbiausi sprendimai

Toliau išvardyti sprendimai suformavo sistemą; ADR saugomi komandos Confluence erdvėje MP, skyriuje „Architecture decisions“.

| Sprendimas                                                                                                                 | Kodėl                                                                                                                                                                                                                                                                                     | Pasekmė                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Įvykių žurnalas – tiesos šaltinis** (ADR-0001, priimtas 2026-10-13)                                                      | Moderavimui, srities atkūrimui, langelio istorijai ir praleistų įvykių atsiuntimui po pakartotinio prisijungimo reikia praeities, o ne tik paveikslėlio                                                                                                                                   | Eilutės niekada neatnaujinamos; drobė atmintyje ir išsaugota drobė yra kopijos; žurnalas auga maždaug 51 baitu kiekvienam pikseliui                                                            |
| **Vienas procesas, vienintelis rašytojas, drobė atmintyje** (ADR-0005, priimtas 2026-10-29)                                | Taisyklės (pauzė, užraktai, paletė) egzistuoja vienoje vietoje, ir kiekvienas pakeitimas pasiekia realaus laiko srautą; procesų sinchronizuoti nereikia                                                                                                                                   | Antro egzemplioriaus negalima paleisti neperprojektavus sistemos; administravimo funkcijos yra to paties serverio maršrutai; išmatuota atsarga – maždaug 100 kartų didesnė už tikslą vienu CPU |
| **SQLite su WAL** (ADR-0006, priimtas)                                                                                     | Vienas failas, nereikia palaikyti atskiro serverio, skaitytojai niekada neblokuoja rašytojo; 2000 naudotojų pakanka kelių procentų vieno branduolio                                                                                                                                       | Atsarginė kopija – failo kopija; analitika, jei kada prireiks, vykdoma atskirai su kopija                                                                                                      |
| **WebSocket su 100 ms paketais** (ADR-0003, priimtas 2026-10-22)                                                           | Iš aštuonių kandidatų vienintelis be atviros rizikos: neveikiančius ir užstrigusius klientus aptinka pagal ping ir pong ir nepriklauso nuo HTTP/2                                                                                                                                         | Pakartotinis prisijungimas, praleistų įvykių atsiuntimas ir ribos – mūsų pačių kodas; kontrolinis taškas yra identifikatorius ir laiko žyma (rizika R2)                                        |
| **Apklausa kaip atsarginis būdas** (MP-163, 2026 m. gruodis)                                                               | Cloudflare atmeta WebSocket jungtis, kai iš vieno adreso jų yra daugiau nei apie 1400; auditorija už vieno NAT galėtų šią ribą viršyti                                                                                                                                                    | `GET /api/events` grąžina tą patį, ką jungtis gautų kaip praleistus įvykius; apklausą vykdantis puslapis pikselį pamato per 4 s                                                                |
| **Paprastas JSON perdavimui** (ADR-0004, priimtas)                                                                         | Skaitomas DevTools, viena zod schema abiem pusėms; gzip suglaudinta momentinė kopija užima 11,4 KiB                                                                                                                                                                                       | Didesnei drobei reikėtų kito momentinės kopijos formato (MP-63)                                                                                                                                |
| **Clerk, o ne savos paskyros ar VU SSO** (ADR-0008, 2026-12-12)                                                            | VU IT studentų projektų nejungia prie universiteto Entra ID prisijungimo (ADR-0002); mūsų pačių slaptažodžio prisijungimui (ADR-0007) kiekvienai registracijai reikėjo el. laiško, o pašto planas leido 50 laiškų per valandą, be to, jame nebuvo laukiančiųjų sąrašo paleidimui grupėmis | Mūsų kode nėra slaptažodžių ir el. pašto; po vieną vietinę eilutę kiekvienam žmogui; kiekvienas prisijungimas priklauso nuo išorinės paslaugos                                                 |
| **Ribos pagal naudotoją, o ne pagal IP** (MP-167)                                                                          | Universiteto Wi-Fi visą auditoriją pateikia vienu adresu                                                                                                                                                                                                                                  | Pagal IP skaičiuojamos tik užklausos be sesijos, puslapio failai ir webhook                                                                                                                    |
| **Momentinė kopija serializuojama kartą po kiekvieno pakeitimo** (MP-165) ir **vienas Buffer kiekvienam paketui** (MP-164) | 2000 puslapių įkėlimų šuolis ir lėti klientai buvo dvi vietos, kur kaina augo kartu su naudotojų skaičiumi                                                                                                                                                                                | Šuolio laikas sumažėjo perpus; lėti klientai kainuoja vieną kiekvieno paketo kopiją ir kartu ne daugiau kaip 64 MiB                                                                            |

ADR-0008 įformina perėjimą prie Clerk ir pakeičia ADR-0007. Studentų adresai dabar patenka dar vienai įmonei, ko ADR-0007 buvo išvengęs; privatumo politika (FR-26) Clerk nurodo kaip duomenų tvarkytoją.

### Kaip rinkomės karkasus

**Frontend.** Buvo palyginti Vue 3, Svelte 5, React, Preact ir grynas TypeScript. Pasirinkome Vue 3, nes komandai, kurios dauguma tik pradeda programuoti, juo lengviausia pradėti: šablonai beveik kaip įprastas HTML, viena komanda sukuria projektą su TypeScript ir testais, o kiekvieno komponento failas turi tą pačią struktūrą. Drobės ir WebSocket kodas rašomas kaip atskiras TypeScript kodas už Vue ribų, kad pikseliai nebūtų laikomi Vue reaktyviuose duomenyse. Vue naudojamas paletei, pauzės laikmačiui, prisijungimo langams ir istorijos grotuvui. Pelė ir paspaudimai valdomi vienodai naudojant Pointer Events.

**Backend web serveris.** Prieš pasirenkant buvo lygiagrečiai išbandyti trys backend variantai: serveris su grynu Node.js `http` moduliu, perrašymas su Fastify ir perrašymas su Express.js. Komanda pasirinko ir patvirtino Express.js (MP-65).
