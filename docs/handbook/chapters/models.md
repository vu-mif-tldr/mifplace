# Modeliai

Šiame skyriuje VU/place parodyta trimis modeliais: kas ką gali daryti sistemoje (panaudos atvejai), kaip pereinama tarp langų (navigacija) ir kas vyksta padedant pikselį (veikla). Pirmąsias šių diagramų versijas pirmajame dokumentacijos juodraštyje parengė Lukas Petkevičius. Čia jos atnaujintos pagal sistemą, kokia ji yra 2026-12-15: prisijungimas per Clerk su laukiančiųjų sąrašu, režimas „Istorija“ ir taisyklių bei privatumo politikos puslapiai.

## Panaudos atvejai

Sistemą naudoja trys veikėjai. **Lankytojas** dar neturi paskyros arba neprisijungęs. **Narys** yra prisijungęs žmogus su patvirtintu VU el. pašto adresu. **Administratorius** yra narys, kurio adresas nurodytas serverio nustatyme `ADMIN_EMAILS`: jis gali viską, ką gali narys, ir dar moderuoti drobę.

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
    nodeSpacing: 14
    rankSpacing: 50
---
flowchart LR
    visitor["Lankytojas"]
    member["Narys"]
    admin["Administratorius"]
    subgraph gV["Lankytojo atvejai"]
        direction TB
        uc1(["Įsirašyti į laukiančiųjų sąrašą"])
        uc2(["Priimti kvietimą ir užsiregistruoti"])
        uc3(["Prisijungti"])
        uc4(["Skaityti taisykles ir privatumo politiką"])
    end
    subgraph gM["Nario atvejai"]
        direction TB
        uc5(["Žiūrėti, slinkti ir didinti drobę"])
        uc6(["Padėti pikselį"])
        uc7(["Laukti pauzės pabaigos"])
        uc8(["Matyti kitų pikselius realiu laiku"])
        uc9(["Peržiūrėti drobės istoriją"])
        uc10(["Atsijungti, ištrinti paskyrą"])
        uc6 -. "«include»" .-> uc7
    end
    subgraph gA["Administratoriaus atvejai"]
        direction TB
        ua1(["Patvirtinti laukiančiuosius"])
        ua2(["Užblokuoti naudotoją, užbaigti jo sesijas"])
        ua3(["Dėti pikselius be pauzės"])
        ua4(["Užrakinti drobės sritį"])
        ua5(["Atkurti sritį ankstesniu momentu"])
        ua6(["Keisti pauzės trukmę"])
    end
    visitor --> gV
    member --> gM
    admin --> gA
    admin -. "yra ir narys" .-> member
    classDef actor fill:#7a003f,stroke:#7a003f,color:#ffffff,font-weight:600
    class visitor,member,admin actor
```

Taisykles ir privatumo politiką gali skaityti kiekvienas, taip pat ir narys. Laukiančiuosius administratorius patvirtina Clerk valdymo skydelyje (Clerk Dashboard), kitus administratoriaus veiksmus atlieka per `/api/admin/*` maršrutus ([Administratoriaus vadovas](admin-guide.md)).

| Panaudos atvejis                         | Reikalavimai       | Kur aprašyta                                                           |
| ---------------------------------------- | ------------------ | ---------------------------------------------------------------------- |
| Skaityti taisykles ir privatumo politiką | FR-26              | https://vu.place/terms, https://vu.place/privacy                       |
| Įsirašyti į sąrašą, priimti kvietimą     | FR-2               | [Naudotojo vadovas](user-guide.md#įsirašymas-į-laukiančiųjų-sąrašą)    |
| Prisijungti, atsijungti                  | FR-2, FR-4         | [Naudotojo vadovas](user-guide.md#prisijungimas)                       |
| Žiūrėti, slinkti ir didinti drobę        | FR-5, FR-6, FR-11  | [Naudotojo vadovas](user-guide.md#slinkimas-ir-mastelis)               |
| Padėti pikselį, laukti pauzės pabaigos   | FR-7, FR-8, FR-10  | [Naudotojo vadovas](user-guide.md#pikselio-padėjimas)                  |
| Matyti kitų pikselius realiu laiku       | FR-9, NFR-1, NFR-7 | [Naudotojo vadovas](user-guide.md#kitų-žmonių-pikseliai)               |
| Peržiūrėti drobės istoriją               | FR-20              | [Naudotojo vadovas](user-guide.md#istorijos-peržiūra)                  |
| Ištrinti paskyrą                         | NFR-12             | [Naudotojo vadovas](user-guide.md#paskyros-ištrynimas)                 |
| Užblokuoti naudotoją, užbaigti sesijas   | FR-13              | [Administratoriaus vadovas](admin-guide.md#naudotojo-blokavimas)       |
| Dėti pikselius be pauzės                 | FR-14              | [Administratoriaus vadovas](admin-guide.md#pikselių-dėjimas-be-pauzės) |
| Užrakinti sritį, atkurti sritį           | FR-15, FR-22       | [Administratoriaus vadovas](admin-guide.md#srities-atkūrimas)          |
| Keisti pauzės trukmę                     | FR-16              | [Administratoriaus vadovas](admin-guide.md#pauzės-keitimas)            |

## Navigacija

Puslapis yra vienas: kurį langą rodyti, nusprendžia [`App.vue`](../../../frontend/src/App.vue) pagal Clerk būseną ir serverio atsakymą `GET /api/auth/me`. Prisijungimo, registracijos ir paskyros formos yra Clerk langai lietuvių kalba.

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
    nodeSpacing: 30
    rankSpacing: 45
---
flowchart TB
    open(["Atidaro vu.place"]) --> s1
    s1["1.0 Prisijungimo langas"]
    s2["2.0 Clerk: prisijungimas<br/>el. pašto kodu, slaptažodžiu ar prieigos raktu"]
    s3["3.0 Clerk: laukiančiųjų sąrašas"]
    mail[/"El. paštas: kvietimas"/]
    s4["4.0 Clerk: registracija pagal kvietimą"]
    s5["5.0 Prieiga atmesta<br/>ne VU adresas arba užblokuota"]
    s6["6.0 Drobės puslapis"]
    s7["7.0 Režimas „Istorija“"]
    s8["8.0 Clerk: paskyros valdymas"]
    s9["Taisyklės ir privatumas"]
    s1 -- "Prisijungti" --> s2
    s1 -- "Įsirašyti į sąrašą" --> s3
    s3 -. "administratorius patvirtina" .-> mail
    mail -- "nuoroda /sign-up" --> s4
    s4 -- "paskyra sukurta" --> s6
    s2 -- "VU adresas patvirtintas" --> s6
    s2 -- "ne VU adresas, užblokuota" --> s5
    s5 -- "pridėti VU adresą" --> s8
    s6 -- "laikrodžio mygtukas" --> s7
    s7 -- "Grįžti į gyvą drobę, Escape" --> s6
    s6 -- "paskyros mygtukas" --> s8
    s8 -- "atsijungti, ištrinti paskyrą" --> s1
    s1 -- "nuoroda po kortele" --> s9
    s6 -- "paskyros meniu" --> s9
    classDef clerk fill:#f4e9ef,stroke:#7a003f
    classDef outside fill:#fff3e0,stroke:#c26a00
    class s2,s3,s4,s8 clerk
    class mail,open outside
```

Šviesiai rausvi langai yra Clerk, oranžiniai yra už sistemos ribų (naršyklė, el. paštas). Taisyklės ir privatumo politika (FR-26) atsidaro ir neprisijungus; nuorodos į jas yra ir registracijos formoje, ir Clerk langų apačioje. Kol Clerk ar serveris atsako, rodomas įkėlimo langas; jis diagramoje praleistas.

## Veikla: pikselio padėjimas

Diagrama rodo, kas vyksta nuo paspaudimo iki pikselio kitose naršyklėse. Tikrinimų tvarka atitinka serverio kodą: pirmiausia pigios patikros, tada viena duomenų bazės transakcija. Atsakymų kodai ir pakartojimai aprašyti skyriuje [Architektūra](architecture.md#pikselio-kelias).

```mermaid
---
config:
  flowchart:
    useMaxWidth: false
    nodeSpacing: 26
    rankSpacing: 26
---
flowchart TB
    start(( )) --> a1["Narys pasirenka langelį ir spalvą,<br/>patvirtina: POST /api/pixels"]
    a1 --> d1{"Sesija,<br/>VU adresas,<br/>neužblokuotas?"}
    d1 -- "ne" --> r1["401 / 403:<br/>prisijungimo langas"]
    d1 -- "taip" --> d2{"Riba, vieta,<br/>spalva tinka?"}
    d2 -- "ne" --> r2["429 / 400:<br/>rodoma klaida"]
    d2 -- "taip" --> d3{"Transakcija:<br/>requestId<br/>jau įrašytas?"}
    d3 -- "ne" --> d4{"Sritis laisva,<br/>pauzė baigėsi?"}
    d4 -- "ne" --> r3["423 / 429: priežastis<br/>ir likęs laikas"]
    d4 -- "taip" --> a3["Įvykis įrašomas į žurnalą,<br/>langelis pakeičiamas atmintyje"]
    d3 -- "taip: tas pats įvykis" --> ok
    a3 --> ok["201: pikselis nupiešiamas,<br/>prasideda pauzė"]
    a3 --> a5["Per ≤ 100 ms paketas per<br/>WebSocket kitoms naršyklėms"]
    ok --> stop((( )))
    a5 --> stop
    classDef bad fill:#fdecea,stroke:#c62828
    classDef good fill:#e8f5e9,stroke:#2e7d32
    class r1,r2,r3 bad
    class a3,ok good
```

Jei atsakymas negaunamas, puslapis tą pačią užklausą su tuo pačiu `requestId` pakartoja po 0,5 s ir 1,5 s. Transakcija randa pirmąjį įvykį ir grąžina jį, todėl pikselis neįrašomas du kartus, o pauzė neskaičiuojama iš naujo.
