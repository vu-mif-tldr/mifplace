# Projektas

VU/place sukūrė šeši Matematikos ir informatikos fakulteto pirmo kurso studentai per 76 dienas: nuo pirmojo commit 2026-10-03 iki atidavimo 2026-12-18. Adresu https://vu.place svetainė veikia nuo 2026-12-12. Šiame skyriuje aprašyta, kas ką darė, kaip ėjo laikas, kaip dirbo komanda, kokie skaičiai, kas liko nepadaryta ir ko komanda išmoko.

## Komanda ir vaidmenys

VU/place kūrė šeši žmonės. Lentelėje nurodyta kiekvieno pagrindinė sritis ir už ką jis atsakė.

| Narys               | Vaidmuo                             | Atsakomybė                                                |
| ------------------- | ----------------------------------- | --------------------------------------------------------- |
| Titas Mockevičius   | Product Owner, frontend             | Reikalavimai ir tai, kad sukurtas produktas juos atitiktų |
| Renatas Podberiozko | Frontend                            | Kad frontend ir backend veiktų kartu                      |
| Lukas Vielius       | Backend                             | Programavimas ir idėjos produktui                         |
| Rokas Petronis      | Backend                             | Programavimas ir idėjos produktui                         |
| Lukas Petkevičius   | Backend, dokumentacija              | Projekto dokumentavimas                                   |
| Dmitrij Kosmakov    | Projekto koordinatorius, full stack | Komunikacija komandoje, terminai, infrastruktūra          |

README faile nurodyti ir du DI asistentai; jie aprašyti poskyryje [Kaip dirbome](#kaip-dirbome).

## Laiko juosta

Darbas vyko nuo reikalavimų juodraščio 2026-10-03 iki viešo paleidimo 2026-12-12, o po jo iki atidavimo 2026-12-18 – apkrovos testas ir dokumentacija. Lentelė ir diagrama sudarytos pagal pull request sujungimo datas GitHub, Jira sprintus ir Confluence puslapių datas.

| Etapas                            | Datos (2026)                   | Kas vyko                                                                                                                                                                                                                                         | Šaltinis                          |
| --------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| Reikalavimai ir pradžia           | spalio 2–9 d.                  | Reikalavimų juodraštis v0.1 (26 FR, 15 NFR), repozitorija, Jira projektas su 8 epikais, Git darbo eiga ir Definition of Done (MP-17)                                                                                                             | Git, Jira sprintas 0, Confluence  |
| Veikiantis karkasas               | spalio 9–15 d.                 | Backend ir frontend karkasai (MP-52, MP-53), CI (MP-19), SQLite duomenų modelis (MP-24), Express (MP-65), paletė ir piešimas paspaudus (MP-20–MP-22)                                                                                             | Pull request #9–#17               |
| Tyrimai ir prototipai             | spalio 11–22 d.                | Veikiantis prototipas 2026-10-16; keturių duomenų perdavimo būdų prototipai ir jų apkrovos testai (MP-34); pasirinktas WebSocket (ADR-0003); VU IT atsisakė prijungti VU prisijungimą                                                            | #27, Confluence ADR-0002, 0003    |
| Drobė iš serverio                 | spalio 15–23 d.                | Drobės ir pikselių API (MP-31, MP-32), istorijos žurnalas (MP-47), mastelio keitimas ir slinkimas (MP-27), npm workspaces, Docker atvaizdas ir demonstracinis diegimas (MP-56)                                                                   | #18–#31                           |
| Sutartis ir pagrindai             | spalio 25–30 d.                | API sutartis (MP-74), MCP serveris (MP-102), bendros zod schemos (MP-103), paletė ir drobės dydis iš serverio, drobės momentinė kopija atmintyje (MP-85)                                                                                         | #36–#56                           |
| Tiesioginiai atnaujinimai         | spalio 30 d. – lapkričio 12 d. | WebSocket šliuzas ir ryšio gyvybingumo tikrinimas (MP-96), transliavimas visiems, praleistų įvykių atsiuntimas po ryšio nutrūkimo ir pakartotinis prisijungimas (MP-35, MP-36)                                                                   | #57, #61, #67                     |
| Išvaizda                          | lapkričio 11–19 d.             | Pradinis puslapis su laukiančiųjų sąrašu vu.place (MP-106), naujas drobės puslapis (MP-77), lupa, lietimo gestai (MP-29), VU bordo dizainas (MP-149); v0.4.0 ir v0.4.1                                                                           | #63–#76, #81, versijos            |
| Savas prisijungimas               | lapkričio 17–27 d.             | Paskyros su el. paštu ir slaptažodžiu (ADR-0007, MP-39), prisijungimo langai, sesija kiekvienam maršrutui, administratoriaus vykdomas blokavimas (MP-148); keturi pull request šakoje `feature/auth`                                             | #77–#80, #82                      |
| MVP                               | gruodžio 1–8 d.                | Serverio užtikrinama pauzė (MP-40), atgalinis laikmatis (MP-41), piktnaudžiavimo ribos (MP-42), saugūs pakartojimai (MP-71); šeši pull request šakoje `feature/mvp`                                                                              | #87–#93                           |
| Administratoriaus API             | gruodžio 9–10 d.               | Sričių užrakinimas ir srities atkūrimas į praeities akimirką (MP-153)                                                                                                                                                                            | #95                               |
| Paleidimas                        | gruodžio 12 d.                 | Prisijungimas perkeltas į Clerk (#99); `feature/launch`: Cloudflare proxy, Clerk laukiančiųjų sąrašas vietoj pradinio puslapio, demonstracinė versija pašalinta                                                                                  | #99–#103                          |
| Ženklas ir šlifavimas             | gruodžio 12–13 d.              | Sava piktograma ir ženklas, Clerk langai ir el. laiškai lietuviškai, horizontaliai pasuktas telefonas (MP-155)                                                                                                                                   | #98, #105–#122                    |
| Apkrovos testas ir tolesni darbai | gruodžio 13–14 d.              | 2000 naudotojų išmatuota lokaliai ir produkcinėje VM (MP-66); pataisymai MP-165, MP-166, MP-151, MP-167, MP-163, MP-164                                                                                                                          | #123–#129, Confluence             |
| Istorijos režimas, v0.5.0         | gruodžio 14 d.                 | Timelapse atkuriamas puslapyje iš įvykių žurnalo (FR-20, MP-49, MP-111); versija v0.5.0 įdiegta tą patį vakarą                                                                                                                                   | #130, #131, versija v0.5.0        |
| Taisyklės, patikros, klaviatūra   | gruodžio 15 d.                 | Taisyklės ir privatumo politika (FR-26, MP-168), apkrovos testas iš eduroam ir apklausa per Cloudflare (MP-163), `/health` su būsena `degraded`, `/assets` talpykla metams (MP-64), drobė klaviatūra (MP-159); versijos v0.5.1, v0.5.2 ir v0.5.3 | #132–#142, versijos v0.5.1–v0.5.3 |
| Dokumentacija                     | gruodžio 14–18 d.              | Ši knyga                                                                                                                                                                                                                                         | Git                               |

```mermaid
---
config:
  gantt:
    fontSize: 14
    sectionFontSize: 14
    barHeight: 20
    barGap: 4
    leftPadding: 95
    rightPadding: 40
---
gantt
  todayMarker off
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  tickInterval 1week
  section Pradžia
  Reikalavimai, sprintas 0                  :s0, 2026-10-02, 2026-10-09
  Veikiantis karkasas, sprintas 1           :s1, 2026-10-09, 2026-10-15
  section Pagrindai
  Prototipai, perdavimas (MP-34)            :p1, 2026-10-11, 2026-10-22
  Drobė iš serverio, Docker                 :p2, 2026-10-15, 2026-10-23
  API sutartis, bendri tipai, MCP           :p3, 2026-10-25, 2026-10-30
  section Funkcijos
  Tiesioginiai atnaujinimai per WebSocket   :f1, 2026-10-30, 2026-11-12
  Nauja išvaizda, gestai telefone, v0.4     :f2, 2026-11-15, 2026-11-19
  Savas prisijungimas (feature/auth)        :f3, 2026-11-17, 2026-11-27
  Pauzė, ribos (feature/mvp)                :f4, 2026-12-01, 2026-12-08
  Administratoriaus API, užrakinimas, atkūrimas :f5, 2026-12-09, 2026-12-10
  section Paleidimas
  Paleidimas vu.place                       :milestone, m1, 2026-12-12, 0d
  Ženklas, Clerk lietuviškai, telefonai     :l2, 2026-12-12, 2026-12-14
  Apkrovos testas MP-66 ir pataisymai       :l3, 2026-12-13, 2026-12-15
  Istorijos režimas, v0.5.0                 :milestone, m3, 2026-12-14, 0d
  Taisyklės, klaviatūra, v0.5.1–v0.5.3      :l5, 2026-12-15, 2026-12-16
  Dokumentacija                             :l4, 2026-12-14, 2026-12-18
  Atidavimas                                :milestone, m2, 2026-12-18, 0d
```

### Planas ir tikrovė

Planas buvo užrašytas trijose vietose: reikalavimų juodraštyje, projekto pradiniame Confluence puslapyje ir Jira sprintuose. Lentelėje jie palyginti su tuo, kas įvyko iš tikrųjų.

| Planas (datos 2026 m.)                               | Planuota                        | Iš tikrųjų                                                   | Skirtumas                                              |
| ---------------------------------------------------- | ------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------ |
| Viešas paleidimas (reikalavimai v0.1, „Apribojimai“) | Lapkričio vidurys               | gruodžio 12 d.                                               | Maždaug 4 savaitėmis vėliau                            |
| Prototipas (pradinis Confluence puslapis)            | spalio 16 d.                    | spalio 16 d.                                                 | Laiku                                                  |
| Švelnus terminas (pradinis Confluence puslapis)      | gruodžio 8 d.                   | MVP sujungtas į `main` gruodžio 8 d.                         | MVP – laiku                                            |
| Galutinis terminas (pradinis Confluence puslapis)    | gruodžio 22 d.                  | Paleidimas gruodžio 12 d.                                    | 10 dienų anksčiau                                      |
| Sprintas 0, pradžia                                  | spalio 2–9 d.                   | Uždarytas spalio 9 d.                                        | Laiku                                                  |
| Sprintas 1, „Walking skeleton“                       | spalio 9–15 d.                  | Uždarytas spalio 15 d.                                       | Laiku                                                  |
| Sprintas 2                                           | spalio 15–22 d.                 | Uždarytas spalio 23 d.                                       | 1 diena vėliau                                         |
| Sprintas 3, „Realtime updates“                       | spalio 23–30 d.                 | Tikslas sujungtas lapkričio 12 d., uždarytas lapkričio 29 d. | Tikslas – 13 dienų vėliau, sprintas atviras 5 savaites |
| Sprintas 4, „Cooldown + rate limit“                  | lapkričio 29 d. – gruodžio 6 d. | Tikslas sujungtas gruodžio 8 d., sprintas vis dar atviras    | Tikslas – 2 dienomis vėliau                            |

Sprintai truko po vieną savaitę. Sprintas 3 išsiskiria: jo tikslui – tiesioginiams atnaujinimams – prireikė momentinės kopijos su kontroliniu tašku, šliuzo, transliavimo, praleistų įvykių atsiuntimo ir pakartotinio prisijungimo (pull request #56, #57, #61 ir #67), o jie buvo sujungiami tris savaites. Sprintas liko atviras penkias savaites, nes komandai teko sustabdyti projektą dėl kitų studijų darbų. Sprintas 4 prasidėjo tą dieną, kai buvo uždarytas sprintas 3, o po jo naujas sprintas nebepradėtas.

Jira užduotims nebuvo suteikiami įverčiai (story points), todėl Jira negali nubraižyti sprinto burndown ar velocity grafikų. Lentelė ir diagrama skaičiuoja užduotis pagal Jira duomenis, paimtus 2026-12-15 ([docs/handbook/sources/jira.json](../sources/jira.json); diagramą perbraižo `npm run handbook:jira`). Epikai neskaičiuojami: jie grupuoja darbą.

| Sprintas                   | Truko                         | Užduočių sprinte | Uždaryta per sprintą | Iš jų atmesta |
| -------------------------- | ----------------------------- | ---------------: | -------------------: | ------------: |
| 0, pradžia                 | 7 d.                          |               14 |                    3 |             0 |
| 1, „Walking skeleton“      | 6 d.                          |               23 |                   21 |             5 |
| 2                          | 8 d. (planuota 7)             |               28 |                    8 |             1 |
| 3, „Realtime updates“      | 37 d. (planuota 7)            |               38 |                   52 |            13 |
| 4, „Cooldown + rate limit“ | 16 d. ir tęsiasi (planuota 7) |               19 |                   21 |             4 |

„Užduočių sprinte“ – kiek užduočių bent kartą buvo įtrauktos į sprintą. „Uždaryta per sprintą“ – visos per tą laiką uždarytos užduotys, ir tos, kurios į sprintą nebuvo įtrauktos: 60 užduočių nepateko į jokį sprintą. Sprinto 4 metu uždaryta 21 užduotis, bet tik 5 iš jų buvo sprinte. „Atmesta“ – uždaryta kaip „Won't fix“ arba „Can't reproduce“.

![Sukurtos ir uždarytos Jira užduotys (be epikų), sumuojant nuo 2026-10-02 iki 2026-12-15. Uždaryta – atlikta arba atmesta. Fone – sprintai.](../assets/jira-progress.svg)

Užduočių sąrašas augo šuoliais: spalio 7 d. sukurtos 39 užduotys (pradinis backlog), spalio 23 d. – 27, lapkričio 15 d. – 25 kartu su devyniais idėjų epikais. Lapkričio 27 d. 12 užduočių uždaryta per kelias minutes: tą dieną 12:59 į `main` sujungtas savas prisijungimas (#82), ir Jira lenta sutvarkyta vienu kartu. Todėl uždarymo linija rodo, kada užduotys pažymėtos Jira, o ne tiksliai, kada darbas padarytas.

## Kaip dirbome

Kiekvienas pakeitimas prasidėdavo kaip Jira užduotis, eidavo per šaką ir peržiūrėtą pull request, o į serverį patekdavo kaip Docker atvaizdas, sukurtas iš `main`.

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
---
flowchart LR
  subgraph work["1. Darbas"]
    direction TB
    J["Jira užduotis<br/>MP-nn"] --> B["Viena šaka<br/>vienai užduočiai"] --> PR["Pull<br/>request"]
  end
  subgraph check["2. Patikros"]
    direction TB
    CI["CI: tipai, lint,<br/>surinkimas, testai,<br/>audit, CodeQL"] ~~~ R["Claude kodo<br/>peržiūra,<br/>komandos nario<br/>patvirtinimas"]
  end
  subgraph merge["3. Sujungimas"]
    direction TB
    I["Integracinė<br/>šaka didesnei<br/>funkcijai"] -.-> M["Apsaugota<br/>šaka main"]
  end
  subgraph ship["4. Diegimas"]
    direction TB
    D["Docker atvaizdas<br/>GHCR"] --> S["Rankinis<br/>diegimas<br/>VPS serveryje"] --> V["vu.place"]
  end
  work --> check --> merge --> ship
```

### Jira

Užduočių sąrašas (backlog) buvo Jira projekte MP. Jis pradėtas 2026-10-07 su 8 epikais (paruošimas, drobės sąsaja, backend, tiesioginiai atnaujinimai, autentifikavimas ir pauzė, diegimas, istorija ir timelapse, dokumentacija), o 2026-11-15 pridėti dar 9 – idėjoms po paleidimo, pavyzdžiui, laiko mašinai, šilumos žemėlapiui ir fakulteto ekranui. Naudotojų istorijos rašomos naudotojo požiūriu („Kaip studentas, galiu keisti drobės mastelį ir ją slinkti“). Šakose, commit ir pull request nurodoma jų užduotis, pavyzdžiui, `MP-40: One pixel per person per cooldown`. Pakeitimai be užduoties žymimi `[nojira]`.

### Confluence

Confluence buvo saugoma tai, ką reikėjo nuspręsti ir išlaikyti: kurso užduotis, technologijų rinkinys, Git ir Jira darbo eiga su Definition of Done (sujungta į `main`, patikros sėkmingos, priėmimo kriterijai įvykdyti), reikalavimai nuo v0.2 ir aštuoni architektūrinių sprendimų įrašai (ADR-0001–ADR-0008). Apkrovos testo rezultatams skirtas atskiras puslapis su rekomendacijomis; visa ataskaita pateikta priede [Apkrovos testo ataskaita](../appendices/load-test.md). Dokumentai, kurie keičiasi kartu su kodu (API aprašas, paruošimo ir eksploatavimo instrukcijos), saugomi repozitorijoje kaip Markdown failai.

### GitHub

- **Viena šaka vienai užduočiai**, pavadinta pagal Jira raktą: `feature/MP-40-cooldown`, `fix/...` klaidoms, `docs/...` dokumentacijai.
- **`main` apsaugota.** Tiesiogiai į ją rašyti (push) negalima; pull request turi patvirtinti vienas peržiūrėtojas.
- **Integracinės šakos** surinkdavo didesnę funkciją, kol ji patekdavo į `main`: `feature/auth` (4 pull request, sujungta 2026-11-27), `feature/mvp` (6, sujungta 2026-12-08) ir `feature/launch` (3, sujungta 2026-12-12). Kiekvieną jų buvo galima peržiūrėti mažais žingsniais, o į `main` funkcija pateko vientisa.
- **CI** (GitHub Actions) vykdoma kiekvienam pull request: tipų tikrinimas, lint, Prettier, surinkimas ir visi testai, padengimo duomenys siunčiami į Codecov, taip pat `npm audit` ir CodeQL. Docker atvaizdas pull request metu kuriamas tik tada, kai keičiasi Dockerfile arba priklausomybės.
- **Automatinė kodo peržiūra.** Nuo 2026-10-21 (#23) kiekvieną pull request dar peržiūri Claude per `anthropics/claude-code-action` ir pastabas paskelbia komentarais.
- **Atvaizdai ir versijos.** Kiekvienas sujungimas į `main` paskelbia atvaizdą `ghcr.io/vu-mif-tldr/mifplace:main`. Versija išleidžiama rankiniu būdu iš Actions skirtuko. Serveris tik parsisiunčia atvaizdus; atnaujinimo žingsniai aprašyti [Diegimo instrukcijoje](../appendices/deploy.md).

### Komunikacija

Komanda susitikdavo gyvai ir bendravo universiteto Microsoft Teams. Užduotys, jų aptarimas ir būsena buvo Jira, sprendimai ir reikalavimai – Confluence, kodo aptarimai – pull request GitHub.

Projekto idėją, komandos pavadinimą ir domeną komanda rinko kartu: variantai buvo surašyti į Google Sheets lentelę, o geriausias išrinktas balsavimu.

### DI asistentai

README faile nurodyti dar du komandos nariai: Klaudija Antropikienė ir Gėpėtė Openaitytė. Taip komanda pavadino Claude (Anthropic) ir ChatGPT (OpenAI). Tai buvo įrankiai, ne nariai.

- **Claude Code** rašė ir keitė kodą pagal Jira užduotį. Keli agentai galėjo dirbti vienu metu, kiekvienas savo Git worktree ir savo šakoje, todėl jų pakeitimai nesimaišė. Taip parengtas ir šios knygos juodraštis – po vieną skyrių kiekvienam agentui.
- **Kodo peržiūra GitHub** – taip pat Claude (žr. aukščiau): jis perskaito kiekvieną pull request ir jį pakomentuoja.
- **MCP serveris** (`mcp/`, MP-102, 2026-10-28) leidžia asistentui pažvelgti į kūrėjo kopijos SQLite duomenų bazę. Serveris atidaro failą tik skaitymui, todėl niekada negali pakeisti įvykių žurnalo. Jis siūlo įrankius `canvas_size`, `palette` ir `pixel_history` (vieno langelio įvykiai), o SQL schemą – kaip išteklių. Į klausimą, pavyzdžiui, „kas ir kada nudažė langelį (12, 40)“, atsakoma nerašant SQL.

Ne tik kodui komanda naudojo asistentus: konsultacijoms, mokymuisi ir patarimams, rutininėms užduotims automatizuoti. Naudoti OpenAI (ChatGPT), GitHub Copilot, Anthropic (Claude) ir Hermes modeliai. Viskas, ką parašė asistentas, ėjo per tą patį pull request, peržiūrą ir CI patikras kaip ir bet kuris kitas pakeitimas.

## Skaičiais

Skaičiai apima visą komandą ir paimti 2026-12-14 iš `main`, commit `44d7021`, jei nenurodyta kitaip.

| Rodiklis                                | Reikšmė                                                             |
| --------------------------------------- | ------------------------------------------------------------------- |
| Dienos nuo pirmojo commit iki paleidimo | 70 (2026-10-03 – 2026-12-12)                                        |
| Dienos nuo pirmojo commit iki atidavimo | 76                                                                  |
| Commit                                  | 581 visose šakose (464 be merge commit); 341 pasiekiami iš `main`   |
| Pull request                            | 129 atidaryti, 122 sujungti (109 į `main`, 13 į integracines šakas) |
| Jira užduotys                           | 158, iš jų 17 epikų; 103 uždarytos (22 kaip Won't fix), 55 atviros  |
| Confluence puslapiai                    | 23, iš jų 8 ADR                                                     |
| Automatiniai testai                     | 886 testai 78 failuose, visi sėkmingi (Vitest)                      |
| Duomenų bazės migracijos                | 16                                                                  |
| Pažymėtos versijos                      | 3 (v0.4.0 2026-11-15, v0.4.1 2026-11-16, v0.5.0 2026-12-14)         |

Po šio momento, 2026-12-15, išleistos dar trys versijos (v0.5.1, v0.5.2 ir v0.5.3) ir sujungti pull request #132–#143.

Kodo eilutės pagal darbo sritį (workspace): skaičiuojami Git sekami `.ts`, `.vue`, `.css`, `.sql`, `.js`, `.mjs` ir `.html` failai, be `package-lock.json`. Testai – tai `*.test.ts` failai.

| Darbo sritis | Kas                                                    | Kodo eilutės | Testų eilutės |
| ------------ | ------------------------------------------------------ | -----------: | ------------: |
| `frontend`   | Vue programa                                           |        6 372 |         4 741 |
| `backend`    | Express serveris, HTTP API, WebSocket                  |        3 992 |         6 820 |
| `tools`      | Duomenų užpildymas, paletės eksportas, apkrovos testas |        2 554 |           663 |
| `db`         | SQLite prieiga ir 16 migracijų                         |        1 519 |         1 440 |
| `shared`     | API schemos ir drobės geometrija                       |          556 |           344 |
| `mcp`        | MCP serveris tik skaitymui                             |          128 |           149 |
| **Iš viso**  |                                                        |   **15 121** |    **14 157** |

Backend turi daugiau testų eilučių nei kodo. Duomenų perdavimo tyrimo prototipai (`prototypes/`, 3 030 eilučių) neįskaičiuoti, nes jie nėra produkto dalis.

## Ko nepadarėme

Produkte nėra keturių juodraščio reikalavimų su prioritetu M (būtina) ir S (pageidautina), taip pat dviejų nefunkcinių reikalavimų. Reikalavimų ID tokie patys kaip skyriuje [Reikalavimai ir atsekamumas](requirements.md).

| Reikalavimas                                      | Prioritetas | Būsena 2026-12-14                                       | Priežastis                                                                                        |
| ------------------------------------------------- | ----------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| FR-1: prisijungimas su VU paskyra (Entra ID)      | M           | Pakeistas: Clerk paskyros su patvirtintu `vu.lt` adresu | VU IT nejungia studentų projektų prie universiteto prisijungimo (užklausa ITPC-174048, ADR-0002)  |
| FR-3: drobė matoma neprisijungus                  | S           | Neįgyvendinta: kiekvienam maršrutui reikia sesijos      | Kartu su prisijungimu maršrutai padaryti „uždaryti pagal nutylėjimą“ (MP-147, ADR-0007)           |
| FR-17: administratoriaus puslapis                 | S           | Tik API, be langų (MP-152)                              | Administratoriaus API baigtas 2026-12-10, likus dviem dienoms iki paleidimo                       |
| FR-22: drobės užšaldymas nustatytą dieną          | S           | Neįgyvendinta                                           | Kol kas nereikia: administratorius vietoj to gali užrakinti visą drobę (`POST /api/admin/locks`)  |
| NFR-5: kasdienė atsarginė kopija už serverio ribų | –           | Tik kopija prieš kiekvieną atnaujinimą (MP-73)          | Neplanuota: automatinė atsarginė kopija liktų toje pačioje VM                                     |
| NFR-14: lietuvių ir anglų kalbos                  | –           | Tik lietuvių                                            | Visi tekstai yra viename faile (`frontend/src/texts.ts`), todėl šalia jų galima pridėti angliškus |

Taisyklių ir privatumo politikos puslapiai (FR-26) buvo paskutinis neįgyvendintas M reikalavimas. Jų Jira užduotis (MP-168) atidaryta 2026-12-14, o puslapiai veikia nuo 2026-12-15 (v0.5.1). Užduotis uždaryta be vieno kriterijaus: politikos tekstą dėl BDAR turėjo peržiūrėti teisininkas, bet to nebuvo padaryta ir nebus, nes projektas netrukus baigiamas.

Ištrintų paskyrų duomenų ištrynimas po metų ir senesnių nei metai atsarginių kopijų ištrynimas, kurį numatė privatumo politika, neįgyvendintas (MP-171, Won't fix). Projektas bus uždarytas 2027 m. pradžioje, per vieną–tris mėnesius, todėl iki tol nė viena ištrinta paskyra ir nė viena kopija metų nesulauks. Baigiant projektą ištrinama duomenų bazė su visais asmens duomenimis, visos jos atsarginės kopijos ir Clerk programa su paskyromis; tai dabar nurodyta ir politikoje. Iki tol prašymai ištrinti žmogaus duomenis vykdomi rankiniu būdu.

### Kas toliau

1. Išorinė veikimo patikra su įspėjimais komandai (MP-169): `GET /health` jau praneša būseną `degraded` ir jos priežastį, trūksta tik paslaugos, kuri jį stebėtų. Automatinio diegimo po sujungimo į `main` (MP-45) nebus: projektas baigiamas.
2. Administratoriaus puslapis, veikiantis per esamą administratoriaus API (MP-152).
3. Epikai po paleidimo: šilumos žemėlapis (MP-135) ir fakulteto ekranas (MP-138). Istorijos režimas jau daro tai, ką aprašė laiko mašinos epikas (MP-134): visa istorija atkuriama naršyklėje.
4. Testuojant rasti prieinamumo trūkumai: 44 px lietimo sritys telefonuose (MP-160) ir testas tikruose telefonuose (MP-144). Drobės valdymas klaviatūra (MP-159) įgyvendintas 2026-12-15 (v0.5.3).
5. Angliški tekstai (NFR-14).
6. Universiteto tinklai kituose pastatuose ir telefonuose, piko valandą. MP-163 uždaryta 2026-12-16 be šių matavimų: 2026-12-15 išmatuota, kad eduroam MIF išeina per vieną IPv4 adresą be IPv6, o atsarginis būdas – apklausa (polling) – per Cloudflare veikia: 600 naudotojų iš vieno adreso, nė vienos nepavykusios apklausos.

## Ko išmokome

> [!TODO]
> Šios pamokos išvestos iš commit, Jira ir Confluence. Komanda turėtų jas peržiūrėti, papildyti savais žodžiais ir nurodyti, su kuriomis sutinka.

**Matuoti, o ne spėlioti.** Reikalavimuose apkrova nusakyta jungtimis ir pikseliais per sekundę (NFR-3: 500 jungčių, 25 pikseliai per sekundę), o apkrovos testą (MP-66) sudarėme iš 2000 naudotojų, kurių kiekvienas padeda po pikselį per minutę. Matavimas 2026-12-13 parodė, kad pikselių dėjimui atsarga buvo apie 100 kartų didesnė nei reikia, o tikroji riba – visų 2000 puslapių perkrovimas vienu metu: serveris kiekvienai užklausai iš naujo sudarydavo ir serializuodavo 16 384 langelius. Į tai nerodė joks reikalavimas. Pataisymas (MP-165) užtruko mažiau nei dieną, o puslapiai ėmė įsikelti maždaug dvigubai greičiau.

**Testuoti tikrąjį kelią, ne tik lokalų.** Lokalus apkrovos testas buvo sėkmingas. Tas pats testas produkcinėje VM per Cloudflare 2026-12-14 parodė, kad Cloudflare iš vieno kliento adreso priima tik apie 1300–1480 WebSocket jungčių, o likusioms atsako `503`. Cloudflare šios ribos nedokumentuoja – ją išmatavome. Auditorija už vieno universiteto NAT adreso galėtų ją pasiekti. Tą pačią dieną paaiškėjo, kad pačios programos užklausų ribos vienam IP adresui tokią auditoriją atmestų dar anksčiau. Abi problemas ištaisėme (MP-163 – atsarginė apklausa, MP-167 – ribos vienam naudotojui), bet tik todėl, kad testą paleidome tikruoju keliu. Iš universiteto eduroam 2026-12-15 Cloudflare praleido visus 2000 ryšių: riba nėra pastovus skaičius, todėl atsarginė apklausa lieka.

**Nekurti to, ką paslauga jau daro gerai.** Kai VU IT atsisakė prijungti universiteto prisijungimą, sukūrėme savas paskyras: el. paštą ir slaptažodį, sesijas, slaptažodžio atkūrimą, sprendėme pašto serverio klausimą (MP-67) ir sukūrėme laukiančiųjų sąrašą su dvigubu patvirtinimu (MP-106). Tai užtruko nuo 2026-11-10 iki 2026-11-27. 2026-12-12 visa tai vienu pull request (#99) pakeitėme Clerk, o slaptažodžių kodą ištrynėme tą pačią dieną (#107). Kartu su Clerk gavome ir laukiančiųjų sąrašą, el. laiškus bei paskyros ištrynimą.

**Sprinto tikslas turi tilpti į vieną savaitę.** Sprintas 3 „Realtime updates“ buvo suplanuotas vienai savaitei, o liko atviras penkias. Tiesioginiai atnaujinimai buvo vienas tikslas, bet keli darbai: protokolas, šliuzas, praleistų įvykių atsiuntimas, pakartotinis prisijungimas. Jei būtume juos išskaidę, sprintai būtų rodę pažangą kas savaitę. Dėl to žlugo ir planas paleisti svetainę lapkričio viduryje: paleidome ją 2026-12-12.

**Funkcijas kurti ant duomenų modelio.** ADR-0001 (2026-10-13) įvykių žurnalą padarė vieninteliu tiesos šaltiniu: pikselis niekada neperrašomas, tik pridedamas. Po dviejų mėnesių srities atkūrimui į praeities akimirką (MP-153) nereikėjo jokios naujos saugyklos: atkūrimas prideda naujus pikselius, o istorijoje lieka ir senieji, ir naujieji. Iš to paties žurnalo vėliau padarytas ir timelapse: režimas „Istorija“ (MP-49) tik skaito žurnalą ir jį atkuria naršyklėje.

**Ištirti prieš pasirenkant sprendimą.** Atlikdami MP-34 sukūrėme keturių duomenų perdavimo būdų (WebSocket, SSE, long polling, short polling) prototipus su vienu protokolu ir išbandėme juos apkrova iki 2000 žiūrovų, o tik tada pasirinkome WebSocket (ADR-0003, 2026-10-22). Šis pasirinkimas pasiteisino iki pat paleidimo ir 2000 naudotojų testo; vėliau tik pridėjome atsarginį būdą atmestoms jungtims.
