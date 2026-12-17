// Builds the 10-minute VU/place presentation (Lithuanian) as a .pptx.
// Run: NODE_PATH=<dir with pptxgenjs> node docs/slides/build.cjs [<apply_theme.js>]
const path = require('path');
const pptxgen = require('pptxgenjs');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(__dirname, 'VU-place-pristatymas.pptx');
const img = (p) => path.join(ROOT, p);

const THEME = {
  name: 'VU/place',
  headFontFace: 'Arial',
  bodyFontFace: 'Arial',
  colors: {
    dk1: '2B0016', // ink
    lt1: 'FFFFFF',
    dk2: '7A003F', // VU bordo
    lt2: 'F7EEF2', // faint bordo tint for cards
    accent1: '7A003F',
    accent2: 'FFAEC9', // the pink of the slash
    accent3: '22B14C',
    accent4: '00A2E8',
    accent5: 'FF7F27',
    accent6: 'FFC90E',
    hlink: '3F48CC',
    folHlink: 'A349A4',
  },
};

// The canvas palette: product data, fixed, so written as hex on purpose.
const PAL = {
  black: '000000',
  white: 'FFFFFF',
  gray: '7F7F7F',
  silver: 'C3C3C3',
  maroon: '880015',
  red: 'ED1C24',
  orange: 'FF7F27',
  yellow: 'FFF200',
  green: '22B14C',
  blue: '00A2E8',
  indigo: '3F48CC',
  purple: 'A349A4',
  brown: 'B97A57',
  pink: 'FFAEC9',
  gold: 'FFC90E',
  sky: '99D9EA',
};
const LOGO = [
  PAL.red,
  PAL.orange,
  PAL.blue,
  PAL.purple,
  PAL.white,
  PAL.green,
  PAL.indigo,
  PAL.pink,
  PAL.gold,
];

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = 'VU/place';
pres.subject = 'Projekto pristatymas';
pres.author = 'VU/place komanda';
const C = pres.SchemeColor;

const W = 13.333;
const M = 0.6;

// ---------- layouts ----------

function logoObjects(x, y, cell, gap) {
  const objs = [];
  LOGO.forEach((color, i) => {
    const cx = x + (i % 3) * (cell + gap);
    const cy = y + Math.floor(i / 3) * (cell + gap);
    objs.push({
      rect: { x: cx, y: cy, w: cell, h: cell, fill: { color }, line: { type: 'none' } },
    });
  });
  return objs;
}

pres.defineSlideMaster({
  title: 'Turinys',
  background: { color: C.background1 },
  margin: [0.4, 0.6, 0.6, 0.6],
  objects: [
    {
      image: {
        x: 11.83,
        y: 0.28,
        w: 1.0,
        h: 1.0,
        path: img('docs/assets/qr-vu-place.png'),
        altText: 'QR kodas: https://vu.place',
      },
    },
    {
      placeholder: {
        options: {
          name: 'title',
          type: 'title',
          x: M,
          y: 0.4,
          w: 11.0,
          h: 0.85,
          fontSize: 32,
          bold: true,
          color: C.text2,
          align: 'left',
          valign: 'middle',
          margin: 0,
        },
        text: '',
      },
    },
  ],
  slideNumber: { x: 12.23, y: 6.95, w: 0.5, h: 0.3, fontSize: 11, color: '7A003F', align: 'right' },
});

pres.defineSlideMaster({
  title: 'Tamsi',
  background: { color: C.accent1 },
  objects: [
    {
      placeholder: {
        options: {
          name: 'title',
          type: 'title',
          x: M,
          y: 0.55,
          w: 12.1,
          h: 1.1,
          fontSize: 44,
          bold: true,
          color: C.background1,
          align: 'left',
          valign: 'middle',
          margin: 0,
        },
        text: '',
      },
    },
  ],
});

pres.defineSlideMaster({
  title: 'Titulinis',
  background: { color: C.accent1 },
  objects: [
    {
      placeholder: {
        options: {
          name: 'title',
          type: 'title',
          x: 2.05,
          y: 1.5,
          w: 6.0,
          h: 1.5,
          fontSize: 88,
          bold: true,
          color: C.background1,
          align: 'left',
          valign: 'middle',
          margin: 0,
        },
        text: '',
      },
    },
  ],
});

// ---------- helpers ----------

let n = 0;
const id = (s) => `${s}-${++n}`;

function text(slide, t, o) {
  slide.addText(t, {
    isTextBox: true,
    margin: 0,
    color: C.text1,
    fontSize: 14,
    valign: 'top',
    objectName: id('text'),
    ...o,
  });
}
function box(slide, o) {
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    rectRadius: 0.08,
    line: { type: 'none' },
    objectName: id('box'),
    ...o,
  });
}
function pixel(slide, x, y, s, color, extra = {}) {
  const line = color === PAL.white ? { color: '2B0016', width: 0.75 } : { type: 'none' };
  slide.addShape(pres.shapes.RECTANGLE, {
    x,
    y,
    w: s,
    h: s,
    fill: { color },
    line,
    objectName: id('pixel'),
    ...extra,
  });
}
function arrow(slide, x1, y1, x2, y2, o = {}) {
  slide.addShape(pres.shapes.LINE, {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
    flipH: x2 < x1,
    flipV: y2 < y1,
    line: {
      color: o.color || '7A003F',
      width: o.width || 2,
      endArrowType: o.noHead ? undefined : 'triangle',
      dashType: o.dash || 'solid',
    },
    objectName: id('arrow'),
  });
}
// Pixels scattered on dark slides, like the site's banner.
function scatter(slide, cells) {
  cells.forEach(([x, y, color, t]) =>
    pixel(slide, x, y, 0.3, color, { fill: { color, transparency: t ?? 15 } })
  );
}
// Speaker notes: who speaks, for how long, and the running clock, then the talk itself.
let clock = 0;
const fmt = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
function talk(slide, who, sec, paragraphs, next) {
  const start = clock;
  clock += sec;
  const head = `KALBA: ${who} · ${fmt(sec)} (${fmt(start)}–${fmt(clock)})`;
  const tail = next ? `→ Toliau: ${next}` : '→ Klausimai';
  slide.addNotes([head, ...paragraphs, tail].join('\n\n'));
}
function qrCard(slide, x, y, s, caption) {
  box(slide, {
    x,
    y,
    w: s,
    h: s + 0.65,
    fill: { color: C.background1 },
    shadow: { type: 'outer', blur: 8, offset: 2, angle: 90, color: '000000', opacity: 0.25 },
  });
  slide.addImage({
    path: img('docs/assets/qr-vu-place.png'),
    x: x + 0.15,
    y: y + 0.15,
    w: s - 0.3,
    h: s - 0.3,
    altText: 'QR kodas, vedantis į vu.place',
    objectName: id('qr'),
  });
  text(slide, caption, {
    x,
    y: y + s - 0.1,
    w: s,
    h: 0.6,
    fontSize: s > 4 ? 28 : 22,
    bold: true,
    color: C.accent1,
    align: 'center',
    valign: 'middle',
  });
}

// =====================================================================
// 1. Title — Titas
// =====================================================================
pres.addSection({ title: 'Įžanga' });
{
  const s = pres.addSlide({ masterName: 'Titulinis', sectionTitle: 'Įžanga' });
  scatter(s, [
    [0.6, 0, PAL.indigo],
    [0.9, 0, PAL.indigo, 40],
    [5.1, 0.6, PAL.gold],
    [7.9, 0, PAL.blue, 30],
    [0, 6.3, PAL.red],
    [0.3, 6.6, PAL.pink, 30],
    [4.2, 7.2, PAL.purple],
    [4.5, 6.9, PAL.indigo],
    [8.8, 7.2, PAL.orange],
    [9.1, 7.2, PAL.orange, 40],
    [12.43, 7.2, PAL.blue],
    [12.73, 7.2, PAL.sky, 30],
  ]);
  logoObjects(M, 1.7, 0.36, 0.08).forEach((o) => {
    const r = o.rect;
    pixel(s, r.x, r.y, r.w, r.fill.color);
  });
  s.addText(
    [
      { text: 'VU', options: { color: C.background1 } },
      { text: '/', options: { color: C.accent2 } },
      { text: 'place', options: { color: C.background1 } },
    ],
    { placeholder: 'title' }
  );
  text(s, 'Bendra VU bendruomenės drobė, piešiama po vieną pikselį', {
    x: M,
    y: 3.4,
    w: 7.5,
    h: 0.5,
    fontSize: 20,
    color: C.background1,
  });
  text(
    s,
    [
      {
        text: 'Titas Mockevičius · Renatas Podberiozko · Lukas Vielius',
        options: { breakLine: true },
      },
      { text: 'Rokas Petronis · Lukas Petkevičius · Dmitrij Kosmakov' },
    ],
    {
      x: M,
      y: 4.45,
      w: 7.3,
      h: 0.7,
      fontSize: 15,
      color: C.background1,
    }
  );
  text(s, 'Vilniaus universitetas, Matematikos ir informatikos fakultetas · 2026 m. gruodis', {
    x: M,
    y: 5.35,
    w: 7.3,
    h: 0.35,
    fontSize: 13,
    color: C.accent2,
  });
  qrCard(s, 8.35, 0.7, 4.45, 'vu.place');
  text(s, 'Prisijunkite dabar – piešime kartu visą pristatymą', {
    x: 8.35,
    y: 5.95,
    w: 4.45,
    h: 0.75,
    fontSize: 15,
    color: C.background1,
    align: 'center',
  });
  talk(
    s,
    'Titas Mockevičius',
    20,
    [
      'Laba diena! Mes – VU/place komanda. VU/place – tai bendra Vilniaus universiteto drobė, kurią visi piešia po vieną pikselį.',
      'Nuskenuokite QR kodą ir prisiregistruokite VU el. paštu: visą pristatymą piešime kartu, o pabaigoje parodysime, ką nupiešėte.',
    ],
    'Titas Mockevičius, skaidrė 2'
  );
}

// =====================================================================
// 2. Team — Titas
// =====================================================================
{
  const s = pres.addSlide({ masterName: 'Turinys', sectionTitle: 'Įžanga' });
  s.addText('Komanda', { placeholder: 'title' });
  const team = [
    [
      'Titas Mockevičius',
      'Product Owner, frontend',
      'Reikalavimai ir tai, kad produktas juos atitiktų',
      PAL.red,
    ],
    ['Renatas Podberiozko', 'Frontend', 'Kad frontend ir backend veiktų kartu', PAL.orange],
    ['Lukas Vielius', 'Backend', 'Programavimas ir idėjos produktui', PAL.blue],
    ['Rokas Petronis', 'Backend', 'Programavimas ir idėjos produktui', PAL.purple],
    ['Lukas Petkevičius', 'Backend, dokumentacija', 'Projekto dokumentavimas', PAL.green],
    [
      'Dmitrij Kosmakov',
      'Koordinatorius, full stack',
      'Komunikacija, terminai, infrastruktūra',
      PAL.indigo,
    ],
  ];
  const cw = 3.84,
    ch = 2.35,
    gap = 0.3;
  team.forEach(([name, role, duty, color], i) => {
    const x = M + (i % 3) * (cw + gap);
    const y = 1.55 + Math.floor(i / 3) * (ch + gap);
    box(s, { x, y, w: cw, h: ch, fill: { color: C.background2 } });
    pixel(s, x + 0.3, y + 0.3, 0.42, color);
    text(s, name, { x: x + 0.3, y: y + 0.9, w: cw - 0.6, h: 0.45, fontSize: 20, bold: true });
    text(s, role, {
      x: x + 0.3,
      y: y + 1.35,
      w: cw - 0.6,
      h: 0.35,
      fontSize: 14,
      bold: true,
      color: C.accent1,
    });
    text(s, duty, { x: x + 0.3, y: y + 1.7, w: cw - 0.6, h: 0.5, fontSize: 14 });
  });
  talk(
    s,
    'Titas Mockevičius',
    20,
    [
      'Mūsų – šeši, ir šiandien kalbės kiekvienas.',
      'Aš, Titas, – Product Owner: atsakiau už reikalavimus. Renatas jungė frontend su backend. Lukas Vielius ir Rokas kūrė backend, Lukas Petkevičius – dokumentaciją. Dmitrij koordinavo komandą ir prižiūrėjo infrastruktūrą.',
    ],
    'Titas Mockevičius, skaidrė 3'
  );
}

// =====================================================================
// 3. Idea — Titas
// =====================================================================
pres.addSection({ title: 'Produktas' });
{
  const s = pres.addSlide({ masterName: 'Turinys', sectionTitle: 'Produktas' });
  s.addText('Idėja: Reddit r/place – Vilniaus universitete', { placeholder: 'title' });
  const rows = [
    ['Tik VU bendruomenei', 'Prisijungiama patvirtintu vu.lt el. pašto adresu', PAL.red],
    ['Viena drobė visiems', '128 × 128 = 16 384 langeliai, 16 fiksuotų spalvų', PAL.blue],
    [
      'Vienas pikselis, tada pauzė',
      'Pauzę tikrina serveris: antras skirtukas ar scenarijus nepadeda',
      PAL.gold,
    ],
    ['Realiu laiku', 'Padėtas pikselis per sekundės dalį atsiranda visuose ekranuose', PAL.green],
  ];
  rows.forEach(([h, d, color], i) => {
    const y = 1.6 + i * 1.0;
    pixel(s, M, y + 0.08, 0.5, color);
    text(s, h, { x: M + 0.8, y, w: 7.4, h: 0.4, fontSize: 20, bold: true });
    text(s, d, { x: M + 0.8, y: y + 0.42, w: 7.4, h: 0.4, fontSize: 15 });
  });
  box(s, { x: M, y: 5.75, w: 7.9, h: 0.85, fill: { color: C.background2 } });
  text(s, 'Vienas žmogus daug nenupieš – paveikslui reikia susitarti', {
    x: M + 0.3,
    y: 5.75,
    w: 7.4,
    h: 0.85,
    fontSize: 18,
    italic: true,
    bold: true,
    color: C.accent1,
    valign: 'middle',
  });
  s.addImage({
    path: img('docs/handbook/assets/guides/phone.png'),
    x: 9.9,
    y: 1.5,
    w: 2.35,
    h: 2.35 * (1515 / 700),
    altText: 'VU/place telefone: drobė, paletė ir mygtukas „Dėti pikselį“',
    objectName: id('phone'),
  });
  talk(
    s,
    'Titas Mockevičius',
    30,
    [
      'Idėją paėmėme iš Reddit r/place. Viena bendra drobė ir 16 spalvų. Prisijungti gali tik VU bendruomenė – su vu.lt el. pašto adresu.',
      'Kiekvienas padeda vieną pikselį ir laukia. Pauzę tikrina serveris, todėl antras naršyklės skirtukas nepadės.',
      'Taigi vienas žmogus daug nenupieš – reikia susitarti su kitais. To ir norėjome: kad bendruomenė kurtų vieną paveikslą kartu.',
    ],
    'Titas Mockevičius, skaidrė 4'
  );
}

// =====================================================================
// 4. Promised vs done — Titas
// =====================================================================
{
  const s = pres.addSlide({ masterName: 'Turinys', sectionTitle: 'Produktas' });
  s.addText('Ką pažadėjome ir ką padarėme', { placeholder: 'title' });
  text(s, '26 funkciniai reikalavimai', { x: M, y: 1.5, w: 6, h: 0.45, fontSize: 20, bold: true });
  const groups = [
    [16, PAL.green, 'įgyvendinti'],
    [2, PAL.gold, 'iš dalies'],
    [2, PAL.silver, 'neįgyvendinti'],
    [6, PAL.pink, 'atšaukti'],
  ];
  const colors = groups.flatMap(([k, c]) => Array(k).fill(c));
  const cell = 0.36,
    g = 0.07;
  colors.forEach((c, i) =>
    pixel(s, M + (i % 13) * (cell + g), 2.15 + Math.floor(i / 13) * (cell + g), cell, c)
  );
  groups.forEach(([k, c, label], i) => {
    const x = M + (i % 2) * 2.85;
    const y = 3.25 + Math.floor(i / 2) * 0.55;
    pixel(s, x, y + 0.08, 0.26, c);
    text(s, [{ text: `${k} `, options: { bold: true } }, { text: label }], {
      x: x + 0.4,
      y,
      w: 2.4,
      h: 0.42,
      fontSize: 16,
      valign: 'middle',
    });
  });
  box(s, { x: M, y: 4.65, w: 5.5, h: 1.9, fill: { color: C.background2 } });
  text(s, '11 iš 12', {
    x: M + 0.3,
    y: 4.8,
    w: 5,
    h: 0.8,
    fontSize: 44,
    bold: true,
    color: C.accent1,
  });
  text(
    s,
    'būtinų (M) reikalavimų įgyvendinta. Iš 6 atšauktų tik vienas buvo būtinas – VU prisijungimas',
    { x: M + 0.3, y: 5.6, w: 5, h: 0.8, fontSize: 14 }
  );

  const cx = 6.75,
    cw = 5.95;
  text(s, 'Kas pasikeitė', { x: cx, y: 1.5, w: cw, h: 0.45, fontSize: 20, bold: true });
  const changes = [
    [
      'VU prisijungimas (Entra ID)',
      'Clerk su patvirtintu vu.lt adresu',
      'VU IT studentų projektų nejungia',
    ],
    [
      'Timelapse vaizdo įrašas',
      'Režimas „Istorija“ naršyklėje',
      'Atkuriamas iš žurnalo, failo nereikia',
    ],
    ['Administratoriaus puslapis', 'Kol kas tik API', 'Visi veiksmai veikia, trūksta tik ekranų'],
  ];
  changes.forEach(([from, to, why], i) => {
    const y = 2.15 + i * 1.5;
    box(s, { x: cx, y, w: cw, h: 1.3, fill: { color: C.background2 } });
    text(s, from, { x: cx + 0.25, y: y + 0.13, w: cw - 0.5, h: 0.32, fontSize: 14 });
    text(s, `→ ${to}`, {
      x: cx + 0.25,
      y: y + 0.47,
      w: cw - 0.5,
      h: 0.4,
      fontSize: 18,
      bold: true,
      color: C.accent1,
    });
    text(s, why, { x: cx + 0.25, y: y + 0.9, w: cw - 0.5, h: 0.3, fontSize: 13, color: C.accent1 });
  });
  talk(
    s,
    'Titas Mockevičius',
    40,
    [
      'Pradžioje užrašėme 26 funkcinius reikalavimus. 16 įgyvendinome, 2 – iš dalies, 2 neįgyvendinome, o 6 sąmoningai atšaukėme.',
      'Iš tų šešių atšauktų tik vienas buvo būtinas – prisijungimas per VU paskyrą. VU IT studentų projektų prie jos nejungia, todėl prisijungiama per Clerk, bet tik su patvirtintu vu.lt adresu. Visi kiti 11 būtinų reikalavimų įgyvendinti.',
      'Timelapse vaizdo įrašą pakeitė režimas „Istorija“ – jį pamatysite pabaigoje.',
      'O dabar – Renatas ir demonstracija.',
    ],
    'Renatas Podberiozko, skaidrė 5 (demonstracija)'
  );
}

// =====================================================================
// 5. Demo — Renatas
// =====================================================================
{
  const s = pres.addSlide({ masterName: 'Tamsi', sectionTitle: 'Produktas' });
  scatter(s, [
    [12.73, 0, PAL.gold],
    [12.43, 0, PAL.orange, 30],
    [0, 7.2, PAL.blue],
    [0.3, 7.2, PAL.sky, 30],
    [6.2, 0, PAL.green, 30],
    [8.4, 7.2, PAL.red],
    [8.7, 6.9, PAL.pink, 30],
  ]);
  s.addText('Piešiame kartu', { placeholder: 'title' });
  const steps = [
    ['Atidarykite vu.place', 'arba nuskenuokite QR kodą', PAL.red],
    ['Prisiregistruokite VU el. paštu', 'vardas.pavarde@…vu.lt', PAL.orange],
    ['Pasirinkite langelį ir spalvą', 'priartinkite dviem pirštais', PAL.blue],
    ['Spauskite „Dėti pikselį“', 'ir jį iškart pamatys visi', PAL.green],
  ];
  steps.forEach(([h, d, color], i) => {
    const y = 2.0 + i * 1.12;
    pixel(s, M, y, 0.62, color);
    text(s, String(i + 1), {
      x: M,
      y,
      w: 0.62,
      h: 0.62,
      fontSize: 22,
      bold: true,
      color: C.background1,
      align: 'center',
      valign: 'middle',
    });
    text(s, h, {
      x: M + 0.95,
      y: y - 0.05,
      w: 7.2,
      h: 0.42,
      fontSize: 22,
      bold: true,
      color: C.background1,
    });
    text(s, d, { x: M + 0.95, y: y + 0.38, w: 7.2, h: 0.35, fontSize: 15, color: C.accent2 });
  });
  qrCard(s, 9.2, 1.7, 3.4, 'vu.place');
  talk(
    s,
    'Renatas Podberiozko',
    75,
    [
      '[Veiksmas: perjungti į naršyklę su vu.place.]',
      'Štai drobė – gyvai. Viršuje matote, kiek puslapių dabar atverta – tai jūs.',
      'Pasirenku langelį, tada spalvą ir spaudžiu „Dėti pikselį“. Pikselis iškart atsiranda ir jūsų telefonuose. Įprastai po pikselio tenka palaukti, bet šiandien pauzę išjungėme – pieškite kiek norite.',
      'Drobę galima priartinti ir slinkti: kompiuteryje – pele, telefone – dviem pirštais.',
      '[Veiksmas: apie 20 s leisti salei piešti ir rodyti, kaip atsiranda pikseliai.]',
      'Pieškite toliau – pabaigoje parodysime, ką nupiešėte. O dabar Dmitrij papasakos, kaip dirbome.',
      '[Jei internetas neveikia: paleisti iš anksto įrašytą vaizdo įrašą.]',
    ],
    'Dmitrij Kosmakov, skaidrė 6'
  );
}

// =====================================================================
// 6. How we worked — Dmitrij
// =====================================================================
pres.addSection({ title: 'Kaip dirbome' });
{
  const s = pres.addSlide({ masterName: 'Turinys', sectionTitle: 'Kaip dirbome' });
  s.addText('Kaip dirbome: nuo užduoties iki vu.place', { placeholder: 'title' });
  const flow = [
    ['Jira užduotis', 'MP-nn, naudotojo istorija su priėmimo kriterijais', PAL.red],
    ['Pull request', 'Viena šaka vienai užduočiai', PAL.orange],
    ['Patikros', 'CI: tipai, lint, testai, CodeQL; Claude peržiūra; komandos narys', PAL.blue],
    ['main', 'Apsaugota šaka, tiesiogiai rašyti negalima', PAL.purple],
    ['vu.place', 'Docker atvaizdas → VPS serveris', PAL.green],
  ];
  const bw = 2.2,
    bg = 0.28;
  flow.forEach(([h, d, color], i) => {
    const x = M + i * (bw + bg);
    box(s, { x, y: 1.6, w: bw, h: 2.15, fill: { color: C.background2 } });
    pixel(s, x + 0.2, 1.8, 0.3, color);
    text(s, h, { x: x + 0.2, y: 2.22, w: bw - 0.4, h: 0.4, fontSize: 17, bold: true });
    text(s, d, { x: x + 0.2, y: 2.65, w: bw - 0.4, h: 0.9, fontSize: 13 });
    if (i < flow.length - 1) arrow(s, x + bw + 0.03, 2.6, x + bw + bg - 0.03, 2.6);
  });
  const stats = [
    ['158', 'Jira užduotys'],
    ['122', 'sujungti pull request'],
    ['5', 'sprintai'],
    ['8', 'architektūrinių sprendimų įrašai (ADR)'],
    ['6', 'išleistos versijos'],
  ];
  stats.forEach(([num, label], i) => {
    const x = M + i * (bw + bg);
    text(s, num, { x, y: 3.95, w: bw, h: 0.7, fontSize: 40, bold: true, color: C.accent1 });
    text(s, label, { x, y: 4.65, w: bw, h: 0.6, fontSize: 14 });
  });
  box(s, { x: M, y: 5.45, w: W - 2 * M, h: 1.15, fill: { color: C.background2 } });
  pixel(s, M + 0.3, 5.75, 0.5, PAL.gold);
  text(
    s,
    [
      { text: 'Dar du „komandos nariai“ README faile: ', options: { bold: true } },
      {
        text: 'Klaudija Antropikienė ir Gėpėtė Openaitytė – tai Claude ir ChatGPT. Įrankiai, ne nariai: viskas, ką jie parašė, ėjo per tą pačią peržiūrą ir CI.',
      },
    ],
    { x: M + 1.1, y: 5.45, w: W - 2 * M - 1.4, h: 1.15, fontSize: 15, valign: 'middle' }
  );
  talk(
    s,
    'Dmitrij Kosmakov',
    45,
    [
      'Kiekvienas pakeitimas ėjo tuo pačiu keliu: Jira užduotis, atskira šaka ir pull request.',
      'Prieš sujungiant – automatinės patikros, Claude kodo peržiūra ir bent vienas komandos narys. Į main tiesiogiai rašyti negalima. Iš main sukuriamas Docker atvaizdas, ir jį įdiegiame serveryje. Taip per penkis sprintus sujungėme 122 pull request.',
      'README rasite dar dvi „nares“ – Klaudiją Antropikienę ir Gėpėtę Openaitytę. Tai Claude ir ChatGPT. Jie daug padėjo, bet jų kodas ėjo per tas pačias patikras kaip ir mūsų.',
    ],
    'Dmitrij Kosmakov, skaidrė 7'
  );
}

// =====================================================================
// 7. Plan vs reality — Dmitrij
// =====================================================================
{
  const s = pres.addSlide({ masterName: 'Turinys', sectionTitle: 'Kaip dirbome' });
  s.addText('Planas ir tikrovė', { placeholder: 'title' });
  s.addChart(
    pres.charts.BAR,
    [
      {
        name: 'Planuota',
        labels: ['Sprintas 0', 'Sprintas 1', 'Sprintas 2', 'Sprintas 3', 'Sprintas 4'],
        values: [7, 6, 7, 7, 7],
      },
      {
        name: 'Iš tikrųjų',
        labels: ['Sprintas 0', 'Sprintas 1', 'Sprintas 2', 'Sprintas 3', 'Sprintas 4'],
        values: [7, 6, 8, 37, 16],
      },
    ],
    {
      x: M,
      y: 1.45,
      w: 6.4,
      h: 5.2,
      barDir: 'bar',
      barGrouping: 'clustered',
      barGapWidthPct: 60,
      chartColors: [THEME.colors.accent2, THEME.colors.dk2],
      showTitle: true,
      title: 'Sprinto trukmė, dienomis',
      titleFontSize: 14,
      titleColor: THEME.colors.dk1,
      titleFontFace: '+mn-lt',
      showLegend: true,
      legendPos: 'b',
      legendFontSize: 12,
      legendFontFace: '+mn-lt',
      legendColor: THEME.colors.dk1,
      showValue: true,
      dataLabelPosition: 'outEnd',
      dataLabelFontSize: 12,
      dataLabelFontFace: '+mn-lt',
      dataLabelColor: THEME.colors.dk1,
      catAxisLabelColor: THEME.colors.dk1,
      catAxisLabelFontSize: 12,
      catAxisLabelFontFace: '+mn-lt',
      catAxisOrientation: 'maxMin',
      valAxisHidden: true,
      valGridLine: { style: 'none' },
      catGridLine: { style: 'none' },
      objectName: 'sprint-chart',
    }
  );
  const cx = 7.35,
    cw = 5.35;
  const ms = [
    ['Prototipas', 'spalio 16 d.', 'Laiku', PAL.green],
    ['MVP į main', 'gruodžio 8 d.', 'Laiku', PAL.green],
    ['Viešas paleidimas', 'planas – lapkričio vidurys', '≈ 4 sav. vėliau', PAL.orange],
    ['Paleidimas vu.place', 'gruodžio 12 d.', '10 d. iki galutinio termino', PAL.green],
  ];
  ms.forEach(([h, d, status, color], i) => {
    const y = 1.75 + i * 1.2;
    pixel(s, cx, y + 0.12, 0.34, color);
    text(s, h, { x: cx + 0.6, y, w: 2.7, h: 0.38, fontSize: 16, bold: true });
    text(s, d, { x: cx + 0.6, y: y + 0.38, w: 2.7, h: 0.35, fontSize: 13 });
    text(s, status, {
      x: cx + 3.3,
      y,
      w: cw - 3.3,
      h: 0.73,
      fontSize: 14,
      bold: true,
      color: C.accent1,
      valign: 'middle',
      align: 'right',
    });
  });
  talk(
    s,
    'Dmitrij Kosmakov',
    45,
    [
      'Sprintai turėjo trukti po savaitę, ir pirmieji trys tilpo į planą.',
      'Sprintas 3 – tiesioginiai atnaujinimai – vietoj savaitės truko 37 dienas. Tai buvo ne vienas darbas, o keturi, be to, projektą teko sustabdyti dėl kitų studijų darbų.',
      'Taip praradome tempą: po jo pradėjome tik dar vieną sprintą, o viešas paleidimas nusikėlė maždaug keturiomis savaitėmis – iš lapkričio vidurio į gruodžio 12-ąją, beveik į semestro pabaigą, kai piešti laiko lieka mažiau.',
      'Vis dėlto prototipas ir MVP buvo laiku, o vu.place paleidome 10 dienų iki galutinio termino.',
    ],
    'Lukas Vielius, skaidrė 8'
  );
}

// =====================================================================
// 8. Architecture — Lukas V.
// =====================================================================
pres.addSection({ title: 'Inžinerija' });
{
  const s = pres.addSlide({ masterName: 'Turinys', sectionTitle: 'Inžinerija' });
  s.addText('Architektūra: vienas procesas, drobė atmintyje', { placeholder: 'title' });
  const node = (x, y, w, h, title, sub, color, fill) => {
    box(s, { x, y, w, h, fill: { color: fill || C.background2 } });
    pixel(s, x + 0.2, y + 0.22, 0.26, color);
    text(s, title, { x: x + 0.2, y: y + 0.6, w: w - 0.4, h: 0.4, fontSize: 17, bold: true });
    text(s, sub, { x: x + 0.2, y: y + 1.0, w: w - 0.4, h: h - 1.1, fontSize: 13 });
  };
  // VM frame
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x: 5.75,
    y: 1.45,
    w: 6.95,
    h: 3.2,
    rectRadius: 0.1,
    fill: { color: C.background1 },
    line: { color: '7A003F', width: 1.5, dashType: 'dash' },
    objectName: 'vm-frame',
  });
  text(s, 'VM: 4 vCPU, 8 GB', {
    x: 5.95,
    y: 1.55,
    w: 4,
    h: 0.35,
    fontSize: 13,
    bold: true,
    color: C.accent1,
  });
  node(M, 2.05, 2.2, 1.95, 'Naršyklė', 'Vue 3 + TypeScript, kompiuteris arba telefonas', PAL.red);
  node(3.25, 2.05, 2.1, 1.95, 'Cloudflare', 'DNS, TLS, proxy', PAL.orange);
  node(5.95, 2.05, 1.85, 1.95, 'Caddy', 'TLS, glaudinimas', PAL.gold);
  node(
    8.2,
    2.05,
    2.35,
    1.95,
    'Node 24',
    'Express, WebSocket, drobė atmintyje',
    PAL.green,
    'E3F4E8'
  );
  node(10.95, 2.05, 1.55, 1.95, 'SQLite', 'WAL, įvykių žurnalas', PAL.blue);
  arrow(s, 2.83, 3.02, 3.22, 3.02);
  arrow(s, 5.38, 3.02, 5.92, 3.02);
  arrow(s, 7.83, 3.02, 8.17, 3.02);
  arrow(s, 10.58, 3.02, 10.92, 3.02);
  box(s, { x: M, y: 4.45, w: 2.2, h: 1.05, fill: { color: C.background2 } });
  pixel(s, M + 0.2, 4.6, 0.26, PAL.purple);
  text(s, 'Clerk', {
    x: M + 0.6,
    y: 4.55,
    w: 1.5,
    h: 0.42,
    fontSize: 17,
    bold: true,
    valign: 'middle',
  });
  text(s, 'paskyros, el. laiškai', { x: M + 0.2, y: 5.03, w: 1.9, h: 0.35, fontSize: 13 });
  arrow(s, 1.7, 4.03, 1.7, 4.42);
  arrow(s, 2.83, 4.97, 9.375, 4.97, { dash: 'dash', noHead: true });
  arrow(s, 9.375, 4.97, 9.375, 4.03, { dash: 'dash' });
  text(s, 'sesijos patikra, webhook', {
    x: 3.2,
    y: 4.58,
    w: 3.5,
    h: 0.35,
    fontSize: 12,
    color: C.accent1,
  });
  const facts = [
    ['Vienas rašytojas', 'pauzė, užraktai ir paletė tikrinami vienoje vietoje'],
    ['Paketai kas 100 ms', 'kiekvienas pakeitimas pasiekia visus atvertus puslapius'],
    ['Bendra sutartis', 'tos pačios zod schemos tikrina API abiejose pusėse'],
  ];
  const fw = (W - 2 * M - 2 * 0.3) / 3;
  facts.forEach(([h, d], i) => {
    const x = M + i * (fw + 0.3);
    text(
      s,
      [{ text: h, options: { bold: true, color: C.accent1, breakLine: true } }, { text: d }],
      { x, y: 5.85, w: fw, h: 0.85, fontSize: 14 }
    );
  });
  talk(
    s,
    'Lukas Vielius',
    45,
    [
      'Architektūra paprasta. Naršyklėje veikia Vue programa. Jos užklausos per Cloudflare ir Caddy pasiekia vieną Node procesą. Jis visą drobę laiko atmintyje, o kiekvieną pikselį įrašo į SQLite žurnalą.',
      'Vienas procesas reiškia vieną rašytoją: pauzė, užraktai ir paletė tikrinami vienoje vietoje, nieko nereikia sinchronizuoti.',
      'Pakeitimai kas 100 milisekundžių paketais per WebSocket išsiunčiami visiems atvertiems puslapiams. Paskyras ir el. laiškus tvarko Clerk.',
    ],
    'Lukas Vielius, skaidrė 9'
  );
}

// =====================================================================
// 9. Researched before choosing — Lukas V.
// =====================================================================
{
  const s = pres.addSlide({ masterName: 'Turinys', sectionTitle: 'Inžinerija' });
  s.addText('Pirma ištyrėme, tada pasirinkome', { placeholder: 'title' });
  const rows = [
    [
      'Duomenų perdavimas',
      ['WebSocket', 'SSE', 'Long polling', 'Short polling'],
      '4 prototipai su tuo pačiu protokolu, kiekvienas apkrautas iki 2000 žiūrovų',
    ],
    [
      'Frontend',
      ['Vue 3', 'Svelte 5', 'React', 'Preact', 'Grynas TS'],
      'Lengviausia pradėti komandai, kurios dauguma tik pradeda programuoti',
    ],
    [
      'Backend serveris',
      ['Express', 'Fastify', 'Node http'],
      'Trys variantai išbandyti lygiagrečiai',
    ],
  ];
  rows.forEach(([label, opts, why], r) => {
    const y = 1.55 + r * 1.65;
    text(s, label, { x: M, y, w: 3, h: 0.4, fontSize: 18, bold: true });
    let x = M;
    opts.forEach((o, i) => {
      const w = 0.35 + o.length * 0.13 + (i === 0 ? 0.35 : 0);
      if (i === 0) {
        box(s, { x, y: y + 0.5, w, h: 0.5, fill: { color: C.accent1 } });
        text(s, `✓ ${o}`, {
          x,
          y: y + 0.5,
          w,
          h: 0.5,
          fontSize: 15,
          bold: true,
          color: C.background1,
          align: 'center',
          valign: 'middle',
        });
      } else {
        box(s, {
          x,
          y: y + 0.5,
          w,
          h: 0.5,
          fill: { color: C.background1 },
          line: { color: 'C3C3C3', width: 1 },
        });
        text(s, o, {
          x,
          y: y + 0.5,
          w,
          h: 0.5,
          fontSize: 15,
          color: C.text1,
          align: 'center',
          valign: 'middle',
        });
      }
      x += w + 0.15;
    });
    text(s, why, { x: M, y: y + 1.1, w: 7.5, h: 0.4, fontSize: 14, color: C.accent1 });
  });
  box(s, { x: 8.6, y: 1.55, w: 4.13, h: 4.6, fill: { color: C.background2 } });
  pixel(s, 8.9, 1.85, 0.42, PAL.green);
  text(s, '2000', { x: 8.9, y: 2.5, w: 3.6, h: 0.9, fontSize: 54, bold: true, color: C.accent1 });
  text(
    s,
    'žiūrovų – iki tiek apkrovėme kiekvieną perdavimo prototipą, prieš pasirinkdami WebSocket',
    { x: 8.9, y: 3.45, w: 3.6, h: 1.2, fontSize: 15 }
  );
  text(s, 'Pasirinkimas pasiteisino iki pat paleidimo; vėliau pridėjome tik atsarginį būdą', {
    x: 8.9,
    y: 4.8,
    w: 3.6,
    h: 1.1,
    fontSize: 14,
    italic: true,
    color: C.accent1,
  });
  talk(
    s,
    'Lukas Vielius',
    35,
    [
      'Svarbiausius sprendimus priėmėme ne iš akies.',
      'Duomenų perdavimui sukūrėme keturis prototipus – WebSocket, SSE, long polling ir short polling – su tuo pačiu protokolu ir kiekvieną apkrovėme iki 2000 žiūrovų. Tik tada pasirinkome WebSocket.',
      'Frontend karkasą rinkomės iš penkių variantų: Vue lengviausia pradėti komandai, kurios dauguma tik pradeda programuoti. Tris backend serverio variantus išbandėme lygiagrečiai.',
    ],
    'Rokas Petronis, skaidrė 10'
  );
}

// =====================================================================
// 10. Measured — Rokas
// =====================================================================
{
  const s = pres.addSlide({ masterName: 'Turinys', sectionTitle: 'Inžinerija' });
  s.addText('Matavome, o ne spėliojome', { placeholder: 'title' });
  const stats = [
    ['2000', 'naudotojų, kiekvienas deda pikselį kas minutę', PAL.blue],
    ['48 ms', 'pikselio užklausos p95 serveryje; tikslas – 100 ms', PAL.green],
    ['~100×', 'atsarga pikselių keliui viename CPU', PAL.gold],
  ];
  const sw = (W - 2 * M - 2 * 0.3) / 3;
  stats.forEach(([num, label, color], i) => {
    const x = M + i * (sw + 0.3);
    box(s, { x, y: 1.5, w: sw, h: 2.05, fill: { color: C.background2 } });
    pixel(s, x + 0.3, 1.72, 0.3, color);
    text(s, num, {
      x: x + 0.3,
      y: 2.05,
      w: sw - 0.6,
      h: 0.75,
      fontSize: 48,
      bold: true,
      color: C.accent1,
    });
    text(s, label, { x: x + 0.3, y: 2.85, w: sw - 0.6, h: 0.6, fontSize: 14 });
  });
  text(s, 'Netikėtumas: Cloudflare riba vienam IP adresui', {
    x: M,
    y: 3.8,
    w: 9,
    h: 0.4,
    fontSize: 18,
    bold: true,
  });
  box(s, { x: M, y: 4.35, w: 4.4, h: 2.25, fill: { color: C.accent1 } });
  text(
    s,
    [
      { text: '~1300–1480', options: { bold: true, fontSize: 30, breakLine: true } },
      {
        text: 'WebSocket jungčių iš vieno adreso – daugiau Cloudflare nepriima. Riba nedokumentuota, ją išmatavome. Universiteto tinkle visi gali būti už vieno adreso.',
        options: { fontSize: 14 },
      },
    ],
    { x: M + 0.3, y: 4.5, w: 3.8, h: 1.95, color: C.background1 }
  );
  arrow(s, 5.1, 5.45, 5.55, 5.45, { width: 2.5 });
  const bx = 5.75,
    bw = W - M - bx;
  text(s, 'Kas netelpa, gauna atnaujinimus apklausa (polling)', {
    x: bx,
    y: 4.35,
    w: bw,
    h: 0.4,
    fontSize: 16,
    bold: true,
  });
  const ws = bw * 0.7;
  s.addShape(pres.shapes.RECTANGLE, {
    x: bx,
    y: 4.9,
    w: ws,
    h: 0.7,
    fill: { color: C.accent1 },
    line: { type: 'none' },
    objectName: 'bar-ws',
  });
  text(s, '1400 – per WebSocket', {
    x: bx,
    y: 4.9,
    w: ws,
    h: 0.7,
    fontSize: 16,
    bold: true,
    color: C.background1,
    align: 'center',
    valign: 'middle',
  });
  s.addShape(pres.shapes.RECTANGLE, {
    x: bx + ws,
    y: 4.9,
    w: bw - ws,
    h: 0.7,
    fill: { color: PAL.pink },
    line: { type: 'none' },
    objectName: 'bar-poll',
  });
  text(s, '600 – apklausa', {
    x: bx + ws,
    y: 4.9,
    w: bw - ws,
    h: 0.7,
    fontSize: 16,
    bold: true,
    align: 'center',
    valign: 'middle',
  });
  text(s, '= aptarnauti visi 2000, nepraleistas nė vienas pikselis', {
    x: bx,
    y: 5.72,
    w: bw,
    h: 0.4,
    fontSize: 16,
    bold: true,
    color: C.accent1,
  });
  text(
    s,
    'Bandymas iš eduroam MIF, 2026-12-15; 1400 jungčių ribą čia nustatė pats bandomasis serveris',
    { x: bx, y: 6.15, w: bw, h: 0.4, fontSize: 12, color: C.accent1 }
  );
  talk(
    s,
    'Rokas Petronis',
    60,
    [
      'Reikalavimas buvo atlaikyti visą universiteto auditoriją, todėl apkrovą išmatavome: 2000 naudotojų, kiekvienas deda pikselį kas minutę. Produkciniame serveryje 95 % pikselio užklausų trunka iki 48 ms – tikslas buvo 100. Atsarga – maždaug šimtą kartų.',
      'Netikėtumas išlindo tik per Cloudflare. Iš vieno IP adreso jis priima tik apie 1300–1480 WebSocket jungčių, ir tai niekur nedokumentuota. O universiteto tinklas visus studentus gali rodyti vienu adresu.',
      'Todėl tie, kurie į šią ribą netelpa, automatiškai pereina prie apklausos: puslapis kas kelias sekundes pats paklausia serverio, kas pasikeitė. Išbandėme iš eduroam MIF: 1400 naudotojų gavo atnaujinimus per WebSocket, likę 600 – apklausa. Aptarnauti visi 2000, ir nė vienas pikselis nepraleistas.',
    ],
    'Rokas Petronis, skaidrė 11'
  );
}

// =====================================================================
// 11. Event log — Rokas
// =====================================================================
{
  const s = pres.addSlide({ masterName: 'Turinys', sectionTitle: 'Inžinerija' });
  s.addText('Pikselis niekada neperrašomas', { placeholder: 'title' });
  text(s, 'Įvykių žurnalas', { x: M, y: 1.5, w: 4.6, h: 0.4, fontSize: 18, bold: true });
  const log = [
    ['12:00:01', '(14, 34)', PAL.red],
    ['12:00:01', '(92, 46)', PAL.gold],
    ['12:00:02', '(14, 34)', PAL.blue],
    ['12:00:04', '(40, 66)', PAL.green],
    ['12:00:05', '(14, 34)', PAL.purple],
  ];
  log.forEach(([t, xy, color], i) => {
    const y = 2.05 + i * 0.62;
    box(s, { x: M, y, w: 4.4, h: 0.5, fill: { color: C.background2 } });
    text(s, `#${1041 + i}`, {
      x: M + 0.2,
      y,
      w: 0.9,
      h: 0.5,
      fontSize: 13,
      color: C.accent1,
      valign: 'middle',
    });
    text(s, t, { x: M + 1.15, y, w: 1.2, h: 0.5, fontSize: 14, valign: 'middle' });
    text(s, xy, { x: M + 2.45, y, w: 1.2, h: 0.5, fontSize: 14, bold: true, valign: 'middle' });
    pixel(s, M + 3.8, y + 0.1, 0.3, color);
  });
  text(
    s,
    'Kiekvienas pikselis tik pridedamas – taip nuspręsta 2026-10-13; su indeksais – apie 51 baitas vienam įvykiui',
    {
      x: M,
      y: 5.25,
      w: 4.4,
      h: 0.9,
      fontSize: 13,
      color: C.accent1,
    }
  );
  arrow(s, 5.25, 3.5, 6.0, 3.5, { width: 2.5 });
  const uses = [
    ['Praleisti įvykiai', 'Nutrūkus ryšiui, puslapis gauna tai, ką praleido', PAL.orange],
    ['Srities atkūrimas į praeitį', 'Administratorius atkuria vandalų sugadintą sritį', PAL.red],
    ['Režimas „Istorija“', 'Visa drobė atkuriama naršyklėje už bet kurį laikotarpį', PAL.green],
  ];
  uses.forEach(([h, d, color], i) => {
    const y = 1.55 + i * 1.5;
    box(s, { x: 6.2, y, w: 6.53, h: 1.3, fill: { color: C.background2 } });
    pixel(s, 6.45, y + 0.25, 0.36, color);
    text(s, h, { x: 7.05, y: y + 0.15, w: 5.5, h: 0.45, fontSize: 18, bold: true });
    text(s, d, { x: 7.05, y: y + 0.6, w: 5.5, h: 0.55, fontSize: 14 });
  });
  text(s, 'Nė vienai iš šių funkcijų neprireikė naujos saugyklos', {
    x: 6.2,
    y: 6.1,
    w: 6.53,
    h: 0.45,
    fontSize: 15,
    italic: true,
    bold: true,
    color: C.accent1,
  });
  talk(
    s,
    'Rokas Petronis',
    35,
    [
      'Dar vienas sprendimas, kuris atsipirko. Dar spalį nusprendėme: pikselis niekada neperrašomas, o tik pridedamas į žurnalą.',
      'Iš to vėliau gavome tris funkcijas be jokios naujos saugyklos: praleistų įvykių atsiuntimą nutrūkus ryšiui, sugadintos srities atkūrimą į bet kurią praeities akimirką ir režimą „Istorija“, kurį pamatysite pabaigoje.',
    ],
    'Lukas Petkevičius, skaidrė 12'
  );
}

// =====================================================================
// 12. Clerk — Lukas P.
// =====================================================================
{
  const s = pres.addSlide({ masterName: 'Turinys', sectionTitle: 'Inžinerija' });
  s.addText('Nekurti to, ką paslauga jau daro gerai', { placeholder: 'title' });
  const steps = [
    ['Spalis', 'VU IT atsisako prijungti projektą prie VU prisijungimo', PAL.silver],
    [
      'Lapkričio 10–27 d.',
      'Savos paskyros: slaptažodžiai, sesijos, atkūrimas, pašto serveris, laukiančiųjų sąrašas',
      PAL.orange,
    ],
    ['Gruodžio 12 d.', 'Visa tai pakeista Clerk paslauga', PAL.green],
  ];
  const sw = 3.75,
    gap = 0.44;
  steps.forEach(([h, d, color], i) => {
    const x = M + i * (sw + gap);
    box(s, { x, y: 1.55, w: sw, h: 2.2, fill: { color: C.background2 } });
    pixel(s, x + 0.3, 1.8, 0.34, color);
    text(s, h, { x: x + 0.3, y: 2.3, w: sw - 0.6, h: 0.4, fontSize: 18, bold: true });
    text(s, d, { x: x + 0.3, y: 2.75, w: sw - 0.6, h: 0.9, fontSize: 14 });
    if (i < steps.length - 1) arrow(s, x + sw + 0.07, 2.65, x + sw + gap - 0.07, 2.65);
  });
  text(s, '17 dienų', {
    x: M,
    y: 4.6,
    w: 3.6,
    h: 0.85,
    fontSize: 48,
    bold: true,
    color: C.accent1,
  });
  text(s, 'savam prisijungimui sukurti', { x: M, y: 5.45, w: 3.6, h: 0.4, fontSize: 15 });
  text(s, '−2000', { x: 4.6, y: 4.6, w: 4.2, h: 0.85, fontSize: 48, bold: true, color: C.accent1 });
  text(s, 'eilučių kodo mažiau: −3610, +1613', { x: 4.6, y: 5.45, w: 4.4, h: 0.4, fontSize: 15 });
  box(s, { x: 9.05, y: 4.45, w: 3.68, h: 1.6, fill: { color: C.background2 } });
  text(
    s,
    [
      { text: 'Kaina', options: { bold: true, color: C.accent1, breakLine: true } },
      { text: 'Studentų adresai patenka dar vienai įmonei. Tai parašyta privatumo politikoje.' },
    ],
    { x: 9.3, y: 4.6, w: 3.2, h: 1.35, fontSize: 15 }
  );
  talk(
    s,
    'Lukas Petkevičius',
    40,
    [
      'Brangiausiai kainavusi pamoka. Kai VU IT atsisakė prijungti universiteto prisijungimą, 17 dienų kūrėme savo: slaptažodžius, sesijas, slaptažodžio atkūrimą, pašto serverį ir laukiančiųjų sąrašą.',
      'Gruodžio 12-ąją visa tai pakeitėme Clerk, ir kodo sumažėjo dviem tūkstančiais eilučių. Kartu gavome el. laiškus ir paskyros ištrynimą.',
      'Kaina – studentų adresai patenka dar vienai įmonei, todėl tai aiškiai parašėme privatumo politikoje.',
    ],
    'Lukas Petkevičius, skaidrė 13'
  );
}

// =====================================================================
// 13. Numbers — Lukas P.
// =====================================================================
pres.addSection({ title: 'Pabaiga' });
{
  const s = pres.addSlide({ masterName: 'Turinys', sectionTitle: 'Pabaiga' });
  s.addText('Skaičiais', { placeholder: 'title' });
  const stats = [
    ['76', 'dienos nuo pirmojo commit iki atidavimo', PAL.red],
    ['122', 'sujungti pull request', PAL.orange],
    ['886', 'automatiniai testai, visi sėkmingi', PAL.green],
    ['15 121', 'kodo eilučių – ir 14 157 testų eilučių', PAL.blue],
    ['8', 'architektūrinių sprendimų įrašai (ADR)', PAL.purple],
  ];
  // Three cards on top, two wider ones below.
  const ch = 2.15,
    gap = 0.3;
  stats.forEach(([num, label, color], i) => {
    const top = i < 3;
    const cw = top ? (W - 2 * M - 2 * gap) / 3 : (W - 2 * M - gap) / 2;
    const x = M + (top ? i : i - 3) * (cw + gap);
    const y = 1.5 + (top ? 0 : ch + gap);
    box(s, { x, y, w: cw, h: ch, fill: { color: C.background2 } });
    pixel(s, x + 0.3, y + 0.3, 0.3, color);
    text(s, num, {
      x: x + 0.3,
      y: y + 0.7,
      w: cw - 0.6,
      h: 0.75,
      fontSize: 44,
      bold: true,
      color: C.accent1,
    });
    text(s, label, { x: x + 0.3, y: y + 1.45, w: cw - 0.6, h: 0.55, fontSize: 14 });
  });
  text(s, 'Duomenys iš main, 2026-12-14', {
    x: M,
    y: 6.4,
    w: 6,
    h: 0.3,
    fontSize: 11,
    color: C.accent1,
  });
  talk(
    s,
    'Lukas Petkevičius',
    25,
    [
      'Keli skaičiai. Nuo pirmojo commit iki atidavimo – 76 dienos. 886 automatiniai testai, visi sėkmingi, o testų kodo turime beveik tiek pat, kiek paties programos kodo.',
      'Renatai, parodyk, ką nupiešė salė.',
    ],
    'Renatas Podberiozko, skaidrė 14'
  );
}

// =====================================================================
// 14. Finale — Renatas
// =====================================================================
{
  const s = pres.addSlide({ masterName: 'Tamsi', sectionTitle: 'Pabaiga' });
  scatter(s, [
    [0.6, 0, PAL.indigo],
    [5.1, 0, PAL.gold, 30],
    [7.9, 0.3, PAL.blue],
    [12.73, 0.9, PAL.pink],
    [0, 6.3, PAL.red],
    [4.5, 7.2, PAL.purple],
    [8.8, 7.2, PAL.orange],
    [12.43, 6.6, PAL.green],
  ]);
  s.addText('Ačiū už dėmesį!', { placeholder: 'title' });
  text(s, 'Dabar – ką nupiešėte per šias 10 minučių: režimas „Istorija“ atkuria drobę iš žurnalo', {
    x: M,
    y: 2.0,
    w: 8.0,
    h: 0.9,
    fontSize: 20,
    color: C.background1,
  });
  const links = [
    ['Svetainė', 'vu.place'],
    ['Kodas', 'github.com/vu-mif-tldr/mifplace'],
    ['Dokumentacija', 'PDF knyga, lietuvių kalba'],
  ];
  links.forEach(([h, d], i) => {
    const y = 3.4 + i * 0.6;
    text(s, h, { x: M, y, w: 2.2, h: 0.45, fontSize: 15, color: C.accent2, valign: 'middle' });
    text(s, d, {
      x: M + 2.2,
      y,
      w: 6,
      h: 0.45,
      fontSize: 18,
      bold: true,
      color: C.background1,
      valign: 'middle',
    });
  });
  qrCard(s, 9.4, 1.7, 3.15, 'vu.place');
  talk(
    s,
    'Renatas Podberiozko',
    45,
    [
      '[Veiksmas: perjungti į naršyklę ir įjungti režimą „Istorija“ nuo pristatymo pradžios.]',
      'Ir pagaliau – ką nupiešėte. Drobė atkuriama naršyklėje iš to paties žurnalo, apie kurį pasakojo Rokas: matote, kaip atsirado kiekvienas jūsų pikselis.',
      '[Veiksmas: leisti atkūrimą apie 15 s.]',
      'Ačiū už dėmesį! vu.place veikia ir toliau – pieškite. Mielai atsakysime į klausimus.',
    ],
    null
  );
}

// pptxgenjs writes notes as one paragraph with raw newlines, which PowerPoint
// does not show as breaks. Split them into real paragraphs: the header line bold,
// [stage directions] italic, and the language set to Lithuanian for spell-check.
async function splitNotes(file) {
  const fs = require('fs');
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const names = Object.keys(zip.files).filter((f) =>
    /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(f)
  );
  for (const name of names) {
    const xml = await zip.file(name).async('string');
    const out = xml.replace(
      /<a:p><a:r><a:rPr lang="en-US" dirty="0"\/><a:t>([^<]*\n[^<]*)<\/a:t><\/a:r><a:endParaRPr lang="en-US" dirty="0"\/><\/a:p>/,
      (_, body) =>
        body
          .split(/\r?\n\r?\n/)
          .map((para, i) => {
            const attrs =
              i === 0 || para.startsWith('→') ? ' b="1"' : para.startsWith('[') ? ' i="1"' : '';
            return `<a:p><a:r><a:rPr lang="lt-LT"${attrs} dirty="0"/><a:t>${para}</a:t></a:r></a:p>`;
          })
          .join('')
    );
    if (out === xml) throw new Error(`notes not split in ${name}`);
    zip.file(name, out);
  }
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

(async () => {
  await pres.writeFile({ fileName: OUT });
  await splitNotes(OUT);
  const applyThemePath = process.argv[2];
  if (applyThemePath) {
    const { applyTheme } = require(applyThemePath);
    await applyTheme(OUT, THEME);
  }
  console.log(OUT);
})();
