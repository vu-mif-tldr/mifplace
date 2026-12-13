// Every text of the canvas page in one place, so the Lithuanian can be proofread and the
// English version (NFR-14) added next to it later.

// A wait in whole seconds, rounded up: "45 s", "2 min.", "1 min. 5 s"
function wait(ms: number): string {
  const total = Math.max(1, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes === 0) return `${seconds} s`;
  return seconds === 0 ? `${minutes} min.` : `${minutes} min. ${seconds} s`;
}

// A wait as a clock, whole seconds rounded up: "0:45", "1:05", "1:00:00"
function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  if (hours === 0) return `${minutes}:${seconds}`;
  return `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`;
}

export const texts = {
  loading: 'Kraunama drobė…',
  loadFailed: 'Nepavyko užkrauti drobės',
  loadFailedHint: 'Patikrink interneto ryšį ir bandyk dar kartą.',
  retry: 'Bandyti dar kartą',
  placeFailed: 'Pikselio padėti nepavyko. Bandyk dar kartą.',
  // 423: an administrator locked the area (FR-17): its corners, so the edge is known, and what
  // to do. Short, so it fits the room the bar keeps for the longest hint (CanvasPage).
  locked: (x0: number, y0: number, x1: number, y1: number) =>
    `Sritis (${x0}, ${y0})–(${x1}, ${y1}) užrakinta. Pasirink kitą langelį.`,
  // A hint, not a refusal: the page was refused in this area earlier, and the lock may have
  // been lifted since. The server decides when the user tries.
  lockedBefore: (x0: number, y0: number, x1: number, y1: number) =>
    `Sritis (${x0}, ${y0})–(${x1}, ${y1}) buvo užrakinta. Gali bandyti dar kartą.`,
  // The cooldown (FR-8, FR-10): said to screen readers when it starts and ends, while the
  // button counts down
  cooldown: (ms: number) => `Kitą pikselį galėsi padėti po ${wait(ms)}.`,
  cooldownOver: 'Jau gali dėti kitą pikselį.',
  nextPixelIn: (ms: number) => `Kitas pikselis po ${clock(ms)}`,
  live: 'Gyvai',
  connecting: 'Jungiamasi…',
  reconnecting: 'Ryšys nutrūko, jungiamasi iš naujo…',
  pickCell: 'Spustelk drobę ten, kur nori piešti',
  confirmHint: (color: string, x: number, y: number) =>
    `${color} į (${x}, ${y}). Spustelk žiedą dar kartą, mygtuką arba Enter.`,
  waitHint: (color: string, x: number, y: number) =>
    `${color} į (${x}, ${y}). Padėsi, kai baigsis laikas.`,
  place: (x: number, y: number) => `Dėti pikselį į (${x}, ${y})`,
  placeNothing: 'Pirma pasirink langelį',
  coordinates: (x: number, y: number) => `${x}, ${y}`,
  newPixels: (count: number) => `+${count}`,
  quiet: 'Dabar ramu...',
  signOut: 'Atsijungti',
};

// The screen a visitor sees instead of the canvas (components/AuthScreen.vue)
export const authTexts = {
  about: 'Bendra VU bendruomenės drobė, piešiama po vieną pikselį.',
  disclaimer: 'Neoficialus VU MIF studentų projektas',
  email: 'VU el. paštas',
  emailExample: 'vardas.pavarde@mif.stud.vu.lt',
  signIn: 'Prisijungti',
  joinWaitlist: 'Užsirašyti į laukimo sąrašą',
  audience: 'Skirta VU bendruomenei: reikės @vu.lt el. pašto.',
  invalidEmail: 'Įvesk el. pašto adresą.',

  // VU email verification gate for users signed in via a non-VU social account
  vuEmailTitle: 'Patvirtink VU el. paštą',
  vuEmailLead:
    'Norėdamas pasiekti drobę, pridėk ir patvirtink savo VU el. pašto adresą (@vu.lt arba @*.vu.lt).',
  sendCode: 'Siųsti patvirtinimo kodą',
  codeLabel: 'Patvirtinimo kodas',
  codePlaceholder: '123456',
  codeLead: (email: string) => `Įvesk 6 skaitmenų kodą, kurį išsiuntėme adresu ${email}.`,
  verifyCode: 'Patvirtinti el. paštą',
  resendCode: 'Siųsti kodą dar kartą',
  changeEmail: 'Keisti el. pašto adresą',
  enterCode: 'Įvesk patvirtinimo kodą.',
  vuEmailRequired:
    'Tinka tik @vu.lt arba @*.vu.lt adresai (pvz., vardas.pavarde@mif.stud.vu.lt), be „+“ ženklo.',
};

// What to say when an account request fails, by the code of the answer (auth.ts). The English
// text of the server is for developers and is not shown.
const AUTH_ERRORS: Record<string, string> = {
  banned: 'Ši paskyra užblokuota.',
};

export function authError(code: string): string {
  return AUTH_ERRORS[code] ?? 'Kažkas nepavyko. Pabandyk dar kartą.';
}

// Names of the colours of the default palette. The palette comes from the server, so a colour
// without a name here is called by its code.
const COLOR_NAMES: Record<string, string> = {
  '#000000': 'Juoda',
  '#FFFFFF': 'Balta',
  '#7F7F7F': 'Pilka',
  '#C3C3C3': 'Šviesiai pilka',
  '#880015': 'Vyšninė',
  '#ED1C24': 'Raudona',
  '#FF7F27': 'Oranžinė',
  '#FFF200': 'Geltona',
  '#22B14C': 'Žalia',
  '#00A2E8': 'Žydra',
  '#3F48CC': 'Mėlyna',
  '#A349A4': 'Violetinė',
  '#B97A57': 'Ruda',
  '#FFAEC9': 'Rožinė',
  '#FFC90E': 'Auksinė',
  '#99D9EA': 'Šviesiai žydra',
};

export function colorName(hex: string): string {
  return COLOR_NAMES[hex.toUpperCase()] ?? hex.toUpperCase();
}
