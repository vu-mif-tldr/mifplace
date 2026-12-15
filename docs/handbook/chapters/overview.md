# Apžvalga

VU/place yra bendra Vilniaus universiteto bendruomenės pikselių drobė: kiekvienas prisijungęs narys padeda vieną pikselį, palaukia minutę ir padeda kitą. Kartu jie piešia vieną paveikslą, kurio pokyčius kiekvienas mato realiu laiku.

Drobė skirta universiteto studentams ir darbuotojams, turintiems `vu.lt` el. pašto adresą. Kai pikselį galima padėti tik kartą per minutę, vienas žmogus daug nenupieš, todėl paveikslui reikia žmonių, kurie dėl jo susitaria ir jį saugo. Idėja kilo iš Reddit r/place; VU/place ją perkelia į universitetą.

![VU/place su bandomuoju paveikslu: drobė, paletė ir pikselio dėjimo mygtukas](../assets/guides/phone-landscape.png)

## Kaip tai veikia

- **Prisijungiama VU el. pašto adresu.** Tinka bet kuris patvirtintas `vu.lt` ar jo subdomeno adresas, pavyzdžiui, `vardas.pavarde@mif.stud.vu.lt`. Paskyras tvarko Clerk; kol vu.place veikia laukiančiųjų sąrašo režimu, naują paskyrą pirmiausia patvirtina administratorius.
- **Viena drobė visiems.** 128 × 128 langelių, iš viso 16 384. Drobę galima priartinti, nutolinti ir slinkti pele arba telefone dviem pirštais.
- **Fiksuota paletė.** 16 spalvų, visiems tos pačios.
- **Vienas pikselis per pauzę.** Reikia pasirinkti langelį ir spalvą, tada paspausti mygtuką. Po to mygtukas skaičiuoja laiką iki kito pikselio: numatytoji pauzė yra 60 sekundžių. Pauzės laikymąsi tikrina serveris, todėl antras skirtukas ar scenarijus nepadeda.
- **Realiu laiku visiems.** Padėtas pikselis be perkrovimo atsiranda kiekviename atvertame puslapyje, dažniausiai per sekundės dalį. Viršutinėje juostoje rodoma, kiek puslapių atverta.

## Pagrindiniai faktai

| Kas                       | Reikšmė                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| Adresas                   | https://vu.place                                                                                          |
| Kas gali prisijungti      | Žmonės, turintys patvirtintą `vu.lt` adresą (tinka ir subdomenai) ir patvirtinti iš laukiančiųjų sąrašo   |
| Drobė                     | 128 × 128 langelių (16 384)                                                                               |
| Spalvos                   | 16, fiksuotos                                                                                             |
| Pauzė                     | Numatytoji 60 s; administratoriai gali ją keisti svetainei veikiant (nuo 0 s iki 24 h)                    |
| Atnaujinimai realiu laiku | WebSocket, nauji pikseliai siunčiami paketais kas 100 ms; atsarginis būdas – apklausa (polling) kas 2–4 s |
| Istorija                  | Režimas „Istorija“ naršyklėje atkuria visą drobę iš jos žurnalo už bet kurį laikotarpį                    |
| Patikrintas pajėgumas     | 2000 naudotojų, kurių kiekvienas padeda po pikselį per minutę; išmatuota produkciniame serveryje (MP-66)  |
| Įrenginiai                | Interneto naršyklė kompiuteryje arba telefone; nieko diegti nereikia                                      |
| Naršyklės                 | Chrome ir Safari kompiuteryje ir telefone, Firefox kompiuteryje (patikrinta rankiniu būdu)                |
| Kalba                     | Lietuvių; anglų kalba planuojama (NFR-14)                                                                 |
| Paleista                  | 2026-12-12                                                                                                |

Norėdami atverti drobę telefone, nuskenuokite kodą.

<!-- The QR code as a figure 45 mm wide; a Markdown image would be drawn 120 mm high. The path is right both on GitHub and in the book (dist/ is two levels below docs/ too). -->
<figure><img src="../../assets/qr-vu-place.svg" alt="Nuskenuokite ir atverkite vu.place" width="170"><figcaption>Nuskenuokite ir atverkite vu.place</figcaption></figure>

## Kaip sudaryta ši knyga

Knygą sudaro keturios dalys. Pirmoji dalis, **Produktas**, aprašo VU/place iš išorės: tai ši apžvalga, [Naudotojo vadovas](user-guide.md) tiems, kas piešia, ir [Administratoriaus vadovas](admin-guide.md) tiems, kas prižiūri drobę. Antroji dalis, **Inžinerija**, skirta tiems, kas sistemą kuria ir eksploatuoja: [Reikalavimai ir atsekamumas](requirements.md), [Modeliai](models.md), [Architektūra](architecture.md), [Kokybė](quality.md) ir [Eksploatavimas ir saugumas](operations.md). Trečioji dalis, **Projektas**, pasakoja, kaip šešių žmonių komanda produktą sukūrė per 76 dienas: vaidmenys, laiko juosta, darbo būdas, skaičiai ir pamokos ([Projektas](project.md)). **Prieduose** surinkta informacinė medžiaga. A priedas yra [Terminų žodynas](glossary.md). Kiti keturi priedai skirti kūrėjams ir eksploatuotojams: B – [Kūrėjo vadovas](../appendices/development.md), C – [API aprašas](../appendices/api.md), D – [Apkrovos testo ataskaita](../appendices/load-test.md), E – [Diegimo instrukcija](../appendices/deploy.md). Jų originalai anglų kalba yra repozitorijoje, kataloguose `docs/` ir `deploy/`.

Knyga išaugo iš pirmojo lietuviško dokumentacijos juodraščio, kurį parengė Lukas Petkevičius. Iš jo paimti panaudos atvejų, navigacijos ir veiklos modeliai (skyrius [Modeliai](models.md)), frontend ir backend karkasų pasirinkimo aprašai ir daug lietuviškų terminų.
