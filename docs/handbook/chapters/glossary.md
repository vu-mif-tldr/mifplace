# Terminų žodynas

## Produktas

| Terminas                                       | Paaiškinimas                                                                                                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Administratoriaus veiksmų žurnalas (admin log) | Lentelė `admin_log`: kuris administratorius ką padarė, kam ir kada                                                                 |
| Administratorius (administrator)               | Naudotojas, nurodytas serverio `ADMIN_EMAILS`; gali užblokuoti naudotojus, užrakinti ir atkurti sritis bei keisti pauzę            |
| Atkūrimas (restore)                            | Administratoriaus veiksmas, kuris pridėdamas naujus įvykius sugrąžina sritį į tokią būseną, kokia ji buvo ankstesniu momentu       |
| Bandomasis vykdymas (dry run)                  | Atkūrimas, kuris tik parodo, ką pakeistų ir kurios paskyros nuo to momento keitė sritį                                             |
| Blokavimas (block)                             | Administratoriaus draudimas vienai paskyrai; serveris atmeta visas jos užklausas ir uždaro jos ryšius realiu laiku                 |
| Drobė (canvas)                                 | Bendras paveikslas: 128 × 128 langelių tinklelis, kiekvienas langelis yra vienos paletės spalvos                                   |
| Kvietimas (invitation)                         | Laiškas, kurį Clerk siunčia, kai administratorius patvirtina žmogų iš laukiančiųjų sąrašo; per jį atveriama registracija           |
| Langelis (cell)                                | Vienas drobės kvadratėlis, nurodomas jo stulpeliu ir eilute (x, y)                                                                 |
| Laukiančiųjų sąrašas (waitlist)                | Žmonių, paprašiusių prisijungti, sąrašas; administratorius juos patvirtina Clerk, todėl paleidžiant žmones galima įleisti grupėmis |
| Lupa (loupe)                                   | Didinamasis stiklas, rodantis langelius po pirštu ar žymekliu, kad būtų galima pasirinkti tinkamą                                  |
| Paletė (palette)                               | 16 spalvų, kurias gali turėti pikselis                                                                                             |
| Pasirinktas langelis (selected cell)           | Langelis, į kurį bus padėtas pikselis; kol mygtukas nepaspaustas, rodomos jo koordinatės                                           |
| Pauzė (cooldown)                               | Laukimas tarp dviejų to paties naudotojo pikselių; numatytoji trukmė – 60 s                                                        |
| Pikselis (pixel)                               | Vienas padėjimas: naudotojas suteikia vienam langeliui vieną spalvą                                                                |
| Prisijungusiųjų skaičius (online count)        | Skaičius viršutinėje juostoje: kiek puslapių šiuo metu turi atvertą drobę                                                          |
| Režimas „Istorija“ (History mode)              | Drobės puslapio režimas, kuris atkuria drobę iš įvykių žurnalo už pasirinktą laikotarpį; tai FR-20 timelapse                       |
| Timelapse                                      | Greitai iš įvykių žurnalo atkuriama drobės raida; VU/place tai režimas „Istorija“ (FR-20)                                          |
| Užrakinta sritis (area lock)                   | Drobės stačiakampis, kuriame pikselius gali dėti tik administratorius                                                              |
| Veiklos juosta (ticker)                        | Eilutė puslapio viršuje, kuri skaičiuoja naujus pikselius pagal spalvą, nieko neįvardydama                                         |

## Kaip tai veikia

| Terminas                                          | Paaiškinimas                                                                                                                           |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Apklausa kaip atsarginis būdas (polling fallback) | Kai WebSocket ryšio atverti nepavyksta, puslapis vietoj jo kas kelias sekundes kreipiasi į `GET /api/events`                           |
| Atstatymo žinutė (reset)                          | Žinutė, pranešanti puslapiui, kad jo paveikslas nebegalioja, pavyzdžiui, atkūrus duomenų bazę; puslapis paveikslą įkelia iš naujo      |
| Drobės momentinė kopija (snapshot)                | Visa drobė viename atsakyme (`GET /api/canvas`), siunčiama atidarius puslapį                                                           |
| Įvykis (event)                                    | Viena įvykių žurnalo eilutė: kas, kokią spalvą, į kurį langelį ir kada padėjo                                                          |
| Įvykių žurnalas (event log)                       | Visi padėti pikseliai iš eilės; drobė atkuriama iš jo, eilutės niekada nekeičiamos                                                     |
| Kontrolinis taškas (checkpoint)                   | Paskutinio puslapio matyto įvykio id ir laikas (`<id>:<ts>`); pagal jį serveris žino, nuo kur tęsti                                    |
| Migracija (migration)                             | Sunumeruotas SQL failas, keičiantis duomenų bazės schemą; serveris naujas migracijas pritaiko paleidžiamas, ir jos vykdomos tik pirmyn |
| Paketas (batch)                                   | Per 100 ms susikaupę nauji pikseliai, siunčiami kiekvienam puslapiui viena WebSocket žinute                                            |
| Praleistų įvykių atsiuntimas (catch-up)           | Atkūrus ryšį, serveris atsiunčia puslapiui visus įvykius, kuriuos šis praleido nuo savo kontrolinio taško                              |
| Sesija (session)                                  | Įrodymas, kad žmogus prisijungė; ją išduoda Clerk, o serveris tikrina kiekvienoje užklausoje                                           |
| Užklausų riba (rate limit)                        | Didžiausias užklausų skaičius, kurį naudotojas (o be sesijos – IP adresas) gali išsiųsti per minutę; viršijus gaunamas `429`           |
| WAL (write-ahead log)                             | SQLite režimas, kuriame skaitytojai nelaukia rašytojo                                                                                  |
| Webhook                                           | Užklausa, kurią Clerk siunčia serveriui, kai kas nors įvyksta; čia – kai žmogus ištrina savo paskyrą (`user.deleted`)                  |
| WebSocket                                         | Nuolat atviras ryšys, kuriuo serveris gali siųsti puslapiui naujus pikselius, vos jiems atsiradus                                      |

## Įrankiai ir paslaugos

| Terminas                  | Paaiškinimas                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Caddy                     | Interneto serveris virtualioje mašinoje: jame laikomas TLS sertifikatas, jis perduoda užklausas programai          |
| Clerk                     | Išorinė paslauga, kuri saugo paskyras, sesijas ir laukiančiųjų sąrašą bei siunčia prisijungimo laiškus             |
| Cloudflare                | Tinklas prieš vu.place: jis pirmas atsako lankytojams, slepia serverio adresą ir filtruoja atakas                  |
| Codecov                   | Paslauga, kuri kiekvienam pull request parodo, kurias eilutes padengia testai                                      |
| CodeQL                    | GitHub skeneris, ieškantis saugumo klaidų kode                                                                     |
| Docker                    | Paleidžia programą konteineryje: kiekvienoje mašinoje tas pats atvaizdas                                           |
| Entra ID                  | Microsoft prisijungimo paslauga, kurią naudoja VU; studentų projektams ji neprieinama                              |
| GHCR                      | GitHub Container Registry – vieta, kur po kiekvieno sujungimo (merge) į `main` paskelbiamas Docker atvaizdas       |
| GitHub Actions (CI)       | Kiekvienam pull request vykdo patikras (tipai, lint, formatavimas, kompiliavimas, testai)                          |
| k6                        | Apkrovos testavimo įrankis, kuriuo atliktas apkrovos testas                                                        |
| MCP serveris (MCP server) | Nedidelė programa, leidžianti DI asistentui skaityti kūrėjo darbo kopijos drobės duomenų bazę, tik skaitymo režimu |
| SQLite                    | Duomenų bazė: vienas failas serveryje, be atskiro duomenų bazių serverio                                           |

## Procesas ir matai

| Terminas                                  | Paaiškinimas                                                                                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| ADR                                       | Architektūrinio sprendimo įrašas (architecture decision record): puslapis, kuriame aprašytas vienas sprendimas, svarstyti variantai ir pasekmės |
| Definition of Done (atlikimo apibrėžimas) | Kada užduotis laikoma atlikta: sujungta į `main`, patikros sėkmingos, priėmimo kriterijai įvykdyti                                              |
| Epikas (epic)                             | Didelė darbo dalis Jira, apimanti kelias užduotis                                                                                               |
| FR, NFR                                   | Funkcinis reikalavimas (ką produktas daro), nefunkcinis reikalavimas (kaip gerai: sparta, saugumas, …)                                          |
| HSTS                                      | Antraštė, nurodanti naršyklėms šią svetainę atverti tik per HTTPS                                                                               |
| Jira raktas (Jira key)                    | Jira užduoties identifikatorius, pavyzdžiui, MP-66                                                                                              |
| MoSCoW                                    | Prioritetai: M – būtina (Must), S – pageidautina (Should), C – galima (Could), W – šiame semestre nebus (Won't have this time)                  |
| NAT                                       | Daug įrenginių už vieno viešo IP adreso, pavyzdžiui, auditorijoje per universiteto Wi-Fi                                                        |
| p95                                       | Reikšmė, kurios neviršija 95 % išmatuotų atvejų                                                                                                 |
| Pull request                              | Siūlomas pakeitimas GitHub; prieš sujungiant į `main` jis peržiūrimas ir patikrinamas                                                           |
| Sprintas (sprint)                         | Vienos savaitės laikotarpis su tikslu, planuojamas Jira                                                                                         |
