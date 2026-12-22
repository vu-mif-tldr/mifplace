# Administratoriaus vadovas

Šis skyrius skirtas tiems, kurie prižiūri drobę: įsileidžia naujus žmones, stabdo vandalus, taiso piešinį ir nustato žaidimo tempą. VU/place neturi administravimo ekranų. Administratoriai dirba dviejose vietose:

- **Clerk Dashboard** – paskyroms: čia tvirtinami žmonės iš laukiančiųjų sąrašo ir trinamos paskyros.
- **VU/place administravimo API** `https://vu.place/api/admin/…` – visam kitam: naudotojų blokavimui, sričių užrakinimui ir atkūrimui, pauzei. Jis kviečiamas su `curl` arba iš naršyklės konsolės.

Kiekviena užklausa ir atsakymas aprašyti [API apraše](../appendices/api.md#administratoriai-apiadmin). Šiame skyriuje pateikiami receptai.

## Kas yra administratorius

Administratorius – tai VU/place paskyra, kurios patvirtintas el. pašto adresas yra nustatyme `ADMIN_EMAILS`, kableliais atskirtame sąraše. Svetainės https://vu.place sąrašas yra serverio faile `app.env`.

- Serveris sąrašą pritaiko kiekvieno paleidimo metu ir tada, kai sąraše esantis adresas prisijungia pirmą kartą. Iš sąrašo išbrauktas adresas vaidmenį praranda kito paleidimo metu.
- Serveris vaidmenį skaito iš savo duomenų bazės kiekvienos užklausos metu, todėl atimtas vaidmuo nustoja veikti iš karto.
- Administratoriui pauzė netaikoma, ir jis gali dėti pikselius užrakintose srityse.
- Administratoriaus užblokuoti negalima. Pirmiausia išbraukite adresą iš `ADMIN_EMAILS`.

Sąrašo adresai atskiriami kableliais, pavyzdžiui, `ADMIN_EMAILS=vardas.pavarde@mif.vu.lt,kitas.vardas@vu.lt`. Norėdamas jį pakeisti produkciniame serveryje, serverio savininkas vykdo:

```sh
cd /srv/mifplace-prod
sudo nano app.env                            # the line ADMIN_EMAILS=…
sudo docker compose up -d --force-recreate   # starts the app with the new list
sudo docker compose logs app | grep Administrators
```

Paskutinė komanda parodo eilutę, pavyzdžiui, `Administrators: 2 in ADMIN_EMAILS, 1 given the role, 0 lost it`. Kol programa paleidžiama iš naujo, svetainė kelias sekundes neveikia; atviri puslapiai prisijungia iš naujo patys.

Clerk Dashboard paskyra su šiuo vaidmeniu nesusijusi. Kad galėtų tvirtinti registracijas, žmogui reikia prieigos prie programos „VU/place“ Clerk Dashboard; ją suteikia programos savininkas.

## Laukiančiųjų patvirtinimas

Produkcinė aplinka veikia Clerk laukiančiųjų sąrašo režimu: be kvietimo niekas negali užsiregistruoti. Svetainėje paspaudęs **Užsirašyti į laukimo sąrašą**, žmogus patenka į laukiančiųjų sąrašą (žr. [Naudotojo vadovas](user-guide.md#įsirašymas-į-laukiančiųjų-sąrašą)).

1. Atidarykite [Clerk Dashboard](https://dashboard.clerk.com), programą **VU/place**, aplinką **Production**.
2. Atidarykite puslapį **Waitlist**. Jame išvardyti laukiantys adresai.
3. Patikrinkite adresą. Drobe gali naudotis tik VU adresas (`vu.lt` arba jo subdomenas, be `+`).
4. Eilutės dešinėje atidarykite meniu (**…**) ir pasirinkite **Invite**. Norėdami atmesti, pasirinkite **Revoke**.

Clerk išsiunčia kvietimą **Tavo vieta VU/place drobėje jau laukia**. Jo nuoroda atidaro `https://vu.place/sign-up`, kur žmogus susikuria slaptažodį ir patenka į drobę. Atmestą įrašą vėliau galima pakviesti mygtuku **Re-invite**.

Pakviestas žmogus su ne VU adresu gauna paskyrą, tačiau drobė pirmiausia paprašo pridėti ir patvirtinti VU adresą. Adresą su `+` atmeta pats Clerk.

## API kvietimas

Kiekvienam kvietimui reikia administratoriaus Clerk sesijos žetono, galiojančio vieną minutę, arba [API rakto](#api-raktas), kuris galioja ilgai.

1. Atidarykite https://vu.place ir prisijunkite savo administratoriaus paskyra.
2. Atidarykite naršyklės kūrėjo įrankius (F12 arba Cmd+Option+I „Mac“ kompiuteryje), kortelę **Console**.
3. Įvykdykite šią eilutę. Ji nukopijuoja naują žetoną į iškarpinę:

   ```js
   copy(await Clerk.session.getToken());
   ```

4. Terminale įrašykite žetoną į kintamąjį ir per minutę iškvieskite API:

   ```sh
   TOKEN='eyJhbGciOi…'     # the token you copied
   curl -s -H "Authorization: Bearer $TOKEN" https://vu.place/api/admin/cooldown
   ```

Jei kvietimas atsako `401` su `"code":"unauthenticated"`, žetonas nebegalioja: pakartokite 3 žingsnį.

Užklausoms su turiniu dar reikia `-H 'Content-Type: application/json'`. Užklausa su kitos svetainės `Origin` antrašte atmetama (`403 forbidden_origin`); `curl` šios antraštės nesiunčia.

Kai reikia kelių žingsnių iš eilės, patogiau API kviesti iš to paties puslapio konsolės: naršyklė sesiją siunčia pati, ir joks žetonas pakeliui nepasibaigia. [API apraše](../appendices/api.md#administratoriaus-sesija-žingsnis-po-žingsnio) yra paruošta pagalbinė funkcija ir visa taisymo sesija.

### API raktas

Kas API kviečia dažnai (su `curl` ar Bruno), vietoj žetono gali naudoti Clerk API raktą `ak_…`. Jis siunčiamas taip pat: `TOKEN='ak_…'`. Raktą sukuria ir atšaukia Clerk programos savininkas ([diegimo aprašas](../appendices/deploy.md#administratorių-api-raktai)).

- Raktas veikia tik tol, kol jo savininkas yra administratorius; kitų žmonių raktai atmetami (`403 forbidden`).
- Raktas leidžia viską, ką gali jo savininkas. Laikykite jį slaptažodžių tvarkyklėje, o pametę iš karto paprašykite atšaukti.
- Sesijų užbaigimas (`sessions/end`) rakto neatšaukia.

### Atsakymai

Sėkmingas kvietimas atsako `"success": true`. Atmestas kvietimas atsako `"success": false` su `code` ir sakiniu lauke `error`:

| Atsakymas               | Reikšmė                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `400 invalid_request`   | Užklausoje kažkas negerai; `error` nurodo, kas, pvz., `reason: Invalid input: expected string, received undefined` |
| `401 unauthenticated`   | Žetono nėra arba jis nebegalioja: gaukite naują                                                                    |
| `403 forbidden`         | Paskyra nėra administratoriaus: `This is for administrators.`                                                      |
| `404 not_found`         | Paskyros ar užrakto su tokiu id nėra: `There is no such account.`                                                  |
| `502 clerk_unavailable` | Atšaukiant sesijas, Clerk neatsakė per 5 s; žr. [Naudotojo blokavimas](#naudotojo-blokavimas)                      |

Pagal numatytuosius nustatymus visoms vieno administratoriaus administravimo užklausoms kartu taikoma 120 užklausų per minutę riba.

Toliau pateikti atsakymai paimti iš bandomojo paleidimo kuriamoje kopijoje; id ir laikai bus kitokie.

## Naudotojo paieška

Kitiems paskyrų receptams reikia paskyros `id`. Ieškokite pagal adreso dalį:

```sh
curl -s -H "Authorization: Bearer $TOKEN" 'https://vu.place/api/admin/users?query=vardas'
```

<!-- prettier-ignore -->
```json
{
  "success": true,
  "users": [
    {
      "id": 1, "email": "vardas.pavarde@mif.stud.vu.lt", "role": "user",
      "createdAt": 1797257040492, "verifiedAt": 1797257040492, "bannedAt": null,
      "banReason": null, "deletedAt": null, "sessions": 1
    }
  ]
}
```

- Grąžinama iki 20 paskyrų. Jei `query` yra skaičius, randama ir paskyra su tokiu id, ir ji pateikiama pirma.
- `sessions` – šiuo metu prisijungusių naršyklių skaičius pagal Clerk; `null` reiškia, kad skaičius nežinomas (Clerk neatsakė).
- `bannedAt` ir `deletedAt` nustatomi užblokuotai paskyrai ir paskyrai, kurią savininkas ištrynė Clerk. Laikai pateikiami Unix milisekundėmis.

## Naudotojo blokavimas

Paskirtis: neleisti žmogui naudotis drobe, pavyzdžiui, po vandalizmo arba kai scenarijus užtvindo drobę pikseliais.

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
  -d '{"reason":"Piešė ant kitų darbų"}' https://vu.place/api/admin/users/1/block
```

<!-- prettier-ignore -->
```json
{
  "success": true,
  "user": {
    "id": 1, "email": "vardas.pavarde@mif.stud.vu.lt", "role": "user",
    "createdAt": 1797257040492, "verifiedAt": 1797257040492, "bannedAt": 1797257696549,
    "banReason": "Piešė ant kitų darbų", "deletedAt": null, "sessions": 0
  }
}
```

Kas nutinka:

- Nuo šiol kiekviena paskyros užklausa atmetama su `403 banned`, kad ir kokia būtų sesija.
- Clerk užbaigia visas paskyros sesijas, o jos gyvi ryšiai uždaromi. Per kelias sekundes jos atviruose puslapiuose pasirodo **Ši paskyra užblokuota.**
- Paskyros pikseliai lieka drobėje. Norėdami juos pašalinti, [atkurkite sritį](#srities-atkūrimas).

Atkreipkite dėmesį:

- `reason` privalomas. Priežastis saugoma kartu su blokavimu ir administratoriaus veiksmų žurnale; naudotojas jos nemato.
- Administratoriaus užblokuoti negalima (`400`).
- Jei Clerk neatsako, kvietimas baigiasi `502 clerk_unavailable`. Blokavimas vis tiek įsigalioja ir puslapiai atjungiami; gali likti tik Clerk sesijos. [Užbaikite sesijas](#naudotojo-sesijų-užbaigimas) dar kartą.
- Blokavimas išlieka ir ištrynus paskyrą: jei žmogus vėl užsiregistruoja tuo pačiu adresu, blokavimas tebegalioja.

**Atblokavimas** panaikina blokavimą. Atsakyme grąžinama paskyra, kurios `bannedAt` ir `banReason` vėl lygūs `null`. Kad galėtų naudotis drobe, žmogus turi prisijungti iš naujo.

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST https://vu.place/api/admin/users/1/unblock
```

## Naudotojo sesijų užbaigimas

Paskirtis: atjungti žmogų visose naršyklėse jo neblokuojant, pavyzdžiui, kai pavogtas nešiojamasis kompiuteris. Prisijungti iš naujo jis gali iš karto.

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST https://vu.place/api/admin/users/1/sessions/end
```

<!-- prettier-ignore -->
```json
{
  "success": true,
  "user": {
    "id": 1, "email": "vardas.pavarde@mif.stud.vu.lt", "role": "user",
    "createdAt": 1797257040492, "verifiedAt": 1797257040492, "bannedAt": null,
    "banReason": null, "deletedAt": null, "sessions": 0
  },
  "ended": 2
}
```

`ended` – Clerk atšauktų sesijų skaičius. Paskyros gyvi ryšiai uždaromi iš karto; jos atviri puslapiai grįžta į prisijungimo ekraną maždaug per minutę, kai baigia galioti paskutinis jų turimas sesijos žetonas. Gavę `502 clerk_unavailable`, pakartokite kvietimą: jis atšauks visas dar aktyvias sesijas.

## Pikselių dėjimas be pauzės

Paskirtis: piešti ar taisyti rankomis. Administratorius drobės puslapyje deda pikselius kaip ir visi kiti, tačiau pikselio dėjimo mygtukas niekada neskaičiuoja laiko atgal, o užrakintos sritys pikselius priima.

Per API pikselis – tai pozicija ir paletės id. Pozicija lygi `y × width + x`; drobės plotis gaunamas iš `GET /api/canvas/size`, paletės id – iš `GET /api/palette` (juoda yra `0`, balta – `1`). Baltas pikselis 128 × 128 drobės langelyje (1, 1):

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
  -d '{"pos":129,"colorIndex":1}' https://vu.place/api/pixels
```

<!-- prettier-ignore -->
```json
{
  "success": true, "eventId": 16479, "cooldownMs": 0, "nextPlacementAt": null,
  "retryAfterMs": 0
}
```

Atkreipkite dėmesį:

- Pikseliai išsaugomi Jūsų paskyros vardu, kaip ir bet kurio kito naudotojo.
- Norint atstatyti daug langelių, [srities atkūrimas](#srities-atkūrimas) greitesnis ir tikslus.

## Srities užrakinimas

Paskirtis: neleisti niekam, išskyrus administratorius, piešti stačiakampyje, pavyzdžiui, kol jį taisote.

Sritis – tai langelių stačiakampis `x0..x1` ir `y0..y1`, abu galai įskaičiuoti; kampai – tai puslapyje rodomos koordinatės. Vienas langelis yra `{"x0":5,"y0":7,"x1":5,"y1":7}`.

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
  -d '{"area":{"x0":59,"y0":29,"x1":104,"y1":51}}' https://vu.place/api/admin/locks
```

<!-- prettier-ignore -->
```json
{
  "success": true,
  "lock": {
    "id": 2, "area": { "x0": 59, "y0": 29, "x1": 104, "y1": 51 }, "createdBy": 2,
    "createdAt": 1797257695204
  }
}
```

Išsisaugokite `id`: jo prireiks atrakinant. Galiojantys užraktai:

```sh
curl -s -H "Authorization: Bearer $TOKEN" https://vu.place/api/admin/locks
```

<!-- prettier-ignore -->
```json
{
  "success": true,
  "locks": [
    {
      "id": 2, "area": { "x0": 59, "y0": 29, "x1": 104, "y1": 51 }, "createdBy": 2,
      "createdAt": 1797257695204
    }
  ]
}
```

**Atrakinimas:**

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X DELETE https://vu.place/api/admin/locks/2
```

Atsakyme grąžinamas nuimtas užraktas.

Atkreipkite dėmesį:

- Užraktas galioja nuo kito pikselio. Naudotojo pikselis srities viduje atmetamas su `423 locked`; puslapis jam nurodo srities kampus. Pauzė neprasideda, todėl kitur jis gali piešti iš karto.
- Drobėje užrakintos sritys nerodomos. Naudotojai jas aptinka tik bandydami.
- Užraktai išlieka ir po paleidimo iš naujo, kol juos nuimate.
- Pakartotinai užrakinus lygiai tuos pačius langelius, atsakoma `200` su esamu užraktu. Persidengiančios sritys yra atskiri užraktai: nuimkite kiekvieną.
- Užraktas nesustabdo atkūrimo.

## Srities atkūrimas

Paskirtis: grąžinti sritį į tokią būseną, kokia ji buvo ankstesnę akimirką, pavyzdžiui, po vandalizmo. Atkūrimas nieko netrina: ant pasikeitusių langelių jis padeda naujus Jūsų pikselius, o istorijoje lieka ir vieni, ir kiti.

![Prieš ir po: juodos keverzonės ir mėlyni pikseliai ant VU ženklo, tada atkurta sritis](../assets/guides/restore.png)

[API apraše](../appendices/api.md#srities-atkūrimas) aprašytas kiekvienas laukas. Saugi tvarka:

1. **Užrakinkite sritį**, kad vandalas jos neuždažytų vėl, kol dirbate ([Srities užrakinimas](#srities-užrakinimas)).
2. **Pažiūrėkite, kas joje piešė**, nuo tuščios drobės (`eventId` `0`), nieko neįrašydami (`dryRun`):

   ```sh
   curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
     -d '{"area":{"x0":59,"y0":29,"x1":104,"y1":51},"eventId":0,"blankColorId":1,"dryRun":true}' \
     https://vu.place/api/admin/restore
   ```

   <!-- prettier-ignore -->
   ```json
   {
     "success": true, "dryRun": true, "toEventId": 0, "toEventAt": null,
     "changedBy": [
       {
         "userId": 0, "pixels": 1058, "firstEventId": 3772, "firstAt": 1797257000263,
         "lastAt": 1797257000263
       },
       {
         "userId": 1, "pixels": 62, "firstEventId": 16348, "firstAt": 1797257161946,
         "lastAt": 1797257694124
       },
       {
         "userId": 2, "pixels": 2, "firstEventId": 16352, "firstAt": 1797257222159,
         "lastAt": 1797257222226
       }
     ],
     "changes": 954, "written": 0, "firstEventId": null, "lastEventId": null,
     "blankCells": 1058
   }
   ```

   `changedBy` išvardija visus, kurie dėjo pikselius srityje, pradedant tais, kurie padėjo daugiausia. Čia vandalas yra naudotojas `1`: 62 pikseliai, pirmasis – įvykis `16348`. Norėdami pamatyti paskyrą, [raskite naudotoją](#naudotojo-paieška) su `query=1`.

3. **Išbandykite akimirką prieš pat pirmąjį vandalo pikselį**, `firstEventId - 1`:

   ```sh
   curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
     -d '{"area":{"x0":59,"y0":29,"x1":104,"y1":51},"eventId":16347,"dryRun":true}' \
     https://vu.place/api/admin/restore
   ```

   <!-- prettier-ignore -->
   ```json
   {
     "success": true, "dryRun": true, "toEventId": 16347, "toEventAt": 1797257126318,
     "changedBy": [
       {
         "userId": 1, "pixels": 62, "firstEventId": 16348, "firstAt": 1797257161946,
         "lastAt": 1797257694124
       },
       {
         "userId": 2, "pixels": 2, "firstEventId": 16352, "firstAt": 1797257222159,
         "lastAt": 1797257222226
       }
     ],
     "changes": 63, "written": 0, "firstEventId": null, "lastEventId": null,
     "blankCells": 0
   }
   ```

   Dar kartą perskaitykite `changedBy`: kiekvienas išvardytas naudotojas netenka savo po tos akimirkos srityje padėtų pikselių. Čia naudotojas `2`, vandalui jau pradėjus, padėjo 2 sąžiningus pikselius; jie taip pat dings.

4. **Atkurkite**: ta pati užklausa be `dryRun`.

   ```sh
   curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
     -d '{"area":{"x0":59,"y0":29,"x1":104,"y1":51},"eventId":16347}' \
     https://vu.place/api/admin/restore
   ```

   <!-- prettier-ignore -->
   ```json
   {
     "success": true, "dryRun": false, "toEventId": 16347, "toEventAt": 1797257126318,
     "changedBy": null, "changes": 63, "written": 63, "firstEventId": 16416,
     "lastEventId": 16478, "blankCells": 0
   }
   ```

   Visi atviri puslapiai 63 naujus pikselius gauna iš karto. Išsisaugokite `firstEventId`, jei reikėtų atšaukti.

5. **Nuimkite užraktą**, kai sritis saugi.

Atkreipkite dėmesį:

- **Akimirka** nurodoma arba `eventId` (žurnalo įvykis; `0` – tuščia drobė), arba `at` – laiku Unix **milisekundėmis**; tada imamas naujausias pikselis tuo metu ar anksčiau. Laikas sekundėmis atmetamas: `at: 1760000000 is before the first pixel (…); times are Unix milliseconds, and eventId 0 is the empty canvas.`
- **Langeliai, kurių tuo metu niekas nebuvo nudažęs**, vėl tušti tapti negali. Be `blankColorId` jie išlaiko dabartinę spalvą ir skaičiuojami lauke `blankCells`; su `"blankColorId":1` jie tampa balti – taip puslapis piešia tuščią langelį.
- **Ne daugiau kaip 4096 langeliai** (64 × 64) vienoje užklausoje. Didesnę sritį atkurkite dalimis.
- **Klaidingai parašytas laukas** (pavyzdžiui, `dry_run`) atmetamas su `400`, todėl per klaidą tikras atkūrimas niekada neįvykdomas.
- **Atkūrimą atšaukite**, tą pačią sritį atkurdami į jo atsakymo `firstEventId - 1` (čia `16415`).

## Pauzės keitimas

Paskirtis: pakeisti laukimo laiką tarp dviejų pikselių svetainei veikiant, pavyzdžiui, sutrumpinti jį renginio metu. Pauzė nurodoma milisekundėmis.

Dabartinė pauzė:

```sh
curl -s -H "Authorization: Bearer $TOKEN" https://vu.place/api/admin/cooldown
```

<!-- prettier-ignore -->
```json
{ "success": true, "cooldownMs": 60000, "defaultCooldownMs": 60000, "setByAdmin": false }
```

Nustatyti 30 sekundžių:

```sh
curl -s -H "Authorization: Bearer $TOKEN" -X POST -H 'Content-Type: application/json' \
  -d '{"cooldownMs":30000}' https://vu.place/api/admin/cooldown
```

<!-- prettier-ignore -->
```json
{ "success": true, "cooldownMs": 30000, "defaultCooldownMs": 60000, "setByAdmin": true }
```

Norėdami grąžinti numatytąją serverio reikšmę (`PIXEL_COOLDOWN_SECONDS`), siųskite `{"cooldownMs":null}`. Atsakyme bus `"setByAdmin":false`.

Atkreipkite dėmesį:

- `0` išjungia pauzę; didžiausia reikšmė – `86400000` (viena para). Didesnė reikšmė atmetama: `cooldownMs: Too big: expected number to be <=86400000`.
- Reikšmė išsaugoma ir išlieka po paleidimo iš naujo, kol administratorius jos vėl nepakeičia.
- Ji galioja nuo kito pikselio. Kiekvienas pikselis tikrinamas pagal jo padėjimo metu galiojančią trukmę, todėl sutrumpinta pauzė laukiančius naudotojus išlaisvina iš karto.
- Atviras puslapis naują trukmę parodo po kito pikselio, perkrovus puslapį arba kai jo kortelė vėl tampa aktyvi. Iki tol jo mygtukas gali skaičiuoti seną laukimo laiką, nors serveris pikselį jau priima.

## Administratoriaus veiksmų žurnalas

Kiekvienas administravimo veiksmas įrašomas į duomenų bazės lentelę `admin_log`: kas, ką, kam ir kada padarė. Blokavimai saugo priežastį, pauzės pakeitimas – naują reikšmę (grąžinant numatytąją – jokios), užraktai ir atkūrimai – savo duomenis JSON formatu. API maršruto jam skaityti nėra. Produkciniame serveryje serverio savininkas vykdo:

```sh
cd /srv/mifplace-prod
sudo docker compose exec app node -e "
  const db = require('better-sqlite3')('/data/mifplace.db', { readonly: true });
  console.table(db.prepare(\"SELECT id, admin_id, action, target_user_id, details, datetime(timestamp / 1000, 'unixepoch') AS at FROM admin_log ORDER BY id DESC LIMIT 20\").all());"
```

Komanda išspausdina 20 naujausių veiksmų. Laikai pateikiami UTC. `admin_id` ir `target_user_id` yra paskyrų id, kaip skyriuje [Naudotojo paieška](#naudotojo-paieška). Skaityti saugu ir svetainei veikiant.

| `action`       | `target_user_id` | `details`                                                                                   |
| -------------- | ---------------- | ------------------------------------------------------------------------------------------- |
| `block`        | paskyra          | priežastis                                                                                  |
| `unblock`      | paskyra          | nėra                                                                                        |
| `end_sessions` | paskyra          | nėra                                                                                        |
| `set_cooldown` | nėra             | nauja trukmė ms; grąžinant numatytąją – nėra                                                |
| `lock`         | nėra             | `{"lockId":2,"area":{…}}`                                                                   |
| `unlock`       | nėra             | `{"lockId":2,"area":{…}}`                                                                   |
| `restore`      | nėra             | sritis, `toEventId`, `blankColorId`, `blankCells`, `written`, `firstEventId`, `lastEventId` |

Programos žurnale kiekvienam veiksmui taip pat yra eilutė, pavyzdžiui, `Admin 2 blocked user 1` arba `Admin 2 restored area {"x0":59,"y0":29,"x1":104,"y1":51} to event 16347: 63 cells changed`:

```sh
cd /srv/mifplace-prod
sudo docker compose logs app | grep 'Admin '
```

Konteineris saugo ne daugiau kaip 30 MB žurnalų; lentelė saugo viską.

## Paskyros ištrynimas

Naudotojas savo paskyrą ištrina pats paskyros lange (žr. [Naudotojo vadovas](user-guide.md#paskyros-ištrynimas)). Administratorius paskyrą ištrina Clerk Dashboard: **Users** → naudotojas → **Delete user**. Abiem atvejais VU/place savo paskyros įrašą pažymi kaip ištrintą, pikselius palieka, o atvirus paskyros puslapius uždaro. Vėl užsiregistravus tuo pačiu adresu, grąžinamas senas įrašas, kartu su blokavimu, jei jis buvo. Norėdami žmogaus neįsileisti, jį užblokuokite: vien ištrynimo neužtenka.
