# Apkrovos testo ataskaita

Kiek žmonių gali aptarnauti vieno proceso architektūra (Node, SQLite WAL režimu, drobė atmintyje, ADR-0005) – išmatuota, o ne įvertinta (MP-66). Apkrovos modelis: 2000 naudotojų, kiekvienas deda po vieną pikselį per minutę (tiek trunka pauzė), kiekvienas vieną kartą įkelia puslapį, po diegimo visi 2000 tuo pačiu metu perkrauna puslapį, o 2000 puslapių laiko atvirą WebSocket ryšį.

## Trumpai

Išmatuota 2026-12-13 kompiuteryje Apple M5 Pro: serveris veikė kaip vietinis procesas ir Docker konteineryje, apribotame iki vieno CPU ir 1 GiB (tokie tada buvo programos konteinerio apribojimai produkcinėje VM; nuo MP-164 – 2 GiB); išsamiau – [Rezultatai](#rezultatai). 2026-12-14 pagrindiniai scenarijai dar kartą paleisti produkcinėje virtualiojoje mašinoje (VM) per Cloudflare ir Caddy ([Rezultatai virtualiojoje mašinoje](#rezultatai-virtualiojoje-mašinoje)).

- **Tikslas pasiektas su didele atsarga.** 2000 naudotojų, dedančių po pikselį per minutę (32,8 per sekundę), kai visi jau įkėlė puslapį: `POST /api/pixels` p95 2,5 ms ir p99 5,4 ms viename CPU (tikslas: p95 iki 100 ms), nė vienos nepavykusios užklausos, vidutiniškai 8 % branduolio. Kai dar atviri ir 2000 WebSocket ryšių: p95 28,6 ms, 22 % branduolio, pristatytas kiekvienas įvykis, p95 61 ms nuo jo įrašymo.
- **Pirmoji silpnoji vieta – perkrovimo šuolis, ne pikseliai.** 2000 tuo pačiu metu įkeliamų puslapių užima vienintelį įvykių ciklą (event loop) 0,8–1,2 s, didžiąja dalimi – `GET /api/canvas`, kuris kiekvienai užklausai iš naujo sudaro ir serializuoja 16 384 langelius. Viename CPU paskutinis iš 2000 puslapių buvo įkeltas po 1,3 s per jau atviras jungtis ir po 5,1 s, kai 2000 naudotojų tuo pačiu metu dar ir atidarinėjo TCP jungtis. Nepavyko nė viena užklausa; kol tai trunka, pikseliai ir WebSocket paketai laukia. Nuo MP-165 momentinė kopija serializuojama ir suglaudinama gzip vieną kartą po kiekvieno pakeitimo: puslapiai įkeliami maždaug dvigubai greičiau, o ciklas sustoja 0,7–0,9 s vietoj 1,4–1,5 s ([po MP-165](#po-mp-165-momentinė-kopija-vieną-kartą-po-kiekvieno-pakeitimo)).
- **Pikselių kelio atsarga – maždaug 100 kartų** viename CPU: be pauzės jis padėjo 3200 pikselių per sekundę su visais 2000 atvirų WebSocket ryšių (p95 51 ms, be klaidų, nepraleistas nė vienas įvykis) ir 6400 per sekundę be jų. Virš šios ribos pikseliai stoja į eilę, o ne žlunga; su WebSocket ryšiais tada atmintis auga link 1 GiB ribos (išeinantys WebSocket buferiai, žr. tolesnius darbus).
- **Duomenų bazė su indeksais auga maždaug 51 baitu kiekvienam įvykiui:** 137 MiB per parą, jei visi 2000 naudotojų dėtų pikselį kas minutę visą parą, 27 MiB per parą, jei tai darytų penktadalis jų.
- **Paleidžiant žurnalas skaitomas po 0,24 µs vienam įvykiui** viename CPU: 0,26 s milijonui įvykių, 2,4 s dešimčiai milijonų. Para, kai aktyvūs visi 2000 naudotojų (2,8 milijono įvykių), prideda 0,7 s. Nuo MP-166 tai tik pirmasis paleidimas: serveris išsaugo drobę ir vėliau paleidžiamas iš jos per 0,2 ms, kai žurnale dešimt milijonų įvykių, ir dar maždaug per 2 ms atkuria ne daugiau kaip 10 000 įvykių nuo paskutinio išsaugojimo.
- **Momentinė kopija** 128×128 drobės yra 38,1 KiB JSON, 11,2 KiB po gzip (ją suglaudina Caddy); kai serveris neapkrautas, ji pateikiama per 3–11 ms.
- **MP-88:** 50 WebSocket ryšių gavo kiekvieną įvykį, pristatymo p95 105 ms (100 ms paketas), VM per Cloudflare – apie 126 ms; su 2000 ryšių p95 61 ms.
- **VM** tikslas pasiekiamas nuo galo iki galo (`POST /api/pixels` p95 48 ms iš testavimo kompiuterio, iš jų apie 40 ms – tinklas), o perkrovimo šuolis trunka 7,8 s, jį riboja visa VM (Caddy TLS ir glaudinimas, tada Node). **Cloudflare leidžia vienam kliento adresui laikyti tik apie 1300–1480 WebSocket ryšių**, o likusiems pats atsako `503`: tai rizika, jei daug studentų jungiasi už vieno universiteto NAT (MP-163). Iš eduroam 2026-12-15 jis du kartus praleido visus 2000, o 600 naudotojų, apklausiančių iš vieno adreso (ryšius virš 1400 atmetė pats apkrovos serveris), gavo kiekvieną įvykį be nė vienos nepavykusios apklausos ([paleidimas VM](#paleidimas-vm)).

## Kaip paleisti

Scenarijus vykdo [k6](https://grafana.com/docs/k6/latest/): macOS sistemoje – `brew install k6` (kitoms sistemoms – [k6 diegimo puslapis](https://grafana.com/docs/k6/latest/set-up/install-k6/)). Docker reikia tik su `--docker`. Iš repozitorijos šakninio katalogo:

```bash
npm run load -- steady                 # the 2000 users for 3 minutes
npm run load -- steady --docker        # the same with the server in 1 CPU and 1 GB
```

`npm run load` sukompiliuoja backend (`shared`, `db`, `backend`), pirmą kartą užpildo duomenų bazę pradiniais duomenimis, paleidžia serverį, paleidžia k6, sustabdo serverį ir išspausdina rezultatą tokiomis lentelėmis kaip toliau. Viskas lieka kataloge `data/load/` (git jį ignoruoja): užpildytos duomenų bazės ir `results/<date>-<scenario>/` su `result.md`, `result.json`, k6 santrauka `k6.json`, serverio matavimais `samples.json` ir jo žurnalu `server.log`. Paleidimas trunka tiek, kiek scenarijus, ir dar kelias sekundes; pirmasis dar užpildo duomenų bazę (2 s milijonui įvykių).

| Scenarijus | Kas vyksta                                                                                                                                                                                                                            | Sėkmės kriterijai (k6 slenksčiai)                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `steady`   | Kiekvienas aktyvus naudotojas vieną kartą įkelia puslapį (`GET /api/auth/me`, tada kartu `/api/palette`, `/api/canvas/size`, `/api/canvas`, `/api/cooldown`), paskui kas 61 s padeda pikselį                                          | `POST /api/pixels` p95 iki 100 ms, nė vienos nepavykusios užklausos                                                                                                                   |
| `spike`    | Visi naudotojai įkelia puslapį tuo pačiu metu                                                                                                                                                                                         | nėra: rezultatas – laikas, per kurį įkeliamas paskutinis puslapis                                                                                                                     |
| `live`     | Kiekvienas naudotojas laiko atvirą WebSocket ryšį (`/api/ws`), aktyvieji deda pikselius kaip `steady`; su `--poll` naudotojas, kurio ryšys atmestas, vietoj jo apklausia `GET /api/events`                                            | kaip `steady`, be to, atsidaro kiekvienas ryšys (su `--poll`: kiekvienas naudotojas aptarnaujamas ryšiu arba apklausa), nepraleistas nė vienas įvykis, pristatymo p95 iki 5 s (NFR-1) |
| `stress`   | Pikseliai be pauzės, didėjančio dažnio žingsniais (`--steps`, kiekvienas po `--step-s` sekundžių); su `--ws` – kol kiekvienas naudotojas laiko atvirą WebSocket ryšį                                                                  | nėra: rezultatas – kur auga vėlinimas arba k6 nebepasiekia prašomo dažnio                                                                                                             |
| `startup`  | Tik serverio paleidimas ir momentinės kopijos dydis, be k6: pirmasis paleidimas atkuria visą užpildytą žurnalą, tada serveris sustoja (išsaugodamas drobę) ir vėl paleidžiamas su ta pačia duomenų baze iš išsaugotos drobės (MP-166) |                                                                                                                                                                                       |

| Parinktis             | Numatyta                      | Reikšmė                                                                                                                                                                                            |
| --------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--users`             | 2000                          | Naudotojai duomenų bazėje ir scenarijuje                                                                                                                                                           |
| `--share`             | 1                             | Pikselius dedančių naudotojų dalis `steady` ir `live` scenarijuose (1: visi, visą laiką: 32,8 pikselio per sekundę)                                                                                |
| `--duration`          | `3m`                          | `steady` ir `live` trukmė (`90s`, `5m`)                                                                                                                                                            |
| `--cold`              | išjungta                      | `spike`: kiekvienas naudotojas savo TCP jungtį taip pat atidaro šuolio metu (žr. toliau)                                                                                                           |
| `--steps`, `--step-s` | `50,100,200,400,800,1600`, 30 | `stress`: kiekvieno žingsnio pikseliai per sekundę, sekundės vienam žingsniui                                                                                                                      |
| `--ws`                | išjungta                      | `stress`: tuo metu kiekvienas naudotojas laiko atvirą WebSocket ryšį                                                                                                                               |
| `--events`, `--size`  | 1000000, `128x128`            | Įvykių skaičius užpildytame žurnale, drobės dydis; kitas derinys užpildo kitą duomenų bazę                                                                                                         |
| `--sockets`           | visi naudotojai               | `live`, `stress --ws`: WebSocket ryšį laiko tik pirmieji n naudotojų (serveris priima 2000)                                                                                                        |
| `--delivery-p95`      | 5000                          | `live`: pristatymo slenkstis ms (MP-88 reikalauja 1000)                                                                                                                                            |
| `--poll`              | išjungta                      | `live`: naudotojas, kurio ryšys atmestas, kas 2–4 s apklausia `GET /api/events`, kaip tai daro puslapis (MP-163)                                                                                   |
| `--ws-limit`          | 2000                          | Vietinio serverio `WS_MAX_CONNECTIONS`: jei mažesnė už naudotojų skaičių, serveris atmeta ryšius su `503`, kaip daro Cloudflare                                                                    |
| `--docker`            | išjungta                      | Serveris Docker konteineryje su `--cpus` (1) ir `--memory` (`1g`): programos apribojimai iki MP-164                                                                                                |
| `--target`            | nėra                          | Vykdyti prieš jau veikiantį apkrovos serverį šiuo URL, užuot paleidus naują (žr. [Virtualiojoje mašinoje](#virtualiojoje-mašinoje))                                                                |
| `--machine`           | nėra                          | Su `--target`: serverio aparatinė įranga, nurodoma rezultatuose                                                                                                                                    |
| `--ip`                | bet kuris                     | `4` arba `6`: k6 pasiekia serverį tik per IPv4 arba tik per IPv6 (k6 `--dns policy=onlyIPv…`)                                                                                                      |
| `--port`              | 3100                          | Apkrovos serverio prievadas; su `--docker` jis įeina ir į atvaizdo bei konteinerio pavadinimą (`mifplace-load-<port>`), kad paleidimai iš dviejų git worktree skirtinguose prievaduose nesusidurtų |

Dalys yra kataloge `tools/`: `load/mifplace.js` (k6 scenarijai), `src/load/run.ts` (paleidiklis), `src/load/server.ts` (apkrovos serveris), `src/load/accounts.ts` (jo naudotojai), `src/load/seed.ts` (duomenų bazė), `src/load/probe.ts` ir `src/load/summary.ts` (matavimai), `load/Dockerfile`, `load/remote/` (paleidimas VM), `load/eduroam.sh` (universiteto tinklai, MP-163).

## Kas matuojama ir kaip

- **Serveris – produkcinis sukompiliuotas kodas** (`backend/dist`), paleidžiamas per tą pačią `startServer()` (`backend/src/boot.ts`) kaip ir `npm start`, su produkciniais numatytaisiais nustatymais: pauzė 60 s, užklausų ribos iš `rate-limits.ts`, `WS_BATCH_MS` 100, `WS_MAX_CONNECTIONS` 2000. Pauzę išjungia tik `stress`.
- **k6 prašo glaudinimo** (`Accept-Encoding: gzip, deflate, br, zstd`), kaip naršyklė. Tai svarbu tik per Caddy: be glaudinimo pirmasis šuolis VM perdavė 96 MB ir truko 27 s vietoj 7,8 s.
- **Naudotojai – ne Clerk naudotojai.** Clerk negali prijungti 2000 žmonių testui, todėl apkrovos serveris gauna kitą paskyrų tiekėją (`tools/src/load/accounts.ts`): `Authorization: Bearer load-17` yra Clerk naudotojas `load_17` su patvirtintu adresu `load-17@vu.lt`. Toliau veikia tikrasis kodas: kiekvienai užklausai ieškoma vietinio naudotojo eilutės, tikrinamas blokavimas ir domenas, pauzė ir ribos skaičiuojamos kiekvienam naudotojui. Apkrovos serveris atsisako pasileisti be `MIFPLACE_LOAD_TEST=1`, kurį nustato tik paleidiklis.
- **Kiekvienas naudotojas turėjo savo adresą** toliau aprašytuose paleidimuose: k6 jį siuntė antraštėje `X-Forwarded-For`, o serveris ja pasitikėjo (`TRUST_PROXY=loopback, uniquelocal`), kaip produkcinėje aplinkoje pasitiki Caddy, todėl ribos vienam IP kiekvieną naudotoją skaičiavo atskirai. Dėl to testas nepastebėjo ribų vienam IP: produkcinėje aplinkoje auditorija už vieno universiteto NAT jomis dalijosi, ir `GET /api/canvas` atmesdavo 21-ąjį to adreso puslapio įkėlimą per minutę. Nuo MP-167 prisijungusiųjų užklausos skaičiuojamos kiekvienam naudotojui, o k6 visus naudotojus siunčia iš vieno adreso (`10.0.0.1`), kaip auditorija už vieno NAT; žr. [Nuo MP-167](#nuo-mp-167-vienas-adresas-visiems).
- **Duomenų bazė** (`tools/src/load/seed.ts`) turi migracijų schemą, 2000 naudotojų ir milijono įvykių žurnalą: kiekvienas langelis nudažytas kartą, tada atsitiktiniai langeliai, spalvos ir naudotojai, po įvykį kas 150 ms iki laiko prieš dešimt minučių. Tai maždaug 42 valandos po 400 pikselių per minutę (aktyvus penktadalis iš 2000 naudotojų). Kiekvienas paleidimas pradedamas nuo jos kopijos.
- **Pikseliai** `steady` ir `live` scenarijuose: kiekvienas aktyvus naudotojas deda po vieną kas 61 s, sekunde ilgiau nei pauzė, kad k6 tvarkaraštis niekada neatneštų pikselio per anksti ir nepaverstų jo `429`. 2000 naudotojų sudaro 32,8 pikselio per sekundę. Kiekvienas pikselis turi savo `requestId`, kaip siunčia puslapis.
- **Netikėti atsakymai** skaičiuojami pagal tai, kokie jie buvo (`unexpected_answers` faile `mifplace.js`): pagal būseną (0, kai atsakymo visai nebuvo), pagal programos klaidos kodą iš JSON turinio (`cooldown`, `locked`, …; turinys saugomas tik `POST /api/pixels`, nes tik šias užklausas programa gali atmesti dėl savos priežasties) ir kiek atsakymų visai nebuvo programos JSON, t. y. buvo Cloudflare ar Caddy puslapis. Ataskaitos eilutė `unexpected answers` juos sumuoja, pvz., `150: 429 ×139, 503 ×9; the app's codes cooldown ×139; not from the app 9`. Paleidimai iki 2026-12-15 skaičiavo tik tai, kad užklausa nepavyko.
- **Serveris matuoja save** kartą per sekundę (`tools/src/load/probe.ts`): įvykių ciklo vėlavimą (`monitorEventLoopDelay`, tos sekundės p50/p99/max, atėmus 10 ms ėmimo intervalą), proceso CPU procentais nuo vieno branduolio, RSS ir V8 heap, atmintį už heap ribų (`external`) ir vien Buffer objektuose (`arrayBuffers`), WebSocket klientams eilėse laukiančius baitus, susumuotus per visus klientus, ir jų užimamą atmintį, bendrą paketą skaičiuojant vieną kartą (`GET /health` laukai `buffered` ir `bufferedMemory` skiltyje `WS`), duomenų bazės dydį su WAL. Streso lentelėje rodomos kiekvieno žingsnio didžiausios reikšmės: RSS, Buffer, WS eilės ir WS atmintis. Paleidžiamas serveris į žurnalą užrašo, kaip sukūrė drobę atmintyje ir kiek tai truko (`Canvas loaded up to event … from the whole log, N events …` arba `… from the canvas saved at event … and N events after it …`, taip pat ir produkcijos žurnale).
- **Pristatymas per WebSocket** – laikas nuo įvykio laiko žymos žurnale iki momento, kai k6 puslapis jį gauna, matuojamas pagal paskutinį kiekvieno pranešimo įvykį (ankstesni to paties paketo įvykiai laukė iki `WS_BATCH_MS` ilgiau). Vietoje serveris ir k6 naudoja tą patį laikrodį; su `--target` paleidiklis palygina serverio laikrodį su savuoju (geriausias iš penkių apsisukimų (round trip), taigi pusės apsisukimo tikslumu), ir k6 skirtumą pataiso. Puslapis taip pat skaičiuoja praleistus įvykius (tarpą tarp dviejų pranešimų).
- **Momentinė kopija** atsiunčiama kartą prieš scenarijų: matuojamas jos dydis kaip JSON ir po gzip bei zstd glaudinimo, kurį produkcinėje aplinkoje taiko Caddy (`encode zstd gzip` faile `deploy/Caddyfile`).

### Kas lieka už matavimo ribų

- **Clerk tarpinė programinė įranga (middleware).** Gamyboje kiekviena užklausa turi sesijos žetoną, kurį tikrina `@clerk/express`: parašo patikra su podėlyje laikomu raktu, be tinklo užklausos. Ji kainuoja milisekundės dalį kiekvienai užklausai ir čia nematuojama.
- **Cloudflare ir Caddy.** TLS, glaudinimo ir proxy prieš apkrovos serverį nėra, išskyrus paleidimą VM. 38 KiB momentinės kopijos glaudinimas – Caddy, ne backend CPU darbas.
- **Naršyklių TCP jungtys.** Gamyboje jas priima Caddy (Linux sistemoje klausymosi eilė (listen backlog) yra 4096) ir backend pasiekia savo jungtimis. Todėl `spike` scenarijuje 2000 naudotojų pirmiausia atidaro jungtis, paskirstytas per 3 sekundes, ir visi tuo pačiu momentu per jas įkelia puslapį; `--cold` leidžia jiems jungtis ir šuolio metu. macOS sistemoje šaltas šuolis praranda jungtis testavimo kompiuterio klausymosi eilėje (`kern.ipc.somaxconn` 128): k6 praneša `dial: i/o timeout`, o serveris nieko neužrašo – tai daugiau pasako apie nešiojamąjį kompiuterį nei apie backend.
- **Tikroji VM.** Docker paleidimai riboja serverį iki vieno CPU ir 1 GB, bet tas CPU yra toliau aprašyto kompiuterio branduolys, greitesnis už tipišką bendrai naudojamą VPS vCPU. Docker rezultatus reikia laikyti geriausiais VM rezultatais; toliau nurodyta atsarga pakankamai didelė, kad tai nebūtų svarbu. k6 veikia tame pačiame kompiuteryje, kituose branduoliuose.

## Virtualiojoje mašinoje

Tuos pačius scenarijus galima paleisti prieš produkcinę VM per visą grandinę, kurią naudoja naršyklė: Cloudflare, Caddy su TLS, VM CPU. Gamybinės programos jie neliečia: laikinas apkrovos serveris veikia šalia jos savo konteineryje, su savo duomenų baze, už laikino pavadinimo `load.vu.place`, kurį pasiekti gali tik testavimo kompiuteris (apkrovos serveris tiki kiekvienu, kuris pasako `Bearer load-<n>`). Clerk nedalyvauja ir nekeičiamas. Skriptai yra kataloge `tools/load/remote/`; `up.sh` ir `down.sh` vykdomi serveryje su sudo, kiti – testavimo kompiuteryje.

Kas keičiama ir kas tai atšaukia:

| Kur        | Pakeitimas                                                                                                                                                                                                               | Atšaukia                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Cloudflare | DNS įrašas `load.vu.place`, A, per proxy, į VM (159.195.39.88), komentaras "MP-66 load test, temporary"                                                                                                                  | to įrašo ištrynimas                                                                        |
| VM, Docker | atvaizdas `mifplace-load:remote`, konteineris `mifplace-load` adresu `127.0.0.1:3100` (programa) ir `:3101` (jos matavimai), atmintis 2 GiB kaip programos (iki MP-164 – 1 GiB)                                          | `down.sh`                                                                                  |
| VM, Caddy  | `load.vu.place` blokas `/etc/caddy/Caddyfile` pabaigoje tarp dviejų žymeklio eilučių, 403 kiekvienam adresui, išskyrus testavimo kompiuterio; failo kopija prieš pakeitimą – `/etc/caddy/Caddyfile.before-mifplace-load` | `down.sh` (grąžina kopiją, jei failas nuo to laiko nepakeistas, kitaip pašalina tik bloką) |
| VM, failai | naudotojo dk `~/mifplace-load/`: atvaizdas kaip tarball archyvas, `up.sh`, `down.sh`                                                                                                                                     | `cleanup.sh`                                                                               |

Caddy taip pat gauna sertifikatą pavadinimui `load.vu.place`, todėl pavadinimas patenka į viešus Certificate Transparency žurnalus; sertifikatas lieka Caddy saugykloje, nenaudojamas.

Šių paleidimų konteineryje ribos vienam IP buvo panaikintos (kiekvienas virtualusis naudotojas ateina iš vienintelio testavimo kompiuterio adreso per Cloudflare), o ribos vienam naudotojui ir 60 s pauzė liko produkcinės. Nuo MP-167 `up.sh` nieko nepanaikina: prisijungusiųjų užklausos skaičiuojamos kiekvienam naudotojui, o ribos – produkcinės. Apkrovos serveris tarp paleidimų išlaiko savo duomenų bazę, todėl paleidimas, kuris deda pikselius, turi prasidėti ne anksčiau kaip po 61 s nuo ankstesnio pikselius dėjusio paleidimo pabaigos, kitaip jo pirmieji pikseliai pataikys į naudotojų pauzę, likusią po ano paleidimo (repeticija, kuri to nepaisė, prarado 23 pikselius iš 3935 dėl `429`); `spike` ir `startup` pikselių nededa. `runs.sh` šias pertraukas išlaiko.

Cloudflare mato, kad visi virtualieji naudotojai ateina iš vieno adreso. HTTP apkrovą ir šuolį jis praleido, bet iš vieno adreso laiko tik apie 1300–1480 WebSocket ryšių, o į tolesnius atnaujinimus (upgrade) pats atsako `503` ([Rezultatai virtualiojoje mašinoje](#rezultatai-virtualiojoje-mašinoje)), todėl `live` VM su 2000 ryšių negali įvykdyti savo slenksčio; `--sockets 1400` lieka arti ribos, o `live --poll` tikrina puslapio atsarginį būdą ([Cloudflare WebSocket ryšių riba](#cloudflare-websocket-ryšių-riba-mp-163)).

Visa seka pirmiausia buvo išbandyta testavimo kompiuteryje: tas pats konteineris ir aplinka kaip `up.sh`, už Caddy konteinerio su tuo pačiu svetainės bloku (`403` bet kuriam kitam adresui), valdoma `runs.sh` su `--target`.

### Veiksmų seka

1. Testavimo kompiuteris: `bash tools/load/remote/prepare.sh` sukuria atvaizdą linux/amd64 platformai, nukopijuoja jį kartu su `up.sh` ir `down.sh` į serverio `~/mifplace-load` (ssh, be sudo) ir išspausdina 3 žingsnio komandą su testavimo kompiuterio adresu, kokį jį mato Cloudflare.
2. Cloudflare: sukurti DNS įrašą iš lentelės aukščiau.
3. Savininkas, serveryje: `sudo bash ~/mifplace-load/up.sh <address>` arba `up.sh --ws-limit 1400 <address>` – tada apkrovos serveris pats atmeta ryšius virš 1400 (žr. [paleidimas VM](#paleidimas-vm)). Skriptas įkelia atvaizdą, paleidžia konteinerį (šis pirmiausia užpildo 2000 naudotojų ir milijoną įvykių), prideda Caddy bloką, patikrina failą ir perkrauna Caddy; jei failas netinkamas, grąžina kopiją ir sustoja.
4. Testavimo kompiuteris: `curl https://load.vu.place/health` atsako `200`, o iš pačios VM (kitas adresas) – `403`; `https://vu.place/health` nepasikeitęs.
5. Testavimo kompiuteris: `bash tools/load/remote/runs.sh "<the VM>"` paleidžia `startup`, `live --users 50 --delivery-p95 1000` (MP-88), `spike`, `steady`, `steady --share 0.2` ir `live` prieš `https://load.vu.place`, su minėtomis pertraukomis: apie 17 minučių. Bet kuris pavienis paleidimas: `npm run load -- <scenario> --target https://load.vu.place --machine "<the VM>"`. MP-163 atveju vietoj to: `bash tools/load/remote/runs-poll.sh "<the VM>"` du kartus paleidžia `live --poll` per IPv4 ir, jei testavimo kompiuteris turi savo IPv6 adresą, kartą per IPv6: apie 8–12 minučių ([paleidimas VM](#paleidimas-vm)).
6. Savininkas, serveryje: `sudo bash ~/mifplace-load/down.sh`.
7. Cloudflare: ištrinti įrašą. Testavimo kompiuteris: `bash tools/load/remote/cleanup.sh` ištrina `~/mifplace-load` ir patikrina, kad `load.vu.place` nebeliko Caddyfile faile, neliko kopijos ir `vu.place` atsako.

**Sustabdyti galima bet kada** – k6 paspaudus Ctrl-C, tada atlikti 6 ir 7 žingsnius. `down.sh` sutvarko ir po nepavykusio ar nebaigto `up.sh`, o kur nėra ką atšaukti, nieko nedaro. Jei serveris jam nepasiekiamas per ssh, Caddy dalį atšaukia `sudo cp /etc/caddy/Caddyfile.before-mifplace-load /etc/caddy/Caddyfile && sudo systemctl reload caddy`, Docker dalį – `sudo docker rm -f mifplace-load`.

**Paleidimų metu reikia stebėti** `https://vu.place/health`: programa dalijasi VM su apkrovos serveriu. Scenarijus su 2000 naudotojų kelias minutes užima apkrovos serveriui vieną iš keturių branduolių, šuolis – sekundę ar dvi.

## Rezultatai

Visi išmatuoti 2026-12-13, k6 v2.4.0 tame pačiame kompiuteryje kaip ir serveris. Visa kiekvieno paleidimo išvestis – `result.md` kataloge `data/load/results/`.

| Kur          | Aparatinė įranga                                                                   | Node                  |
| ------------ | ---------------------------------------------------------------------------------- | --------------------- |
| Vietinis     | Apple M5 Pro, 18 branduolių, 48 GiB, macOS (Darwin 25.6.0), serveris kaip procesas | v26.13.1 darwin-arm64 |
| Docker 1 CPU | tas pats kompiuteris, OrbStack, konteineris apribotas `--cpus 1 --memory 1g`       | v24.24.0 linux-arm64  |

Kiekvieno paleidimo duomenų bazė: 2000 naudotojų, milijonas įvykių, drobė 128×128 (46,3 MiB).

### Pastovi apkrova ir tiesioginiai atnaujinimai

2000 naudotojų, 3 minutės: visi vieną kartą įkelia puslapį, tada aktyvieji kas 61 s deda pikselį. `live` scenarijuje visi 2000 dar ir laiko atvirą WebSocket ryšį.

| Paleidimas      | Kur      | Pikseliai | `POST /api/pixels` p50 / p95 / p99 / max ms | `GET /api/canvas` p95 ms | Nepavyko | CPU vid. / maks. % | Ciklo vėlavimas p99 ms | RSS MiB |
| --------------- | -------- | --------: | ------------------------------------------- | -----------------------: | -------: | ------------------ | ---------------------: | ------: |
| `steady`, 100 % | vietinis |      5902 | 1 / 1,8 / 4 / 22                            |                        2 |        0 | 6,2 / 16,5         |                     31 |     167 |
| `steady`, 100 % | Docker   |      5902 | 1,5 / 2,5 / 5,4 / 44,5                      |                      3,4 |        0 | 8,4 / 29,6         |                      5 |     164 |
| `steady`, 20 %  | vietinis |      1181 | 1,4 / 1,8 / 2,2 / 19                        |                      2,5 |        0 | 2,2 / 10,2         |                      3 |     162 |
| `steady`, 20 %  | Docker   |      1181 | 2,8 / 3,9 / 5,5 / 40,4                      |                      4,7 |        0 | 3,3 / 9,7          |                      5 |     160 |
| `live`, 100 %   | vietinis |      5902 | 0,9 / 13,5 / 21,3 / 36,9                    |                      1,9 |        0 | 17,9 / 46,3        |                     28 |     212 |
| `live`, 100 %   | Docker   |      5902 | 1,4 / 28,6 / 202 / 207                      |                      3,2 |        0 | 21,9 / 38,3        |                     44 |     180 |

WebSocket ryšiai `live` scenarijuje: atsidarė visi 2000, nė vienas neužsidarė anksčiau laiko, gauta 11 804 000 įvykių, nepraleistas nė vienas. Pristatymo p50 / p95 / p99 / max: 28 / 46 / 53 / 72 ms vietoje, 39 / 61 / 68 / 644 ms Docker aplinkoje. Kas 100 ms serveris siunčia vieną pranešimą 2000 ryšių; būtent tai pakelia pikselio p95 nuo 2,5 iki 28,6 ms. Apie 200 ms p99 Docker aplinkoje lemia `--cpus 1` CPU kvota (išnaudojęs savo dalį, konteineris sustabdomas iki kito 100 ms periodo), ne kodas: vietoje tas pats paleidimas turi 21 ms p99.

### Perkrovimo šuolis

2000 naudotojų tuo pačiu metu įkelia puslapį (`/api/auth/me`, tada kartu paletę, dydį, drobę ir pauzę).

| Paleidimas                     | Kur      | Puslapis p50 / p95 / paskutinis ms | `GET /api/canvas` p95 ms | Be atsakymo | Ciklas užblokuotas ms | CPU maks. % | RSS MiB |
| ------------------------------ | -------- | ---------------------------------- | -----------------------: | ----------: | --------------------: | ----------: | ------: |
| jungtys atidarytos iš anksto   | vietinis | 753 / 816 / 821                    |                      405 |           0 |                   777 |          84 |     229 |
| jungtys atidarytos iš anksto   | Docker   | 1033 / 1248 / 1280                 |                      552 |           0 |                  1192 |          81 |     189 |
| jungtys atidaromos šuolio metu | vietinis | 1189 / 8427 / 15 650               |                       47 |         684 |                    38 |          53 |     307 |
| jungtys atidaromos šuolio metu | Docker   | 2224 / 3218 / 5078                 |                     2548 |           0 |                    46 |          53 |     279 |

Šaltas šuolis macOS sistemoje praranda trečdalį jungčių paties testavimo kompiuterio klausymosi eilėje (`kern.ipc.somaxconn` 128, žr. aukščiau): k6 jų atsisako, kai baigiasi jungimosi laukimo laikas, o serveris jų niekada nemato. Docker aplinkoje (Linux, eilė 511) atvyksta kiekviena jungtis, kai kurios – po SYN pakartojimo po 1 ar 3 s; iš čia ir 5 s iki paskutinio puslapio. Gamyboje už Caddy backend mato šiltąjį atvejį: Caddy laiko naršyklių jungtis ir backend pasiekia savo jungtimis.

### Po MP-165: momentinė kopija vieną kartą po kiekvieno pakeitimo

`GET /api/canvas` dabar siunčia baitus, laikomus nuo paskutinio įvykio: JSON ir tą patį JSON, suglaudintą gzip (4 lygis, 11,4 KiB), sukuriamus per pirmąją užklausą po pakeitimo, todėl šuolis, kuris pikselių nededa, juos sukuria vieną kartą. Klientas, priimantis gzip (taip pat ir k6), juos gauna su `Content-Encoding: gzip`, o Caddy juos perduoda toliau, užuot glaudinęs iš naujo (patikrinta su Caddy 2.11.9).

Tas pats šuolis Docker aplinkoje (1 CPU, jungtys atidarytos iš anksto), du kartus su pakeitimu ir du kartus su ankstesniu kodu, vienas po kito 2026-12-14 tame pačiame kompiuteryje:

| Kodas     | Puslapis p50 / p95 / paskutinis ms | `GET /api/canvas` p95 ms | Be atsakymo | Ciklas užblokuotas ms |
| --------- | ---------------------------------- | -----------------------: | ----------: | --------------------: |
| prieš, 1  | 1320 / 1452 / 1459                 |                      570 |           0 |                  1378 |
| prieš, 2  | 1399 / 1560 / 3862                 |                      767 |           0 |                  1548 |
| MP-165, 1 | 599 / 741 / 867                    |                      158 |           0 |                   679 |
| MP-165, 2 | 864 / 986 / 1354                   |                      206 |           0 |                   932 |

Puslapis įkeliamas maždaug dvigubai greičiau, `GET /api/canvas` p95 – 3–4 kartus mažesnis, o ciklas užblokuotas maždaug perpus trumpiau. Jį vis dar blokuoja likusios iš 10 000 užklausų: Express, naudotojo paieška kiekvienai užklausai, ribos. Šie paleidimai svyruoja labiau nei ankstesni: tuo metu tame pačiame kompiuteryje Docker aplinkoje vyko kitas apkrovos testas. VM pakeitimas turėtų būti reikšmingesnis, nes ten Caddy glaudino 2000 momentinės kopijos egzempliorių (iki 210 % CPU); to dar neišmatuota.

### Be pauzės

`stress --ws`: pikseliai dedami tokiu greičiu, kokio prašoma, 30 s kiekvienam žingsniui, kol 2000 naudotojų laiko atvirą WebSocket ryšį. Žingsniai virš 1600 vykdyti su `--users 20000 --sockets 2000`: 2000 naudotojų negali padėti daugiau nei 2000 pikselių per sekundę, kai riba yra 60 per minutę vienam naudotojui.

| Prašyta px/s | Kur      | Padėta px/s | p50 / p95 / p99 ms | Nepavyko | Nepradėta | CPU vid. % | Ciklo vėlavimas p99 ms |
| -----------: | -------- | ----------: | ------------------ | -------: | --------: | ---------: | ---------------------: |
|           50 | vietinis |          50 | 1,1 / 19 / 26,6    |        0 |         0 |         22 |                     27 |
|          400 | vietinis |         400 | 0,3 / 13,3 / 21,7  |        0 |         0 |         24 |                     26 |
|         1600 | vietinis |        1600 | 0,2 / 23,8 / 32,9  |        0 |         0 |         30 |                     16 |
|         3200 | vietinis |        3200 | 1,1 / 30,1 / 55    |        0 |         0 |         48 |                     23 |
|         6400 | vietinis |        4808 | 22,4 / 218 / 469   |        0 |    47 768 |         59 |                     45 |
|           50 | Docker   |          50 | 1,8 / 34,8 / 202   |        0 |         0 |         25 |                     45 |
|          400 | Docker   |         400 | 0,4 / 22,1 / 36    |        0 |         0 |         20 |                     30 |
|         1600 | Docker   |        1600 | 0,4 / 25,3 / 38,7  |        0 |         0 |         33 |                     43 |
|         3200 | Docker   |        3192 | 10,9 / 51,4 / 83,4 |        0 |       247 |         61 |                     74 |
|         6400 | Docker   |        4176 | 160 / 533 / 4557   |        0 |    66 740 |         65 |                   2890 |

Iki 1600 pikselių per sekundę nebuvo nė vienos klaidos, ir kiekvienas įvykis pasiekė kiekvieną ryšį (p95 37 ms vietoje, 47 ms Docker aplinkoje). CPU apkrova ten beveik nepriklauso nuo dažnio: kaina – vienas pranešimas kas 100 ms kiekvienam iš 2000 ryšių, nesvarbu, ar jame 5, ar 160 įvykių.

Be WebSocket ryšių (`stress --users 20000`):

| Prašyta px/s | Kur      | Padėta px/s | p50 / p95 / p99 ms | Nepavyko | CPU vid. % | Ciklo vėlavimas p99 ms |
| -----------: | -------- | ----------: | ------------------ | -------: | ---------: | ---------------------: |
|         6400 | vietinis |        6400 | 0,1 / 5 / 5,9      |        0 |         52 |                      6 |
|        12800 | vietinis |      10 732 | 52,7 / 77,8 / 123  |    1,2 % |         81 |                     76 |
|         6400 | Docker   |        6363 | 6,7 / 40,8 / 110   |        0 |         65 |                    108 |
|        12800 | Docker   |        6301 | 67,8 / 109 / 8424  |   0,19 % |         70 |                    144 |

Paskutinių žingsnių nesėkmės – jungtys, kurių k6 nepavyko atidaryti testavimo kompiuteryje (`network_errors`, būsena 0); serveris neatmetė nė vieno pikselio. Stulpelis „Nepradėta“ skaičiuoja pikselius, kurių k6 net negalėjo pradėti, nes visi jo virtualieji naudotojai laukė atsakymų: čia serveris nebespėja. Viename CPU tai maždaug 6400 pikselių per sekundę be ryšių ir tarp 3200 ir 6400 su 2000 ryšių.

Paskutiniame žingsnyje su ryšiais serverio atmintis pasiekė 899 MiB iš konteinerio 1 GiB: ryšių išeinančios eilės prisipildė, kai k6, tame pačiame kompiuteryje apdorojantis kiekvieną 2000 ryšių įvykį (tame paleidime – 538 milijonus), atsiliko. Lėto tinklo klientai jas pripildo taip pat. Kodėl tai kainavo tiek atminties ir kaip tai ištaisyta – [MP-164](#mp-164-websocket-buferių-atmintis).

### Serverio paleidimas ir momentinė kopija

| Įvykių žurnale | Duomenų bazė | Atkūrimas, vietinis | Atkūrimas, Docker |
| -------------: | -----------: | ------------------: | ----------------: |
|      1 000 000 |     46,3 MiB |              198 ms |            264 ms |
|     10 000 000 |      480 MiB |             2000 ms |           2432 ms |

Tai paleidimai, kurie atkuria visą žurnalą. Nuo MP-166 serveris išsaugo drobę (`canvas_snapshot`, paleidžiant, sustabdant ir kas 10 000 įvykių ar 5 minutes), o kitas paleidimas atkuria tik po jos buvusius įvykius. `startup` matuoja abu atvejus, antrąjį paleidimą – su ta pačia duomenų baze (2026-12-14, dešimt milijonų įvykių):

| Paleidimas                                 |   Vietinis | Docker 1 CPU |
| ------------------------------------------ | ---------: | -----------: |
| Visas žurnalas, be išsaugotos drobės       |    2003 ms |      2362 ms |
| Iš išsaugotos drobės, po jos 0 įvykių      |     0,2 ms |       0,2 ms |
| Iš išsaugotos drobės, po jos 10 000 įvykių | 1,9–3,8 ms |  neišmatuota |

Paskutinė eilutė – daugiausia, ką avarinis sustojimas palieka atkurti su numatytaisiais nustatymais (`CANVAS_SNAPSHOT_EVENTS` 10 000; esant 32,8 pikselio per sekundę, 5 minutės `CANVAS_SNAPSHOT_SECONDS` yra 9840 įvykių); išmatuota vietoje su `restoreCanvas` duomenų bazės kopijoje, prie kurios pridėta 10 000 įvykių; esant 0,24 µs vienam įvykiui viename CPU, ten tai būtų apie 2,4 ms. Paleidimas nebepriklauso nuo žurnalo ilgio.

Momentinė kopija (`GET /api/canvas`, 128×128) yra 38,1 KiB JSON, 11,2 KiB su gzip ir 11,9 KiB su zstd, nepriklausomai nuo žurnalo ilgio.

### MP-88: 50 WebSocket ryšių

`live --users 50 --delivery-p95 1000`, vietoje, 2 minutės: atsidarė visi 50 ryšių, nė vienas neužsidarė anksčiau laiko, gauta 4950 įvykių, nepraleistas nė vienas; pristatymo p50 / p95 / max 102 / 105 / 109 ms – tai 100 ms, kuriuos serveris laukia po pirmojo paketo įvykio prieš išsiųsdamas paketą. VM per Cloudflare ir Caddy (2 minutės): tie patys 50 iš 50 ir 4950 įvykių, nepraleistas nė vienas; pristatymo p50 / p95 / max apie 122 / 126 / 368 ms (VM laikrodis skubėjo 56 ms; šis paleidimas atliktas prieš pataisant paleidiklį, todėl jo išspausdinti 66 / 70 / 312 ms čia pataisyti rankiniu būdu).

### MP-164: WebSocket buferių atmintis

2026-12-14. Kiekvienas paketas 2000 ryšių buvo siunčiamas kaip ta pati JavaScript eilutė. Ryšys, kuris negali jos iškart išrašyti, laiko ją eilėje, o Node, kaskart išrašydamas eilėje laukiančias eilutes, kopijuoja jas į nuosavą to ryšio native buferį ir rezervuoja po tris baitus kiekvienam simboliui (UTF-8). Taigi 2000 atsiliekančių klientų laikė 2000 savo eilių kopijų, o rezervuotoje atmintyje – dar trigubai daugiau: pakartojus paskutinį žingsnį, momentu, kai k6 nustojo skaityti, eilėse buvo 1364 MiB (`buffered`, susumuota per ryšius), rezervuota 4098 MiB Buffer atminties ir 1010 MiB RSS, o įvykių ciklas sustojo 8 s. Žingsnis to neatkartoja kiekvieną kartą: tai priklauso nuo to, kada k6 atsilieka.

Nuo MP-164 serveris paketą paverčia baitais vieną kartą ir siunčia tą patį Buffer kiekvienam ryšiui kaip tekstinį kadrą (`registry.broadcast`): `ws` Buffer nekopijuoja, o Node perduoda jį ryšiui pagal nuorodą, todėl visi klientai, kuriems jis dar neišsiųstas, laiko tuos pačius baitus. Jų eilės vis dar atskirai skaičiuojamos `bufferedAmount`, taigi ir `WS_MAX_BUFFERED_BYTES` vienam ryšiui, bet atminties užima vieną kartą.

Testas, kuris tai atkartoja kiekvieną kartą, – `bash tools/load/ws-memory/run.sh`: siuntimo ciklas iki MP-164 ir serverio `ConnectionRegistry` po jo, apkrovos atvaizde su VM apribojimais (1 CPU ir 1 GB), po 640 pikselių paketą kas 100 ms (12 KiB, 6400 pikselių per sekundę), 2000 klientų antrame konteineryje, kurie 5 s skaito įprastai, o paskui tik po 5 ms kas 3 s. Dėl mažų TCP buferių abiejose pusėse eilės pasiekia Node per kelias sekundes, o ne prisipildžius OS branduolio megabaitams, o antrasis konteineris apskritai leidžia TCP spausti atgal (backpressure): į macOS publikuotą prievadą ištuština paties Docker proxy. Po tris paleidimus:

| Siunčiama kaip                  | Eilėse, iš viso | Buffer MiB | RSS MiB | Atjungta |
| ------------------------------- | --------------: | ---------: | ------: | -------: |
| eilutė kiekvienam ryšiui        |     245–262 MiB |    606–741 | 413–731 |        0 |
| vienas Buffer visiems           |     240–269 MiB |        1–4 | 119–139 |        0 |
| vienas Buffer, 64 MiB biudžetas |         254 MiB |          1 |     142 |        0 |

**Bendras visų eilių biudžetas.** Kai 2000 klientų atsilieka tais pačiais paketais, jų eilės už tuos paketus atminties kainuoja vieną kartą, bet kliento paties pranešimai priklauso tik jam: praleistų įvykių atsiuntimas prisijungus iš naujo (`live-server.ts`), iki `WS_MAX_BACKLOG` įvykių, apie 200 KB. `WS_MAX_BUFFERED_TOTAL` (64 MiB) riboja visų eilių atmintį, skaičiuodamas, ką kiekviena eilė laiko savo, ir kiekvieną bendrą paketą vieną kartą: `registry.broadcast` seka kiekvieną paketą, kol paskutinis ryšys jį išrašo (`ws.send` atgalinio iškvietimo funkcija), o ryšio nuosavi baitai yra jo `bufferedAmount` be jo paketų. Viršijus biudžetą, labiausiai atsilikę klientai atjungiami, kol likusieji telpa; jie prisijungia iš naujo ir gauna praleistus įvykius kaip po bet kurio nutrūkusio ryšio. Tai tikrinama po kiekvieno paketo, po kiekvieno atskiro 16 KiB ar didesnio pranešimo (praleistų įvykių atsiuntimo) ir kas `WS_LIVENESS_CHECK_MS`. Pirmoji versija, kuri biudžetu ribojo paprastą eilių sumą, atjungė visus 2000 aukščiau aprašyto paleidimo klientų, nors jų eilės užėmė 3 MiB.

Su `CATCHUP_BYTES=200000` kiekvienas testo klientas nuo 6-osios sekundės dar gauna 200 KB praleistų įvykių, po 10 klientų kas 10 ms: 2000 prisijungimų iš naujo per 2 s, o klientai mažai skaito. Po du paleidimus:

| Praleistų įvykių atsiuntimų banga | Atmintyje, suskaičiuota | Buffer MiB | RSS MiB | Atjungta: lėti / virš biudžeto |
| --------------------------------- | ----------------------: | ---------: | ------: | -----------------------------: |
| be biudžeto                       |               92–94 MiB |    172–206 | 315–337 |                       2000 / 0 |
| 64 MiB biudžetas                  |                  64 MiB |      60–89 | 270–278 |                     1194 / 806 |

Čia didžiąją darbo dalį jau atlieka `WS_MAX_BUFFERED_BYTES`: praleistų įvykių atsiuntimas ir keli paketai viršija 256 KiB, ir klientas atjungiamas. Biudžetas nuo eilių nuima dar 30 MiB ir išlaiko ribą, kad ir kiek būtų klientų. Kai tie patys atsiuntimai buvo siųsti visi iš karto, o ne per 2 s, jie užėmė 914 MiB RSS be biudžeto ir 517 MiB su juo, didžioji dalis – patys 400 MB eilučių; serveris siunčia po vieną atsiuntimą kiekvienai jungčiai, niekada tokiu ciklu.

Tie patys `stress --ws` žingsniai (1600, 3200, 6400 px/s, 1 CPU) prieš pataisymą ir po jo: vidutiniškai CPU 37,8 / 36,6 %, pristatymo p99 210 / 152 ms, prašant 6400 padėta 3295 / 3545 pikselių per sekundę, nepraleistas nė vienas įvykis; nė viename paleidime nepasitaikė momento, kai skaitymas sustotų, RSS liko 187 / 189 MiB. Tuo metu kompiuteryje vyko ir kiti apkrovos paleidimai, todėl skirtumai neviršija triukšmo: pataisymas nekainuoja nieko išmatuojamo.

**Konteinerio riba padidinta nuo 1 iki 2 GiB** (`mem_limit` faile `deploy/compose.prod.yaml`). Po pataisymo blogiausias paleidimas aukščiau pasiekia 340 MiB, tad Node pakaktų 1 GiB; antrasis GiB skirtas tam, ko čia neskaičiuoja joks biudžetas, – lėtų klientų OS branduolio TCP buferiams (iki kelių megabaitų vienam ryšiui, priskiriama konteinerio cgroup). 2026-12-14 produkcinė programa iš jos naudojo 55 MiB, o VM (8 GB, programa ir Caddy) turėjo 6,7 GiB laisvos atminties. 4 GiB riba niekam nepakenktų, bet tik leistų nutekėjimui augti ilgiau, kol konteineris bus paleistas iš naujo.

### Rezultatai virtualiojoje mašinoje

2026-12-14, produkcinė VM (kosmakov.dk: 4 vCPU AMD EPYC-Genoa su KVM, 8 GB), apkrovos serveris konteineryje, apribotame iki 1 GB kaip programa, pasiekiamas iš testavimo kompiuterio (minėtasis Apple M5 Pro, vienas 340 Mbit/s namų ryšys) per Cloudflare (`load.vu.place`, per proxy) ir Caddy su TLS. Laikai matuoti nuo galo iki galo: maždaug 40 ms kiekvieno iš jų – kelias iki VM ir atgal. Duomenų bazė: 2000 naudotojų, milijonas įvykių, užpildyta konteineryje (paleidžiant atkurta per 479 ms).

| Paleidimas         | `POST /api/pixels` p50 / p95 / p99 / max ms | `GET /api/canvas` p95 ms | Nepavyko   | CPU vid. / maks. % | RSS MiB |
| ------------------ | ------------------------------------------- | -----------------------: | ---------- | ------------------ | ------: |
| `steady`, 100 %    | 41,9 / 48,2 / 82,8 / 208                    |                       54 | 0          | 9,7 / 25,7         |     151 |
| `steady`, 20 %     | 42,5 / 48,9 / 82,2 / 193                    |                       81 | 0          | 2,8 / 5,3          |     153 |
| `live`, 2000 ryšių | 47,3 / 96 / 275 / 794                       |                      113 | 16 iš 5902 | 26,3 / 48          |     172 |
| `live`, 1400 ryšių | 47,7 / 87,1 / 121 / 761                     |                      101 | 2 iš 5902  | 23,7 / 41,1        |     188 |

**WebSocket ryšiai atsitrenkia į Cloudflare ribą.** `live` scenarijuje atsidarė tik 1471 iš 2000 ryšių (antrajame paleidime 1295 iš 1400); kiti gavo `503` su `Server: cloudflare` ir tuščiu turiniu. Nė vienas jų nepasiekė VM: serveris suskaičiavo daugiausia 1481 atvirą ryšį, mažiau nei jo paties 2000 riba, ir neužrašė nė vieno atmetimo, Caddy taip pat nieko neužrašė. Atskira patikra, atidarinėjusi vien ryšius, rado tas pačias lubas esant 100 naujų ryšių per sekundę (1481) ir 25 per sekundę (1462), taigi tai vieno kliento adreso vienu metu atvirų WebSocket ryšių riba, o ne jų dažnio riba. 18 nepavykusių pikselių taip pat nepasiekė serverio. Atsidarę ryšiai gavo kiekvieną įvykį: nepraleistas nė vienas, pristatymo p50 / p95 / p99 72 / 356 / 553 ms su 2000 ir 66 / 288 / 475 ms su 1400 (kelios sekundės tais momentais, kai ryšiai dar buvo atidarinėjami).

**Perkrovimo šuolis** (visi 2000 puslapių iš karto, jungtys su Cloudflare atidarytos iš anksto):

| Paleidimas                     | Puslapis p50 / p95 / paskutinis ms | `GET /api/canvas` p95 ms | Be atsakymo | Node CPU maks. % | Ciklo vėlavimas maks. ms |
| ------------------------------ | ---------------------------------- | -----------------------: | ----------: | ---------------: | -----------------------: |
| be glaudinimo (k6 numatytasis) | 6425 / 9385 / 26 927               |                     7361 |           0 |              103 |                       82 |
| suglaudinta, kaip naršyklėje   | 3285 / 4454 / 7843                 |                     2353 |           0 |              104 |                       49 |

Node buvo užimtas maždaug sekundę, kaip ir Docker aplinkoje, bet likęs laikas praėjo dar iki jo: Caddy naudojo iki 210 % CPU (TLS jungtims, kurias Cloudflare atidaro į VM, ir 2000 momentinių kopijų glaudinimui), o sekundę visi keturi VM vCPU buvo užimti 97 %. vu.place, tikrinama kas 15 s, visų paleidimų metu atsakė per 2 s.

### Nuo MP-167: vienas adresas visiems

Ankstesni paleidimai kiekvienam naudotojui davė atskirą adresą, todėl niekada nesusidūrė su ribomis vienam IP. Gamyboje auditorija už vieno universiteto NAT jomis dalijosi: kai `RATE_LIMIT_CANVAS_PER_MINUTE` buvo 20 vienam IP, 21-asis to adreso puslapio įkėlimas per minutę gaudavo `429`. Nuo MP-167 prisijungusio naudotojo užklausa skaičiuojama tam naudotojui, o vienam IP skaičiuojamos tik užklausos be sesijos: puslapis su savo failais ir `GET /api/auth/config` (ribos parinktos auditorijai, [api.md](api.md)). Dabar k6 visus naudotojus siunčia iš vieno adreso, ir tie patys scenarijai su produkcinėmis ribomis, nieko nepanaikinus, praeina (vietinis procesas, 2026-12-14):

| Paleidimas                            | Užklausos                                                | Nepavyko | `429` |
| ------------------------------------- | -------------------------------------------------------- | -------: | ----: |
| `spike`, jungtys atidarytos iš anksto | 2000 puslapių (me, paletė, dydis, drobė, pauzė) iš karto |      0 % |     0 |
| `steady`, 100 %, 3 min                | 2000 puslapių, tada 5902 pikseliai                       |      0 % |     0 |

Vėlinimai tokie patys kaip ankstesnių paleidimų (šuolio puslapio p95 748 ms; pastovios apkrovos `POST /api/pixels` p95 1,5 ms). Backend testas `rate-limit.test.ts` užtikrina MP-167 priėmimo kriterijų su numatytosiomis ribomis: 1000 prisijungusių naudotojų už vieno adreso atidaro puslapį (puslapis ir 17 failų, `GET /api/auth/config`, `/me`, paletė, dydis, drobė, pauzė) ir kiekvienas padeda po pikselį be `429`, o vienas naudotojas ar vienas skriptas be sesijos vis tiek atmetamas.

### Cloudflare WebSocket ryšių riba (MP-163)

**Kas tai yra.** Cloudflare nedokumentuoja jokios jungčių ar WebSocket ryšių ribos vienam kliento adresui (patikrinta 2026-12-14: [WebSockets](https://developers.cloudflare.com/network/websockets/), [jungčių ribos](https://developers.cloudflare.com/fundamentals/reference/connection-limits/), [klaida 503](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-503/)). Artimiausi šaltiniai – 2019 m. pagalbos straipsnis, vėliau pašalintas, kuriame `503` „su žodžiu cloudflare“ aiškintas kaip „jungčių riba Cloudflare duomenų centre“, ir 2021–2023 m. straipsnis, kuriame jungčių apimtis nurodyta tik pagal planą (Free „Low“, Pro „Medium“, Business „High“), o ribojimas be įspėjimo minimas tik tuo atveju, „jei įtariame piktnaudžiavimą ar ataką“. Taigi maždaug 1300–1480 lubos yra išmatuotos, ne dokumentuotos; kad jos skaičiuojamos kliento adresui ir duomenų centrui – tik spėjimas, kurį patvirtinti galėtų tik Cloudflare pagalbos tarnyba, o Free planas jos neturi. Išmatuota: nepriklauso nuo dažnio (25 ar 100 naujų ryšių per sekundę), žemesnės, kai kartu atviros ir naudotojų HTTP jungtys, `503` su `Server: cloudflare` ir tuščiu turiniu, iki VM niekas nenueina.

**Kas galėtų su ja susidurti.** Tik puslapiai už vieno viešo adreso: auditorija už vieno eduroam ar fakulteto tinklo NAT adreso. Dar nežinoma, ar eduroam VU suteikia IPv6 (tada kiekvienas įrenginys turi savo adresą) ir kiek IPv4 adresų naudoja jo NAT. Iki MP-167 programos ribos vienam IP tokią auditoriją būtų atmetusios gerokai anksčiau (`GET /api/canvas` 20 per minutę vienam adresui); nuo tada prisijungusiųjų užklausos, taip pat ir `GET /api/events`, skaičiuojamos kiekvienam naudotojui.

**Atsarginis būdas.** Puslapis, kurio ryšys atmetamas 3 kartus iš eilės, kas 2–4 s apklausia `GET /api/events` nuo savo kontrolinio taško ir kas 30–60 s vėl bando WebSocket ryšį ([docs/api.md](api.md#apklausa-vietoj-websocket-get-apievents)). Atsakymas yra tas pats praleistų įvykių atsiuntimas, kurį pirmiausia gautų iš naujo prisijungiantis ryšys, todėl apklausa nieko nepraleidžia, o puslapis grįžta prie tiesioginio ryšio neperkraunamas.

Vietoje, 2026-12-14, prieš sujungiant MP-165 ir MP-167, `live --users 2000 --duration 2m --events 100000 --poll --ws-limit 1400` (serveris atmeta ryšius virš 1400 su `503`, kaip daro Cloudflare): įvykdyti visi slenksčiai.

| Atviri ryšiai | Neatsidarė | Apklausiantys naudotojai | Aptarnauta (ryšiu ar apklausa) | Nepavykusios apklausos | Praleista | Ryšio pristatymo p95 ms | Naujausias apklaustas įvykis p50 / p95 / max ms | Seniausias apklaustas įvykis p95 / max, daugiausia ms |
| ------------- | ---------- | ------------------------ | ------------------------------ | ---------------------- | --------- | ----------------------- | ----------------------------------------------- | ----------------------------------------------------- |
| 1400          | 600        | 600                      | 2000                           | 0                      | 0         | 26                      | 72 / 129 / 4079                                 | 3902 / 4016                                           |

600 apklausiančių naudotojų kreipėsi apie 200 kartų per sekundę; serveris vidutiniškai naudojo 14 % branduolio (daugiausia 31 %), `POST /api/pixels` p95 1,8 ms, įvykių ciklo vėlavimas p99 25 ms. Įvykis pasiekia apklausiantį puslapį per vieną apklausos intervalą: greičiau nei per 4 s, neviršijant NFR-1 nustatytų 5 s. Dar kartą po MP-165 ir MP-167, su visais 2000 naudotojų iš vieno adreso ir produkcinėmis ribomis (`--duration 1m`): tie patys 1400 ir 600, aptarnautas kiekvienas naudotojas, neatmesta nė viena apklausa, nieko nepraleista, seniausias apklaustas įvykis – daugiausia 4,0 s. Per Cloudflare VM iš eduroam 2026-12-15 ([žemiau](#paleidimas-vm)) Cloudflare neatmetė nė vieno ryšio; kai ryšius virš 1400 atmetė pats apkrovos serveris, 600 apklausiančių naudotojų praėjo per Cloudflare be nė vienos nepavykusios apklausos, seniausias apklaustas įvykis p95 – daugiausia 4,1–4,2 s.

#### Universiteto tinklų matavimas

2026-12-15 išmatuotas eduroam MIF (vienas nešiojamasis kompiuteris, lentelė žemiau); kiti pastatai, įrenginiai ir piko valanda neišmatuoti, o užduotis MP-163 uždaryta. Ar auditorija susidurs su riba, lemia tai, kiek puslapių dalijasi vienu adresu, kurį mato Cloudflare. Kaip matuoti: eduroam kituose pastatuose ir kiti tinklai, kuriais studentai naudojasi per paskaitas (fakulteto Wi-Fi, laboratorijos kompiuteriai), tuo metu, kai jais naudojasi daug žmonių (per pertrauką), iš nešiojamojo kompiuterio ir iš telefonų.

- **Nešiojamasis kompiuteris** (macOS ar Linux, su repozitorijos kopija): `bash tools/load/eduroam.sh "<building, room>"`. Skriptas kreipiasi tik į `https://vu.place/cdn-cgi/trace` ir `whois`, išspausdina, ką rado, ir prideda eilutę į `data/load/eduroam.csv` (git ją ignoruoja): tinklą ir šio kompiuterio adresą jame (privatus ar ne), adresą, kurį Cloudflare mato pagal nutylėjimą (kaip jį parenka naršyklė), per IPv4 ir per IPv6 (su jo /64), duomenų centrą, iš kelių IPv4 adresų išėjo 20 naujų jungčių (`N=40` – daugiau jungčių), ir kam priklauso adresas bei jo blokas (whois).
- **Telefonai ir kiti nešiojamieji kompiuteriai**: naršyklėje atidaryti `https://vu.place/cdn-cgi/trace` per universiteto Wi-Fi, išjungus mobiliuosius duomenis, ir užsirašyti `ip=` (su dvitaškiais – IPv6) ir `colo=`. Keli žmonės toje pačioje patalpoje: jei visų IPv4 adresas tas pats, visi jie dalijasi vienu NAT adresu.

Kaip tai skaityti:

- **IPv6 pagal nutylėjimą** daugumoje įrenginių: kiekvienas įrenginys turi savo adresą, ir vienam IPv4 adresui išmatuota riba nesurenka auditorijos į vieną adresą. Lieka atviri du klausimai: ar Cloudflare vieną IPv6 adresą skaičiuoja taip pat kaip vieną IPv4 adresą (tai išmatuoja paleidimas VM per IPv6, jei jis atliekamas iš tokio tinklo), ir ar skaičiuoja visą /64, kuriuo dalijasi visi vieno Wi-Fi tinklo įrenginiai; tam išmatuoti reikėtų visos auditorijos, o atsakyti galėtų tik Cloudflare pagalbos tarnyba.
- **Tik IPv4 arba įrenginiai, kurie grįžta prie jo**: skirtingi vieši adresai, matyti skirtinguose įrenginiuose, patalpose ir pastatuose, yra NAT telkinys, o whois blokas – jo viršutinė riba. Jei pastatui tenka vienas adresas arba visam universitetui keli, didesnė nei maždaug 1300 puslapių auditorija susidurs su riba, o likusius aptarnaus minėtoji apklausa; daug paeiliui naudojamų adresų paskirsto auditoriją tarp jų.

| Data       | Vieta | Tinklas | Įrenginiai                 | IPv6 pagal nutylėjimą | Matyti vieši IPv4 adresai                                           | whois blokas                                 | Duomenų centras |
| ---------- | ----- | ------- | -------------------------- | --------------------- | ------------------------------------------------------------------- | -------------------------------------------- | --------------- |
| 2026-12-15 | MIF   | eduroam | 1 nešiojamasis kompiuteris | tinkle IPv6 nėra      | 193.219.42.44, vienintelis per 20 naujų jungčių (privatus 172.24.x) | UNI-VILNIUS, AS5479 (whois nurodo tik 193/8) | WAW             |

#### Paleidimas VM

Atlikta 2026-12-15 iš eduroam MIF (IPv6 ten nėra, todėl tik du paleidimai per IPv4), apkrovos serveris sukurtas iš `e5a814b` (v0.5.1). Apkrovos serveris VM paleidžiamas kaip [veiksmų sekoje](#veiksmų-seka) (1–4, 6 ir 7 žingsniai), o 5 žingsnyje vykdoma `bash tools/load/remote/runs-poll.sh "<the VM>"`. Visi 2000 naudotojų bando WebSocket ryšį iš vienintelio testavimo kompiuterio adreso; tie, kuriuos Cloudflare atmeta, apklausia `GET /api/events` (k6 pradeda apklausti po pirmojo atmetimo, puslapis – po trečiojo). Skriptas du kartus paleidžia `live --poll --ip 4` su 65 s pertrauka tarp jų: kur šį kartą atsidurs riba (iki šiol 1295–1481) ir ar Cloudflare praleidžia apklausiančius naudotojus – apie 200 užklausų per sekundę iš to paties adreso, neskaitant pikselių. Jei testavimo kompiuteris turi savo IPv6 adresą, vykdomas ir trečiasis paleidimas `live --poll --ip 6`: ar vienam IPv6 adresui riba tokia pati? Namuose IPv6 nėra, todėl šiam paleidimui reikia tinklo su IPv6, pavyzdžiui, eduroam, jei aukščiau aprašyti matavimai jį ten ras. Tada ir `prepare.sh` reikia paleisti tame tinkle, nes jis nustato adresus, kuriuos praleidžia Caddy (IPv6 – su /64), o jei NAT tarp jungčių keičia IPv4 adresą, `up.sh` vietoj vieno adreso gauna whois bloką (kaip CIDR, `<network>/<length>`). `DURATION=1m` sutrumpina paleidimus. Repetuota 2026-12-14 su vietiniu apkrovos serveriu, kuris atmeta ryšius virš 1400, už proxy, kuris maršrutizuoja `/__load/*` kaip Caddy: abu paleidimai įvykdė savo slenksčius (1400 ryšių, 600 apklausiančių, 2000 aptarnautų, nieko nepraleista).

| Paleidimas                                     | Atviri ryšiai | Apklausiantys naudotojai | Aptarnauta | Nepavykusios apklausos | Praleista | Naujausias apklaustas įvykis p95 ms | Seniausias, daugiausia, max ms | Nepavykusios užklausos        |
| ---------------------------------------------- | ------------- | ------------------------ | ---------- | ---------------------- | --------- | ----------------------------------- | ------------------------------ | ----------------------------- |
| `live --poll --ip 4`, eduroam, 1-as paleidimas | 2000          | 0                        | 2000       | 0                      | 0         | niekas neapklausė                   | niekas neapklausė              | 9 iš 5902 pikselių (0,15 %)   |
| `live --poll --ip 4`, eduroam, 2-as paleidimas | 2000          | 0                        | 2000       | 0                      | 0         | niekas neapklausė                   | niekas neapklausė              | 139 iš 5900 pikselių (2,36 %) |

**Iš eduroam Cloudflare du kartus praleido visus 2000 WebSocket ryšių.** Neatmestas nė vienas atnaujinimas (upgrade), todėl niekas neapklausė; serveris suskaičiavo 2000 atvirų ryšių. Iš namų 2026-12-14 tas pats testas pasiekė lubas ties 1295–1481. Skiriasi ir tinklas (VU NAT `193.219.42.44`, AS5479, prieš namų interneto tiekėją), ir Cloudflare duomenų centras (WAW prieš VNO), o šie paleidimai neatskiria, kuris iš jų lemia. Bet kuriuo atveju lubos nėra vienas pastovus skaičius kliento adresui; apklausa lieka atsarginiu būdu ten, kur riba galioja.

Ryšiai gavo kiekvieną įvykį (11,8 ir 11,3 mln., nė vienas nepraleistas), pristatymo p50 / p95 / p99 – 122 / 597 / 1589 ms ir 276 / 2050 / 6185 ms; anksčiau laiko užsidarė 9 ir 69 ryšiai. Abiem atvejais peržengtas pikselių slenkstis (k6 išėjimo kodas 99): `POST /api/pixels` p95 291 ir 963 ms, palyginti su 48 ms iš namų, ir minėti nepavykę pikseliai. Priežastis – ne serveris: vidutiniškai 18 % branduolio (daugiausia 59 %), įvykių ciklo vėlavimas p99 mažesnis nei 72 ms, RSS daugiausia 211 MiB. Lėti buvo ir visi GET (p95 205–771 ms), nors nė vienas nepavyko; tai rodo į kelią iki serverio: vienas nešiojamasis kompiuteris bendrame Wi-Fi tinkle, gaunantis 1,3–1,4 MB/s įvykių 2000 ryšių, o lėtesnis antrasis paleidimas vyko užimtesniame tinkle. Nepavykusių pikselių būsena neužrašyta (nuotolinis paleidimas serverio žurnalo nesaugo), o konteinerio žurnale nebuvo nė vienos atmestos užklausos: jų neatmetė nei užklausų ribos, nei turinio dydžio riba. Lieka pauzė, kurios `429` į žurnalą nerašomas, arba Cloudflare atsakymas; tikėtiniausia – pauzė: k6 deda pikselį kas 61 s, todėl daugiau nei sekunde pavėlavęs pikselis, po kurio eina greitas, patenka į 60 s langą ir gauna `429`. Nuo tada k6 netikėtus atsakymus skaičiuoja pagal būseną ir programos kodą ([Kas matuojama ir kaip](#kas-matuojama-ir-kaip)), ir tolesni paleidimai tai patvirtina: visi 106 antrojo paleidimo nepavykę pikseliai buvo `429` su kodu `cooldown`, nė vienas neatėjo iš Cloudflare. Tai paties testo tempas – pikselis kas 61 s, kai pauzė 60 s, tinkle, kuris kai kurias užklausas uždelsia sekunde ar daugiau; puslapis vietoj to laukia serverio pateikto `nextPlacementAt`.

**Apklausa per Cloudflare.** Kadangi iš eduroam Cloudflare nieko neatmetė, aukščiau aprašytuose paleidimuose niekas neapklausė. Tą pačią dieną iš tos pačios vietos atlikti dar du paleidimai su `up.sh --ws-limit 1400`: apkrovos serveris pats atmeta ryšius virš 1400, kaip Cloudflare darė iš namų, o kiti 600 naudotojų apklausia `GET /api/events` iš vienintelio testavimo kompiuterio adreso – apie 200 užklausų per sekundę per Cloudflare. eduroam tam tinka: Cloudflare ten nieko neatmeta, todėl 1400 riba yra tik serverio.

| Paleidimas                                  | Atviri ryšiai | Apklausiantys naudotojai | Aptarnauta | Nepavykusios apklausos | Praleista | Naujausias apklaustas įvykis p50 / p95 ms | Seniausias, daugiausia, p95 / max ms | Nepavykusios užklausos                    |
| ------------------------------------------- | ------------- | ------------------------ | ---------- | ---------------------- | --------- | ----------------------------------------- | ------------------------------------ | ----------------------------------------- |
| `--ws-limit 1400`, eduroam, 1-as paleidimas | 1400          | 600                      | 2000       | 0                      | 0         | 131 / 289                                 | 4100 / 8740                          | nėra                                      |
| `--ws-limit 1400`, eduroam, 2-as paleidimas | 1400          | 600                      | 2000       | 0                      | 0         | 163 / 733                                 | 4228 / 13 478                        | 106 iš 5883 pikselių, visi `429 cooldown` |

**Cloudflare apklausą praleidžia.** Nė viename paleidime nebuvo atmestas ar praleistas nė vienas iš 3,5 mln. apklausa gautų įvykių, aptarnautas kiekvienas naudotojas. Seniausias apklausos įvykis laukė daugiausia 4,1 ir 4,2 s (p95), neviršijant NFR-1 nustatytų 5 s; didžiausios reikšmės 8,7 ir 13,5 s sutampa su akimirkomis, kai strigo visas tinklas (antrojo paleidimo visų GET max – 11 s tuo pačiu metu). Ryšiai taip pat gavo kiekvieną įvykį (8,3 ir 8,1 mln., pristatymo p95 268 ir 357 ms). Apklausa serveriui kainuoja apie 13 % branduolio: vidutiniškai 31 ir 30 %, palyginti su 18 %, kai visi 2000 naudojasi ryšiais; RSS daugiausia 206 MiB. k6 pažymėtas peržengtas slenkstis vėl yra pikselių p95 100 ms (222 ir 256 ms) – tinklo, o antrajame paleidime dar ir minėti `429`.

### Išvados

- **33 pikseliams per sekundę užtenka kelių procentų vieno branduolio.** Kai 2000 naudotojų deda po pikselį per minutę, serveris naudoja mažiau nei dešimtadalį savo CPU be WebSocket ryšių ir mažiau nei ketvirtadalį, kai atviri visi 2000; `POST /api/pixels` p95 yra 2,5 ms (28,6 ms su ryšiais) – keturiasdešimtoji ar dar mažesnė leidžiamų 100 ms dalis. VM vCPU tikriausiai du ar tris kartus lėtesnis už M5 Pro branduolį; tai vis tiek palieka didelę atsargą. VM serveriui tam prireikė 10 % branduolio, tiek pat kiek Docker aplinkoje.
- **Pikselių kelio lubos – maždaug 100 kartų daugiau nei tikslas.** Viename CPU 3200 pikselių per sekundę su 2000 atvirų ryšių neviršija 100 ms p95. Virš to rizika yra atmintis, ne vėlinimas.
- **Pirmoji riba – perkrovimo šuolis.** Visi 2000 puslapių iš karto viename CPU užblokuoja įvykių ciklą maždaug sekundei, ir tuo metu nejuda niekieno pikselis ar paketas; puslapiai įkeliami po 1,3 s. Po diegimo tai priimtina, bet būtent ši dalis auga kartu su naudotojų skaičiumi: 16 384 langeliai kopijuojami ir paverčiami 38 KiB JSON kiekvienai iš 2000 drobės užklausų. Pigus pataisymas – serializuoti momentinę kopiją vieną kartą po pakeitimo, o ne kiekvienai užklausai (žr. tolesnius darbus).
- **Atmintis rūpesčių nekelia:** daugiausia 307 MiB RSS (šaltas šuolis), 180 MiB su 2000 ryšių, 1 GiB konteineryje.
- **Auga žurnalas, ne momentinė kopija:** daugiausia 137 MiB ir 0,7 s paleidimo per parą, 27 MiB ir 0,14 s, kai aktyvus penktadalis naudotojų. Mėnuo, kai aktyvus penktadalis: 0,8 GiB ir apie 4 s paleidimui, jei paleidžiant būtų atkuriamas visas žurnalas; nuo MP-166 serveris vietoj to paleidžiamas iš išsaugotos drobės per milisekundes.

### Tolesni darbai

Nė vienas MP-66 tikslas nebuvo nepasiektas. Jira užduotys:

- **MP-163** (aukštas prioritetas, uždaryta 2026-12-16): **Cloudflare WebSocket ryšių riba vienam kliento adresui.** Išsiaiškinti ribą ir kiek adresų naudoja universiteto tinklai; jei auditorija gali ją viršyti – atskiras WebSocket ryšiams skirtas pavadinimas be proxy arba apklausa, kai atnaujinimas (upgrade) atmetamas. Apklausa jau įgyvendinta ([aukščiau](#cloudflare-websocket-ryšių-riba-mp-163)). Paleidimas VM iš eduroam (2026-12-15) per Cloudflare atvėrė visus 2000 ryšių be nė vieno atmetimo ([paleidimas VM](#paleidimas-vm)); eduroam MIF išeina per vieną IPv4 adresą ir IPv6 neturi. Kai ryšius virš 1400 atmetė pats apkrovos serveris, 600 naudotojų apklausė per Cloudflare iš vieno adreso be nė vienos nepavykusios apklausos. Neatlikta ir nebeplanuojama, nes projektas baigiamas: universiteto tinklai kituose pastatuose ir telefonuose, piko valandą (`tools/load/eduroam.sh`).
- **MP-167** (aukštas prioritetas, atlikta, žr. [nuo MP-167](#nuo-mp-167-vienas-adresas-visiems)): **Programos ribos vienam IP sustabdydavo auditoriją už vieno adreso** gerokai anksčiau nei Cloudflare riba (`GET /api/canvas` 20 per minutę vienam adresui). Dabar prisijungusiųjų užklausos skaičiuojamos kiekvienam naudotojui.

- **MP-165** (vidutinis prioritetas, atlikta, žr. [po MP-165](#po-mp-165-momentinė-kopija-vieną-kartą-po-kiekvieno-pakeitimo)): **Serializuoti momentinę kopiją vieną kartą po pakeitimo, ne kiekvienai užklausai.** `GET /api/canvas` kiekvienai užklausai kopijuoja 16 384 langelius ir vykdo `JSON.stringify`; rezultatą būtų galima laikyti iki kito pikselio arba iki kito WebSocket paketo. Tai sutrumpintų šuolį – vienintelę vietą, kur įvykių ciklas sustoja sekundei. Tai susiję su MP-63 (didelių drobių duomenų kiekis), kur 2000×2000 drobė tą pačią kainą padidintų 244 kartus.
- **MP-164** (aukštas prioritetas, atlikta): **Apriboti WebSocket buferių atmintį.** `WS_MAX_BUFFERED_BYTES` (256 KiB) kart `WS_MAX_CONNECTIONS` (2000) yra 512 MiB, pusė VM. Paaiškėjo, kad atmintį užėmė ne pačios eilės, o kiekvieno ryšio paketų kopijos; vienas Buffer visiems ryšiams jas pašalino, o `WS_MAX_BUFFERED_TOTAL` (64 MiB) riboja visų eilių bendrą atmintį, bendrą paketą skaičiuodamas vieną kartą ([MP-164](#mp-164-websocket-buferių-atmintis)).
- **MP-166** (žemas prioritetas, atlikta): **Paleisti iš išsaugotos drobės.** Paleidžiant atkuriamas visas žurnalas, po 0,24 µs vienam įvykiui. Jei retkarčiais išsaugoma drobė su paskutinio jos įvykio id ir atkuriama tik tai, kas buvo po jo, paleidimas trunka mažiau nei sekundę, kad ir koks ilgas būtų žurnalas. Reikalinga tik po kelių savaičių intensyvaus naudojimo.
