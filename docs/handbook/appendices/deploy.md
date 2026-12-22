# Diegimo instrukcija

Programa veikia adresu <https://vu.place> komandos VPS (netcup). Lankytojai pirmiausia mato Clerk
prisijungimą. Užsiregistruoti gali bet kas (registracijos režimas Open nuo 2026-12-18; nuo
paleidimo 2026-12-12 jis buvo Waitlist), tačiau drobę atveria tik patvirtintas VU adresas.

```text
naršyklė
  │ HTTPS
  ▼
Cloudflare                     proxy
  │
  ▼
Caddy serveryje                TLS, glaudinimas
  │ 127.0.0.1:3002
  ▼
konteineris „app“ (Node)       /api, /health ir sukompiliuotas frontend
  │                              └── Clerk (prisijungimas, laukiančiųjų sąrašas, el. laiškai)
  ▼
SQLite tome „data“
```

- **Atvaizdas.** [`Dockerfile`](../../../Dockerfile) saugyklos šakniniame kataloge. Backend pats pateikia
  sukompiliuotą frontend, todėl yra vienas konteineris ir vienas prievadas; Vite kūrimo serveris (5173)
  skirtas tik vietiniam kūrimui.
- **Kompiliavimas.** [`docker.yml`](../../../.github/workflows/docker.yml) po kiekvieno sujungimo į
  `main` publikuoja atvaizdą kaip `ghcr.io/vu-mif-tldr/mifplace:main` ir `:sha-<commit>`. Išleidimas
  ([`release.yml`](../../../.github/workflows/release.yml), rankiniu būdu) vienam iš jų prideda versijos žymas. Pull request atvaizdą tik
  sukompiliuoja, ir tik tada, kai keičia Dockerfile arba priklausomybes. Perkompiliuoti rankiniu būdu: Actions → „Docker
  image“ → Run workflow šakoje `main`. Serveris atvaizdus tik atsisiunčia, niekada jų nekompiliuoja.
- **Duomenų bazė.** SQLite failas yra pavadintame tome (named volume) `data`. Konteineris jį sukuria
  pirmą kartą paleidžiamas ir kiekvieno paleidimo metu pritaiko dar nepritaikytas migracijas.
- **Paskyras ir el. paštą** tvarko Clerk: prisijungimą, laukiančiųjų sąrašą ir visus el. laiškus. Programa laiškų nesiunčia.
  Mūsų lietuviški el. laiškų šablonai yra kataloge [`clerk-emails/`](../../../deploy/clerk-emails/README.md).
- **Caddy** veikia serveryje kaip sisteminė paslauga. Tas pats serveris aptarnauja ir kitas svetaines, todėl
  `/etc/caddy/Caddyfile` galima tik papildyti, bet ne pakeisti.

Šio katalogo failai: [`compose.prod.yaml`](../../../deploy/compose.prod.yaml) (programos konteineris, serveryje
išsaugomas kaip `/srv/mifplace-prod/compose.yaml`) ir [`Caddyfile`](../../../deploy/Caddyfile) (Caddy globalios parinktys,
saugumo antraštės ir svetainių blokai).

## Pirmasis diegimas

Reikia SSH prieigos prie serverio su `sudo`.

1. **DNS.** Domenas užregistruotas Spaceship, jo DNS – Cloudflare (Free planas). Cloudflare →
   `vu.place` → DNS → Records: `A` `vu.place` su serverio adresu ir `CNAME`
   `www` → `vu.place`, abu per proxy (oranžinis debesėlis); zonos nustatymai aprašyti skyriuje
   [Cloudflare proxy](#cloudflare-proxy).

2. **Clerk.** Clerk Dashboard, programos produkciniame egzemplioriuje: pridėkite domeną
   `vu.place` ir jo DNS įrašus Cloudflare, **DNS only** (pilkas debesėlis), kol Clerk parodys juos
   patvirtintus. Configure → Restrictions → Sign-up mode **Open** arba **Waitlist**, jei žmones
   norima įleisti rankiniu būdu: mygtukas po prisijungimu paklūsta režimui, kodas nesikeičia.
   Keliai (Paths), visi
   programos domene: Sign-up `/sign-up`, Sign-in `/`, Waitlist `/`, After sign-out of all
   sessions `/` (egzemplioriaus konfigūracijos `paths`: `sign_up`, `sign_in`, `waitlist`,
   `after_sign_out_all`). Tada Clerk nuorodos (kvietimai, laukiančiųjų sąrašas, atsijungimas) veda į
   lietuvišką puslapį, o ne į Account Portal, kuris lieka angliškas; naudotojo profilis ir
   išjungtos funkcijos savo puslapius vis dar turi ten. Compliance → Legal: įjunkite sutikimo
   reikalavimą, Terms of service `https://vu.place/terms`, Privacy policy `https://vu.place/privacy`
   (`compliance.legal_consent`), kad registracijos forma prašytų sutikti su abiem. Raktus paimkite
   skiltyje API keys.
   Pridėkite webhook galinį tašką, kaip aprašyta skyriuje [Clerk webhook](#clerk-webhook). Įkelkite el. laiškų
   šablonus iš [`clerk-emails/`](../../../deploy/clerk-emails/README.md).

3. **Ugniasienė.** Atviri tik SSH, HTTP ir HTTPS:

   ```sh
   sudo ufw allow OpenSSH
   sudo ufw allow 80,443/tcp
   sudo ufw allow 443/udp   # HTTP/3, browsers fall back to HTTP/2 without it
   sudo ufw enable
   ```

   Docker rašo savo iptables taisykles ir apeina ufw: kaip `3002:3000` publikuotas prievadas būtų
   atviras internetui. Todėl `compose.prod.yaml` jį publikuoja tik adresu `127.0.0.1`.

4. **Docker.** Įdiekite Docker Engine su Compose papildiniu pagal
   <https://docs.docker.com/engine/install/> (serverio distribucijos puslapį).
   Patikra: `docker compose version`.

5. **Programa.**

   ```sh
   sudo mkdir -p /srv/mifplace-prod && cd /srv/mifplace-prod
   sudo curl -fsSLo compose.yaml https://raw.githubusercontent.com/vu-mif-tldr/mifplace/main/deploy/compose.prod.yaml
   sudo nano app.env               # the Clerk keys and the webhook secret, see the comment in compose.yaml
   sudo chmod 600 app.env
   sudo docker compose up -d
   curl -s http://127.0.0.1:3002/health   # {"status":"ok",...}
   ```

   Jei atsisiuntimas nepavyksta su `denied` arba `unauthorized`, paketas yra privatus: padarykite jį viešą
   GitHub → organizacija `vu-mif-tldr` → Packages → `mifplace` → Package settings → Change
   visibility. Saugykla vieša, todėl atvaizde nieko slapto nėra.

6. **Caddy.** Papildykite `/etc/caddy/Caddyfile` pagal [`Caddyfile`](../../../deploy/Caddyfile): pirmiausia globalių
   parinkčių blokas (jo `servers` bloką sujunkite su jau esamu), tada fragmentai `(to_app)` ir
   `(security)` bei blokai `vu.place` ir `www.vu.place`:

   ```sh
   sudo nano /etc/caddy/Caddyfile
   caddy validate --config /etc/caddy/Caddyfile
   sudo systemctl reload caddy
   ```

7. **Patikra.** <https://vu.place> rodo prisijungimo ekraną; **Registruotis** atveria lietuvišką Clerk
   registracijos formą, o VU adresu užsiregistravęs asmuo mato drobę. Waitlist režimu mygtukas
   vadinasi **Užsirašyti į laukimo sąrašą** ir prideda adresą į laukiančiųjų sąrašą Clerk Dashboard
   (Waitlist), kur jį galima patvirtinti: tada Clerk išsiunčia kvietimą, kurio nuoroda atveria
   `https://vu.place/sign-up?__clerk_ticket=…` su lietuviška registracijos forma. Jei puslapis
   neatsidaro, `sudo journalctl -u caddy -n 50` parodo, ar sertifikatas buvo išduotas. Taip pat žr.
   patikras skyriuje [Cloudflare proxy](#cloudflare-proxy).

## Clerk webhook

Kai asmuo ištrina savo paskyrą Clerk (arba administratorius ją ištrina Clerk
Dashboard), Clerk iškviečia `POST https://vu.place/api/webhooks/clerk`, o programa pažymi vietinę paskyrą
ištrinta ir uždaro jos tiesioginius ryšius. Eilutėje lieka adresas, pikseliai ir blokavimas
([docs/api.md](api.md#clerk-webhook-post-apiwebhooksclerk)). Pirmą kartą paleista ši
versija prideda stulpelį (migracija 015), todėl pirmiausia nukopijuokite duomenų bazę (žr. [Atnaujinimas](#atnaujinimas)).
Be webhook programa tokias paskyras randa tik kitą kartą paleidžiama.

1. Clerk Dashboard → produkcinis egzempliorius → Configure → **Webhooks** → Add Endpoint. Endpoint
   URL `https://vu.place/api/webhooks/clerk`, prenumeruokite tik įvykį **`user.deleted`**, Create.
2. Naujo galinio taško puslapyje nukopijuokite **Signing Secret** (`whsec_...`) į `app.env`:

   ```sh
   cd /srv/mifplace-prod
   sudo nano app.env               # CLERK_WEBHOOK_SIGNING_SECRET=whsec_...
   sudo docker compose up -d       # re-creates the container with the new setting
   sudo docker compose logs app | grep 'Clerk webhook'
   ```

   Žurnale turi būti `Clerk webhook: POST /api/webhooks/clerk (user.deleted)`, o ne
   `Clerk webhook: off`.

3. **Patikra.** Galinio taško puslapyje → Testing išsiųskite pavyzdinį `user.deleted`. Jo Message
   Attempts turi rodyti `200`, o programos žurnale turi būti eilutė
   `Clerk webhook: user.deleted for a user without an account here (or marked already), nothing to do`
   (pavyzdinio naudotojo čia nėra). `400` reiškia, kad paslaptis nepriklauso šiam
   galiniam taškui: programa įrašo `Refused 400 POST /api/webhooks/clerk: webhook signature`. Clerk
   nepavykusį įvykį siunčia pakartotinai kelias dienas, todėl pataisius paslaptį jis vis tiek ateis.

**Cloudflare neturi tikrinti (challenge) šio kelio.** Clerk siuntėjas (Svix) yra serveris: jis negali įveikti
patikros, mato tik `403` ir bando iš naujo, kol pasiduoda. Patikrinta 2026-12-13: Bot Fight
Mode išjungtas, zona neturi savų WAF taisyklių, Security Level – Medium, o `POST` šiuo keliu
pasiekia programą (`401` iš programos, be `cf-mitigated` antraštės). Taip ir palikite:

- **Bot Fight Mode** (Security → Settings → Bot traffic) lieka **išjungtas**. Free plane jo negalima
  išjungti vienam keliui: jokia WAF taisyklė jo neapeina.
- **Under Attack mode** arba padidintas Security Level tikrina kiekvieną užklausą, taip pat ir webhook.
  Jei kada nors prireiktų vieno iš jų, pirmiausia pridėkite savą taisyklę (Security → WAF → Custom rules): laukas URI
  Path, equals `/api/webhooks/clerk`, veiksmas **Skip** su „All remaining custom rules“ ir
  „Security Level“ (ir „Browser Integrity Check“, jei Clerk bandymai rodo `403`).
- Ką nors ten pakeitę, vėl išsiųskite bandomąjį įvykį (3 žingsnis); Security → Events rodo visas užklausas,
  kurias Cloudflare tikrino arba blokavo.

Kiekvieno paleidimo metu programa taip pat klausia Clerk, kurie iš susietų naudotojų dar egzistuoja (Backend API, po 100
per užklausą), ir pažymi ištrintųjų paskyras: `sudo docker compose logs app | grep
'Clerk accounts'`. Jei Clerk paklausti nepavyksta, ta eilutė tai nurodo, o programa vis tiek pasileidžia. Jei
nerandamas nė vienas naudotojas (`app.env` įrašyti kito Clerk egzemplioriaus raktai), niekas nekeičiama.

## Administratorių API raktai

Naršyklės sesijos žetonas galioja minutę. `curl` ir Bruno užklausoms administratorius vietoj jo gali turėti Clerk API raktą (`ak_...`), siunčiamą taip pat, kaip `Authorization: Bearer`. Programa raktą priima tik tol, kol jo savininkas yra administratorius (`ADMIN_EMAILS`).

Vieną kartą: Clerk Dashboard → produkcinė aplinka → Configure → **API keys** → **Enable API keys**. **User API keys** ir **Organization API keys** palikite išjungtus: kitaip visi savo profilyje matytų kortelę „API keys“, o joje sukurti raktai būtų atmetami.

1. Clerk Dashboard → **Users** → administratorius: nukopijuokite User ID (`user_...`).
2. Serveryje sukurkite raktą 30 dienų (be `seconds_until_expiration` jis galioja neribotai):

   ```sh
   cd /srv/mifplace-prod
   SK=$(sudo grep '^CLERK_SECRET_KEY=' app.env | cut -d= -f2-)
   curl -s https://api.clerk.com/v1/api_keys \
     -H "Authorization: Bearer $SK" -H 'Content-Type: application/json' \
     -d '{"name":"bruno","subject":"user_...","seconds_until_expiration":2592000}'
   ```

   Atsakymo laukas `secret` yra raktas. Clerk jį parodo tik šį kartą: įrašykite į slaptažodžių tvarkyklę. Pagal `id` raktas atšaukiamas.

3. **Patikra.** `curl -s -H 'Authorization: Bearer ak_...' https://vu.place/api/admin/cooldown` atsako `"success":true`. `401`: raktas neteisingas, nebegalioja ar atšauktas, arba API raktai Clerk išjungti. `403 forbidden`: savininkas nėra administratorius.

Raktas leidžia viską, ką gali jo savininkas, todėl pamestą ar nebereikalingą raktą atšaukite. Jis nustoja veikti iš karto. Savininko sesijų užbaigimas rakto neatšaukia:

```sh
curl -s "https://api.clerk.com/v1/api_keys?subject=user_..." -H "Authorization: Bearer $SK"   # the ids
curl -s -X POST https://api.clerk.com/v1/api_keys/<id>/revoke \
  -H "Authorization: Bearer $SK" -H 'Content-Type: application/json' -d '{}'
```

## Cloudflare proxy

Įjungus proxy (oranžinis debesėlis), naršyklės jungiasi prie Cloudflare, o Cloudflare – prie
Caddy: atakos ir robotai išfiltruojami dar nepasiekę VPS.

```text
browser ── HTTPS ──> Cloudflare ── HTTPS ──> Caddy on the host ──> container
                     CF-Connecting-IP:        {client_ip} from CF-Connecting-IP,
                     the user's address       passed on as X-Forwarded-For
```

- **Naudotojų adresai.** Užklausos dabar ateina iš Cloudflare adresų. [`Caddyfile`](../../../deploy/Caddyfile) globalių
  parinkčių blokas pasitiki Cloudflare adresų intervalais ir naudotojo adresą ima iš
  `CF-Connecting-IP`, o kiekvienas `reverse_proxy` programai siunčia būtent šį adresą antraštėje
  `X-Forwarded-For` (`import to_app`), todėl `TRUST_PROXY=uniquelocal` lieka nepakeistas. Užklausa,
  apeinanti Cloudflare, išlaiko savo adresą; jos antraštėmis nepasitikima. Cloudflare
  adresų intervalai keičiasi retai; kartais palyginkite juos su <https://www.cloudflare.com/ips/>.
- **Sertifikatai.** Caddy ir toliau pats juos gauna iš Let's Encrypt. Už proxy
  TLS-ALPN patikra nepavyksta, todėl Caddy naudoja HTTP patikrą per 80 prievadą, kurį Cloudflare praleidžia.
  Todėl Cloudflare → SSL/TLS → Edge Certificates **Always Use HTTPS lieka išjungtas**: Caddy
  pats nukreipia HTTP į HTTPS, išskyrus patikrą. SSL/TLS → Overview: **Full (strict)**,
  nes Caddy sertifikatai galiojantys.
- **Kiti zonos nustatymai.** SSL/TLS → Edge Certificates → Minimum TLS Version: 1.2. Caching →
  Configuration → Browser Cache TTL: **Respect Existing Headers**, kitaip Cloudflare liepia
  naršyklėms laikyti failus 4 valandas, nepaisant to, ką nurodo programa.
- **Podėlis.** Paketo failus (`/assets/*`, vardai su turinio maišos reikšme) programa pateikia su
  `Cache-Control: public, max-age=31536000, immutable`, todėl Cloudflare ir naršyklės juos laiko
  metus, o programą pasiekia tik pirmoji užklausa kiekvienam Cloudflare serveriui (MP-64).
  Puslapis, piktogramos ir taisyklių puslapiai pateikiami su `max-age=0`, todėl nauja versija
  matoma kito apsilankymo metu; Cloudflare juos kaskart patikrina su programa
  (`cf-cache-status: REVALIDATED`). Cloudflare podėlio taisyklės nereikia, o po atnaujinimo
  podėlio valyti nereikia.
- **WebSocket.** Cloudflare uždaro WebSocket po 100 sekundžių be duomenų srauto; programa neaktyviam
  ryšiui siunčia ping po 15 sekundžių, todėl `/api/ws` tai neliečia.
- **Clerk.** Įrašai `clerk`, `accounts`, `clkmail`, `clkmail2`, `track.clkmail2`, `clk._domainkey`,
  `clk2._domainkey`, `pdk1._domainkey.clkmail2` ir `pdk2._domainkey.clkmail2` lieka
  **DNS only**, kaip reikalauja Clerk.
- **Paštas.** Domeno vardu laiškus siunčia Clerk, iš `clkmail*` subdomenų su savo DKIM
  raktais. Laiškus į `vu.place` priima Cloudflare Email Routing (Email → Email Routing, nuo
  2026-12-15): `privacy@vu.place`, taisyklėse ir privatumo politikoje nurodytas kontaktas,
  persiunčiamas į patvirtintą koordinatoriaus adresą; kiti adresai atmetami (catch-all išjungtas).
  Email Routing pridėjo ir užrakino MX įrašus (`route1..3.mx.cloudflare.net`) ir DKIM raktą
  `cf2024-1._domainkey`, o `vu.place` SPF įrašas yra `v=spf1 include:_spf.mx.cloudflare.net ~all`
  (anksčiau – `v=spf1 -all`); `_dmarc` – `v=DMARC1; p=none;`. Naujam `vu.place` laiškų siuntėjui
  reikia jo SPF include pridėti prie šio įrašo.

**Patikros.** `curl -sI https://vu.place | grep -iE '^(server|cf-ray)'` rodo `server: cloudflare`
ir `cf-ray`. Programa atmestas užklausas (užklausų ribos, per didelis turinys) įrašo į žurnalą su
kliento adresu: `sudo docker compose logs app | grep Refused` turi rodyti naudotojų adresus,
niekada ne Cloudflare (`104.16.`–`104.27.`, `172.64.`–`172.71.`, `162.158.`, `188.114.`, ...).
Cloudflare adresas ten reiškia `reverse_proxy` be `import to_app` arba Caddyfile
be globalių parinkčių bloko.

## Atnaujinimas

Po sujungimo į `main` ir sėkmingo „Docker image“ vykdymo. Jei atnaujinimas atneša migraciją, pirmiausia nukopijuokite
duomenų bazę: migracijos vykdomos tik pirmyn (žr. [Grąžinimas į ankstesnę versiją](#grąžinimas-į-ankstesnę-versiją)).

```sh
cd /srv/mifplace-prod
TS=$(date +%Y%m%d-%H%M%S)
sudo docker compose exec app node -e "
  require('better-sqlite3')('/data/mifplace.db', { readonly: true })
    .backup('/data/pre-update-$TS.db').then(() => console.log('backup ok'))"
sudo mkdir -p backups && sudo docker compose cp app:/data/pre-update-$TS.db backups/

sudo docker compose pull
sudo docker compose up -d

curl -s http://127.0.0.1:3002/health
```

Senas konteineris sustabdomas prieš paleidžiant naują, todėl svetainė kelias sekundes nepasiekiama.
Niekada neleiskite dviejų konteinerių su tuo pačiu duomenų bazės failu.

Kuri versija veikia: `curl -s http://127.0.0.1:3002/health` lauke `commit` rodo jos commit.

## Grąžinimas į ankstesnę versiją

Kiekvienas atvaizdas taip pat pažymėtas savo commit (`sha-` ir pirmieji 7 maišos simboliai), o
išleistas – ir savo versija (`0.4.1`, žr. [Versijos](development.md#versijos)); GitHub →
saugykla → Packages → `mifplace` juos visus išvardija. Įrašykite versiją į `.env` šalia
`compose.yaml`, kad vėlesnis `up -d` ją išlaikytų:

```sh
cd /srv/mifplace-prod
echo MIFPLACE_TAG=0.4.1 | sudo tee .env
sudo docker compose up -d
```

Grįžimas prie naujausio `main`: ištrinkite `.env`, tada `pull` ir `up -d`.

Migracijos vykdomos tik pirmyn. Jei naujesnė versija jau pritaikė migraciją, senesnis atvaizdas
atsisako pasileisti su „Database schema version N is newer than the code supports“: atkurkite
prieš atnaujinimą padarytą kopiją. Sustabdę konteinerį, pakeiskite failą tome ir
ištrinkite jo `-wal` ir `-shm` failus:

```sh
cd /srv/mifplace-prod
sudo docker compose stop app
VOL=$(sudo docker volume inspect mifplace-prod_data --format '{{.Mountpoint}}')
sudo rm -f "$VOL/mifplace.db-wal" "$VOL/mifplace.db-shm"
sudo cp backups/pre-update-<time>.db "$VOL/mifplace.db"   # into the existing file: keeps its owner
sudo docker compose up -d
```

## Priežiūra

```sh
cd /srv/mifplace-prod
sudo docker compose ps          # state and health
sudo docker compose logs -f     # app logs (rotated, at most 30 MB)
```

`sudo docker compose down -v` sustabdo programą ir **ištrina produkcinę duomenų bazę**. Niekada nevykdykite
šios komandos neturėdami kopijos.

Reguliarios atsarginės kopijos dar nesukonfigūruotos (MP-73).
