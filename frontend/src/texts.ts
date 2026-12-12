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

// The sign-in, registration and password screens (components/AuthScreen.vue)
export const authTexts = {
  about: 'Bendra Vilniaus universiteto drobė, piešiama po vieną pikselį.',
  email: 'VU el. paštas',
  emailExample: 'vardas.pavarde@mif.stud.vu.lt',
  password: 'Slaptažodis',
  newPassword: 'Naujas slaptažodis',
  passwordHint: 'Bent 10 simbolių',
  repeatPassword: 'Pakartok slaptažodį',

  signInTitle: 'Prisijunk',
  signIn: 'Prisijungti',
  toRegister: 'Neturi paskyros? Registruokis',
  forgot: 'Pamiršai slaptažodį?',

  registerTitle: 'Registracija',
  register: 'Registruotis',
  joinWaitlist: 'Užsirašyti į laukimo sąrašą',
  audience: 'Skirta VU bendruomenei: reikės @vu.lt el. pašto.',
  toSignIn: 'Jau turi paskyrą? Prisijunk',

  forgotTitle: 'Pamiršai slaptažodį?',
  forgotLead: 'Įvesk savo el. paštą: atsiųsime nuorodą naujam slaptažodžiui nustatyti.',
  sendLink: 'Siųsti nuorodą',
  backToSignIn: 'Grįžti į prisijungimą',

  checkEmailTitle: 'Patikrink el. paštą',
  registeredLead: (email: string) =>
    `Išsiuntėme laišką adresu ${email}. Atidaryk jame esančią nuorodą: ji galioja 24 valandas.`,
  forgotSentLead: (email: string) =>
    `Jei adresas ${email} turi paskyrą, išsiuntėme jam nuorodą. Ji galioja 1 valandą.`,
  noEmail: 'Laiško nėra? Pažiūrėk šlamšto aplanke.',

  verifyTitle: 'Patvirtink el. paštą',
  verifyLead: 'Liko vienas žingsnis: patvirtink, kad šis el. pašto adresas yra tavo.',
  verify: 'Patvirtinti adresą',
  verified: 'Adresas patvirtintas. Dabar prisijunk.',
  verifyExpired:
    'Ši nuoroda nebegalioja arba jau panaudota. Jei adresas dar nepatvirtintas, registruokis iš naujo.',

  resetTitle: 'Nustatyk naują slaptažodį',
  savePassword: 'Išsaugoti slaptažodį',
  resetDone: 'Slaptažodis pakeistas. Prisijunk su naujuoju.',
  resetExpired: 'Ši nuoroda nebegalioja arba jau panaudota. Paprašyk naujos.',

  invalidEmail: 'Įvesk el. pašto adresą.',
  noPassword: 'Įvesk slaptažodį.',
  shortPassword: 'Slaptažodis turi būti bent 10 simbolių.',
  longPassword: 'Slaptažodis per ilgas: daugiausia 128 simboliai.',
  passwordsDiffer: 'Slaptažodžiai nesutampa.',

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
  invalid_credentials: 'Neteisingas el. paštas arba slaptažodis.',
  email_not_verified: 'El. paštas dar nepatvirtintas. Atidaryk nuorodą iš mūsų laiško.',
  banned: 'Ši paskyra užblokuota.',
  too_many_attempts: 'Per daug neteisingų bandymų. Pabandyk po 15 minučių.',
  rate_limited: 'Per daug užklausų iš tavo tinklo. Pabandyk vėliau.',
  email_not_allowed:
    'Registruotis galima tik su VU el. paštu (pvz., vardas.pavarde@mif.stud.vu.lt), be „+“ ženklo adrese.',
  mail_unavailable: 'Šiuo metu negalime išsiųsti laiško. Pabandyk po valandos.',
  busy: 'Serveris užimtas. Pabandyk dar kartą po akimirkos.',
  network: 'Nepavyko pasiekti serverio. Patikrink interneto ryšį.',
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
