# Kokybė

VU/place kokybė remiasi penkiais dalykais: 886 automatiniais testais, kurie vykdomi per kiekvieną pull request, padengimu, matuojamu per kiekvieną paleidimą, statinėmis patikromis per kiekvieną pull request, kiekvieno pull request peržiūra prieš sujungiant jį į `main` ir apkrovos testu, kuris išmatavo vieno proceso architektūros ribas, užuot jas spėjęs. Šiame skyriuje pateikti kiekvieno iš jų skaičiai ir dar neištaisyti defektai.

Toliau pateikti skaičiai išmatuoti 2026-12-14 su `main` kodu ties commit `44d7021` (Apple M5 Pro, Node 26.13.1; CI naudoja Node 24 iš `.nvmrc`).

## Testai

Visi testai parašyti su [Vitest](https://vitest.dev/) ir laikomi šalia kodo, kurį testuoja (`src/**/*.test.ts`). `npm test` repozitorijos šakniniame kataloge paeiliui paleidžia visų darbo sričių (workspace) testus. Visi 886 testai 78 failuose sėkmingi. Visas paleidimas realiu laiku truko 6 s.

| Darbo sritis | Kas tai                                                           | Testų failai |  Testai | Vitest trukmė |
| ------------ | ----------------------------------------------------------------- | -----------: | ------: | ------------: |
| `shared`     | API schemos (zod), drobės geometrija                              |            3 |      45 |         0,1 s |
| `db`         | SQLite prieiga, migracijos                                        |            3 |      63 |         0,2 s |
| `backend`    | Express serveris, WebSocket, paskyros, administravimas            |           30 |     360 |         3,0 s |
| `frontend`   | Vue programa                                                      |           35 |     366 |         0,8 s |
| `mcp`        | Tik skaitymui skirtas MCP serveris kūrimui                        |            1 |       8 |         0,3 s |
| `tools`      | Apkrovos testo, pradinių duomenų ir piktogramų skriptai, ši knyga |            6 |      44 |         0,3 s |
| **Iš viso**  |                                                                   |       **78** | **886** |               |

### Testų rūšys

Testai sąmoningai maži ir greiti: nė vienam testui nereikia tinklo paslaugos, naršyklės ar veikiančio duomenų bazės serverio. SQLite veikia atmintyje (`:memory:`). Clerk pakeistas mažu netikru paskyrų teikėju.

| Rūšis                      | Kaip veikia                                                                                                                                                   | Pavyzdys                                                                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vienetų                    | Gryna funkcija, be I/O                                                                                                                                        | `shared/src/position.test.ts`: "fromPosition is the reverse of toPosition for every cell"                                                                                  |
| Duomenų bazės ir migracijų | Tikrosios migracijos iš `db/migrations/` pritaikomos atmintyje veikiančiai SQLite duomenų bazei                                                               | `db/src/migrate.test.ts`: "rolls back a failing migration and keeps the previous version", "refuses a database newer than the code", "detects an edited applied migration" |
| HTTP su tikra programa     | `createApp()` sukuria tą pačią Express programą kaip produkcinėje aplinkoje, ji klausosi vietinio prievado, o testas siunčia tikras HTTP užklausas su `fetch` | `backend/src/pixels.test.ts`: "POST /api/pixels - a fractional position returns 400"                                                                                       |
| WebSocket                  | Tikras HTTP serveris ir tiesioginių atnaujinimų serveris, prie jų prijungti tikri `ws` klientai                                                               | `backend/src/live/live-server.test.ts`: "sends a stored pixel to every connected client, the sender included"                                                              |
| Užduoties priėmimo         | Visas reikalavimo scenarijus su tikra programa ir produkcinėmis numatytosiomis reikšmėmis                                                                     | `backend/src/rate-limit.test.ts`: "serves 1000 signed-in users opening the page and placing a pixel in one minute" (MP-167)                                                |
| Komponentų                 | Vue komponentas, prijungtas su `@vue/test-utils` [happy-dom](https://github.com/capricorn86/happy-dom) dokumente (tai nurodo 13 failų)                        | `frontend/src/components/PaletteDock.test.ts`: "reports the colour that was clicked"                                                                                       |
| Kliento logikos            | Puslapio API klientas ir tiesioginis ryšys su netikru `fetch` ir netikru WebSocket                                                                            | `frontend/src/live.test.ts`, `frontend/src/api.test.ts`                                                                                                                    |
| Įrankių                    | Apkrovos testo matavimai, patikrinti su įrašytais pavyzdžiais                                                                                                 | `tools/src/load/summary.test.ts`                                                                                                                                           |

HTTP maršruto testas trumpas. Šis testas iš `backend/src/pixels.test.ts` tikrina, kad serveris atmeta poziciją, kuri nėra sveikasis skaičius:

```ts
test('POST /api/pixels - a fractional position returns 400', async () => {
  const response = await fetch(`${BASE_URL}/api/pixels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pos: 1.5, colorIndex: 0 }),
  });
  assert.strictEqual(response.status, 400);
});
```

Nėra end-to-end testų tikroje naršyklėje, ir nė vienas testas neprisijungia per tikrą Clerk: abiem atvejais reikėtų Clerk testinių paskyrų ir naršyklės CI aplinkoje. Testavimas tikruose telefonuose dar neatliktas (MP-144, žr. [Žinomi apribojimai](#žinomi-apribojimai)).

## Padengimas

Eilučių padengimas produkto kode, kurį skaičiuoja Codecov, yra 94,6 %, ir kiekviena darbo sritis jį pateikia per kiekvieną CI paleidimą. `npm run test:coverage` paleidžia tuos pačius testus su V8 padengimu ir įrašo `<workspace>/coverage/lcov.info`; CI į [Codecov](https://codecov.io/gh/vu-mif-tldr/mifplace) įkelia po vieną ataskaitą kiekvienai darbo sričiai, kiekvieną su savo žyma (flag). `README.md` ženklelis rodo bendrą reikšmę.

| Darbo sritis | Eilutės, visi failai | Šakos, visi failai | Eilutės, kaip skaičiuoja Codecov | Šakos, kaip skaičiuoja Codecov |
| ------------ | -------------------: | -----------------: | -------------------------------: | -----------------------------: |
| `shared`     |               94,6 % |             80,0 % |                           94,6 % |                         80,0 % |
| `db`         |               93,7 % |             94,2 % |                           97,9 % |                         96,4 % |
| `backend`    |               84,4 % |             81,4 % |                           93,6 % |                         88,4 % |
| `frontend`   |               93,8 % |             89,7 % |                           94,5 % |                         90,1 % |
| `mcp`        |               76,2 % |            100,0 % |                          100,0 % |                        100,0 % |
| `tools`      |               34,6 % |             25,0 % |                           54,0 % |                         47,4 % |

„Kaip skaičiuoja Codecov“ neįtraukia failų, išvardytų `codecov.yml` skiltyje `ignore`: įėjimo taškų (`backend/src/server.ts`, `backend/src/boot.ts`, `frontend/src/main.ts`, `mcp/src/server.ts`) ir rankiniu būdu paleidžiamų skriptų (`tools/src/load/run.ts`, `seed-png.ts` ir kitų). Jie tik sujungia dalis ar paleidžia procesą, ir jų neįkelia joks vienetų testas. Penkiose produkto darbo srityse (`shared`, `db`, `backend`, `frontend`, `mcp`) tai sudaro 94,6 % eilučių ir 90,1 % šakų; skaičiuojant visus failus – 90,1 % ir 86,7 %. `tools` padengimas mažas, nes jo komandinės eilutės paleidikliai (apkrovos testo paleidiklis, šios knygos kūrimas) testuojami juos paleidžiant, o ne vienetų testais.

Codecov padengimą taip pat skaido pagal sistemos dalis (`component_management` faile `codecov.yml`: HTTP API, tiesioginiai atnaujinimai, saugykla, paskyros, drobės sąsaja, API klientas, MCP serveris, kūrimo įrankiai). Prie kiekvieno pull request jis parašo komentarą su pakeistų eilučių padengimu; joms keliamas tikslas – 70 %. Codecov patikros yra informacinės: jos neblokuoja sujungimo. CI taip pat įkelia JUnit ataskaitas į Codecov Test Analytics, kuris išvardija nepavykusius, nestabilius (flaky) ir lėtus testus.

## Nuolatinė integracija

Kiekvienas pull request vykdo tas pačias patikras kaip kūrėjo `npm run check`, taip pat kūrimą (build), padengimą, priklausomybių auditą, kodo skenavimą ir automatinę kodo peržiūrą. Keturi GitHub Actions darbo srautai yra kataloge `.github/workflows/`; CodeQL veikia pagal GitHub numatytąją konfigūraciją (default setup).

```mermaid
%%{init: {"flowchart": {"rankSpacing": 30, "nodeSpacing": 18, "padding": 6}, "themeVariables": {"fontSize": "17px"}}}%%
flowchart LR
    PR(["Pull<br/>request"]) --> CHK["CI: patikros,<br/>kūrimas, testai"]
    PR --> SEC["Auditas,<br/>CodeQL"]
    PR --> AI["Claude<br/>peržiūra"]
    CHK --> HUM("Komandos<br/>peržiūra")
    SEC --> HUM
    AI --> HUM
    HUM -->|"sujungimas"| MAIN[("main")]
    MAIN --> IMG["Atvaizdas<br/>publikuotas"]
    IMG -.->|"rankiniu būdu"| REL["Versija<br/>X.Y.Z"]
```

| Darbo srautas                                 | Kada vykdomas                                                                   | Ką daro                                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| CI (`ci.yml`), darbas „Typecheck, lint, …“    | kiekvienas pull request, kiekvienas push į `main`                               | `npm ci`, tipų tikrinimas, lint, formato patikra, kūrimas, testai su padengimu, įkėlimai į Codecov (padengimas ir JUnit). Laiko riba 10 min. |
| CI (`ci.yml`), darbas „Dependency audit“      | tas pats                                                                        | `npm audit --audit-level=high`: nepavyksta radus žinomą didelio ar kritinio lygio pažeidžiamumą                                              |
| Docker image (`docker.yml`)                   | pull request, keičiantys Dockerfile ar priklausomybes; kiekvienas push į `main` | Sukuria produkcinį atvaizdą platformai `linux/amd64`; šakoje `main` publikuoja jį GitHub Container Registry kaip `main` ir `sha-<commit>`    |
| Release (`release.yml`)                       | rankiniu būdu, šakoje `main`                                                    | Jau publikuotą paskutinio `main` commit atvaizdą pažymi žymomis `X.Y.Z` ir `X.Y` (neperkuriant) ir sukuria GitHub release `vX.Y.Z`           |
| Claude Code Review (`claude-code-review.yml`) | kiekvienas atidarytas, atnaujintas ar iš naujo atidarytas pull request          | Paleidžia Claude Code įskiepį `code-review` visam pull request ir paskelbia radinius kaip komentarus prie eilučių                            |
| CodeQL (GitHub numatytoji konfigūracija)      | kiekvienas pull request, kiekvienas push į `main`, kas savaitę                  | JavaScript, TypeScript ir darbo srautų failų statinė saugumo analizė                                                                         |

Dešimt CI paleidimų šakoje `main` prieš 2026-12-14 truko nuo 1,5 iki 2,3 minutės kiekvienas; Docker atvaizdo kūrimas truko apie 1 minutę.

## Kodo peržiūra ir šakos

Joks pakeitimas nepatenka į `main` be pull request ir pritariančios peržiūros. Šaka `main` GitHub apsaugota šiomis taisyklėmis:

- reikalingas pull request su **viena pritariančia peržiūra**; naujas push panaikina ankstesnį pritarimą;
- prieš sujungiant turi būti išspręstos visos peržiūros diskusijos;
- force push ir `main` ištrynimas neleidžiami;
- taisyklės galioja ir repozitorijos administratoriams; viena prižiūrėtojo paskyra gali apeiti peržiūros reikalavimą.

Kiekviena užduotis gauna savo trumpalaikę šaką (`feature/…`, `fix/…`, `docs/…`, dažniausiai su Jira raktu, pvz., `…/MP-164-ws-buffer-memory`) ir vieną pull request; po sujungimo šaka ištrinama. Iki 2026-12-14 buvo sujungti 122 pull request. Peržiūrėtojas pull request mato CI rezultatą, Codecov komentarą ir automatinės peržiūros komentarus prie eilučių. Kūrėjų darbo eiga aprašyta priede [Kūrėjo vadovas](../appendices/development.md#pull-request-ir-ci).

## Statinės patikros

Trys įrankiai patikrina kodą dar prieš paleidžiant testus. Kiekvienas vykdomas kiekvienai darbo sričiai, ir CI nepavyksta, jei nepavyksta bent vienas iš jų.

| Patikra      | Įrankis ir nustatymai                                                                                                                                                                     | Komanda                |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Tipai        | TypeScript 6 su `"strict": true` (`tsconfig.base.json`), `vue-tsc` Vue failams. API tipai gaunami iš zod schemų darbo srityje `shared`, todėl backend ir puslapis naudoja vieną kontraktą | `npm run typecheck`    |
| Lint         | ESLint 10 su rekomenduojamomis ESLint ir `typescript-eslint` taisyklėmis; nenaudojami kintamieji ir `any` yra įspėjimai (`eslint.shared.mjs`)                                             | `npm run lint`         |
| Formatavimas | Prettier 3 (`.prettierrc`: viengubos kabutės, 100 simbolių eilutėje), tiek kodui, tiek Markdown                                                                                           | `npm run format:check` |

2026-12-14 visos trys patikros praėjo be klaidų ir įspėjimų. Visų šešių darbo sričių tipų tikrinimas truko 4 s.

## Našumas

Apkrovos testas parodė, kad vienas Node procesas viename CPU su didele atsarga aptarnauja 2000 naudotojų. Jis rado vieną silpnąją vietą – visų naudotojų puslapio įkėlimą vienu metu, kurios trukmė vėliau sumažinta perpus (MP-165). Visa ataskaita – D priedas [Apkrovos testo ataskaita](../appendices/load-test.md); šis skyrius yra jos santrauka.

**Apkrovos modelis** (MP-66): 2000 naudotojų, kiekvienas deda po vieną pikselį per minutę (tiek leidžia pauzė), iš viso 32,8 pikselio per sekundę. Kiekvienas naudotojas puslapį įkelia vieną kartą; visi 2000 jį perkrauna tuo pačiu metu, kaip po diegimo; visi 2000 puslapių laiko atvirą WebSocket ryšį. Tai keturis kartus daugiau nei 500 ryšių ir daugiau nei 25 pikseliai per sekundę pagal NFR-3. Įrankis – [k6](https://grafana.com/docs/k6/latest/); serveris – produkcinis build su produkcinėmis ribomis. Testai vykdyti su vietiniu procesu, su Docker, apribotu iki 1 CPU ir 1 GiB, ir su produkcine VM per Cloudflare ir Caddy.

| Matas                                         | Tikslas                | Išmatuota                                                                   |
| --------------------------------------------- | ---------------------- | --------------------------------------------------------------------------- |
| `POST /api/pixels` p95, 2000 naudotojų, 1 CPU | mažiau nei 100 ms      | 2,5 ms; 28,6 ms su 2000 atvirų WebSocket ryšių                              |
| `POST /api/pixels` p95 VM, nuo galo iki galo  | mažiau nei 100 ms      | 48,2 ms, iš jų apie 40 ms – tinklas iki VM                                  |
| Nepavykusios užklausos, pastovi apkrova       | nė vienos              | nė vienos                                                                   |
| Pikselio pristatymas kitiems puslapiams, p95  | mažiau nei 5 s (NFR‑1) | 61 ms su 2000 ryšių 1 CPU                                                   |
| CPU pastoviai apkrovai                        | nenustatyta            | 8 % vieno branduolio; 22 % su 2000 ryšių                                    |
| Pikselių kelio atsarga                        | nenustatyta            | 3200 pikselių per sekundę su 2000 ryšių, apie 100 kartų daugiau nei apkrova |

Pikselio delsa visose konfigūracijose lieka gerokai mažesnė už tikslą:

```mermaid
%%{init: {"xyChart": {"width": 760, "height": 340}, "themeVariables": {"xyChart": {"plotColorPalette": "#7a003f, #e0a100", "backgroundColor": "#ffffff"}}}}%%
xychart-beta
    title "POST /api/pixels p95 (ms), tikslas 100 ms"
    x-axis ["Docker, pastovi", "Docker, 2000 ryšių", "VM, pastovi", "VM, 1400 ryšių"]
    y-axis "p95 delsa (ms)" 0 --> 120
    bar [2.5, 28.6, 48.2, 87.1]
    line [100, 100, 100, 100]
```

Stulpeliai – išmatuotas p95, linija – tikslas. VM skaičiai apima apie 40 ms tinklo delsos tarp testavimo kompiuterio ir VM.

**Silpnoji vieta: visi puslapiai vienu metu (MP-165).** Kai visi 2000 puslapių įkeliami tuo pačiu metu, vienintelis įvykių ciklas (event loop) būna užimtas apie sekundę. Iki MP-165 didžioji to laiko dalis tekdavo `GET /api/canvas`, kuris kiekvienai užklausai iš naujo sudarydavo ir serializuodavo 16 384 langelius. Nuo MP-165 serveris drobės momentinę kopiją serializuoja ir suglaudina gzip vieną kartą po kiekvieno pakeitimo ir kiekvienai užklausai siunčia tuos pačius baitus. To paties šuolio metu (Docker, 1 CPU, po du paleidimus) puslapiai buvo visiškai įkelti maždaug dvigubai greičiau, o ciklas buvo užblokuotas perpus trumpiau:

```mermaid
%%{init: {"xyChart": {"width": 760, "height": 340}, "themeVariables": {"xyChart": {"plotColorPalette": "#7a003f, #e0a100", "backgroundColor": "#ffffff"}}}}%%
xychart-beta
    title "2000 puslapių įkėlimų vienu metu, Docker 1 CPU (ms)"
    x-axis ["Prieš, paleidimas 1", "Prieš, paleidimas 2", "MP-165, paleidimas 1", "MP-165, paleidimas 2"]
    y-axis "Milisekundės" 0 --> 1600
    bar [1452, 1560, 741, 986]
    line [1378, 1548, 679, 932]
```

Stulpeliai – puslapio įkėlimo p95, linija – kiek laiko buvo užblokuotas įvykių ciklas.

**WebSocket eilių atmintis (MP-164).** Esant lėtiems klientams, kiekvienas iš 2000 ryšių laikė savo kiekvieno eilėje laukiančio paketo kopiją, kiekvienam simboliui rezervuodamas tris baitus. Atkartojamame teste tai užėmė 606–741 MiB Buffer objektų. Nuo MP-164 serveris kiekvieną paketą paverčia vienu Buffer ir jį siunčia visiems ryšiams: tame pačiame teste – 1–4 MiB Buffer objektų, RSS 119–139 MiB vietoj 413–731 MiB. Dabar visas eiles kartu riboja biudžetas `WS_MAX_BUFFERED_TOTAL` (64 MiB). Konteinerio riba padidinta nuo 1 iki 2 GiB, kad liktų vietos branduolio TCP buferiams.

**Cloudflare riba ir apklausa kaip atsarginis būdas (MP-163).** VM aplinkoje Cloudflare iš vieno kliento adreso priėmė tik apie 1300–1480 WebSocket ryšių, o likusiems pats atsakė `503`. Su tuo galėtų susidurti auditorija už vieno universiteto NAT adreso. Nuo MP-163 puslapis, kurio ryšys atmetamas tris kartus, vietoj to kas 2–4 s apklausia `GET /api/events` ir kas 30–60 s vėl bando prisijungti per WebSocket. Vietiniame teste, kai 600 iš 2000 naudotojų buvo atmesti, visi naudotojai buvo aptarnauti ir nė vienas įvykis nepraleistas; seniausias apklausos būdu gautas įvykis buvo ne senesnis kaip 4,0 s, t. y. neviršijo NFR-1 nustatytų 5 s. Produkcinėje VM per Cloudflare iš eduroam 2026-12-15 Cloudflare praleido visus 2000 ryšių, o kai ryšius virš 1400 atmetė pats apkrovos serveris, 600 naudotojų apklausė per Cloudflare iš vieno adreso be nė vienos nepavykusios apklausos; seniausias įvykis p95 – 4,1–4,2 s ([Paleidimas VM](../appendices/load-test.md#paleidimas-vm)).

## Žinomi apribojimai

Šie defektai ir spragos žinomi, bet dar neištaisyti. Kiekvienam yra užduotis Jira (projektas MP); GitHub Issues nenaudojami, ir ten nėra nė vienos atviros.

| Užduotis | Apribojimas                                                                                                                                                                                                                                                 | Poveikis                                                                                                                            |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| MP‑73    | Nėra reguliarių atsarginių kopijų už serverio ribų. Duomenų bazė kopijuojama rankiniu būdu prieš kiekvieną atnaujinimą ([Eksploatavimas ir saugumas](operations.md#atsarginės-kopijos-ir-atkūrimas))                                                        | NFR-5 (kasdienė atsarginė kopija, laikoma ne serveryje) neįvykdytas                                                                 |
| MP‑163   | eduroam išmatuotas tik viename pastate (MIF, vienas IPv4 adresas, IPv6 nėra); kiti pastatai ir piko valanda neišmatuoti. Iš ten Cloudflare 2000 ryšių neatmetė, iš namų atmetė virš 1295–1481. Užduotis uždaryta 2026-12-16, tolesni matavimai neplanuojami | Kur riba galioja, dalį auditorijos aptarnauja apklausa, o ne WebSocket: per Cloudflare seniausias apklaustas įvykis p95 – 4,1–4,2 s |
| MP‑157   | Mažuose telefonuose lupa uždengia pasirinktą langelį; antras bakstelėjimas pasirenka gretimą langelį, užuot padėjęs pikselį                                                                                                                                 | Mažuose ekranuose pikselis gali atsidurti per vieną langelį šalia                                                                   |
| MP‑160   | Kai kurie lietimo taikiniai telefonuose (spalvų laukeliai, atsijungimas) mažesni nei 44 px                                                                                                                                                                  | Telefone į juos sunkiau pataikyti                                                                                                   |
| MP‑144   | Puslapis dar neišbandytas tikrame iPhone ir tikrame Android telefone                                                                                                                                                                                        | Gali likti tik telefonuose pasireiškiančių defektų                                                                                  |
| MP‑152   | Nėra administravimo puslapio: administratoriai kreipiasi į `/api/admin` iš naršyklės konsolės ([Administratoriaus vadovas](admin-guide.md))                                                                                                                 | Administravimui reikia šiek tiek techninių įgūdžių                                                                                  |
| MP‑46    | Nėra klaidų stebėsenos ar perspėjimų: `GET /health` praneša `degraded` ir priežastį, bet niekas jo nestebi iš išorės (MP-169)                                                                                                                               | Sutrikimą pastebi žmonės, o ne perspėjimas                                                                                          |
| MP‑45    | Diegimas yra rankinis žingsnis serveryje, atliekamas publikavus atvaizdą; automatizuoti nebus (Won't fix, projektas baigiamas)                                                                                                                              | Versijai išleisti reikia serverio savininko                                                                                         |
| MP‑63    | `GET /api/canvas` kiekvieną langelį siunčia kaip JSON: 38 KiB drobei 128×128, apie 244 kartus daugiau drobei 2000×2000                                                                                                                                      | Daug didesnei drobei pirmiausia reikia kompaktiško formato                                                                          |
| nėra     | Content-Security-Policy tik draudžia įterpimą į rėmelius (`frame-ancestors 'none'`); išsamią politiką pirmiausia reikia išbandyti su frontend (`deploy/Caddyfile`)                                                                                          | Jei atsirastų tarpvietinio scenarijaus (XSS) klaida, CSP jos nesuvaldytų                                                            |
| nėra     | Šakos apsauga reikalauja peržiūros, bet ne sėkmingų CI patikrų (status checks): nepavykęs CI matomas pull request, bet neužrakina sujungimo mygtuko                                                                                                         | Peržiūrėtojas prieš pritardamas turi pažiūrėti į CI rezultatą                                                                       |
