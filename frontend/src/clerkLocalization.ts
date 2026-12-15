import type { LocalizationResource } from '@clerk/vue/types';

// Lithuanian for Clerk's components (sign-in, waitlist, user menu and profile): Clerk ships no
// lt-LT. Only what this app's Clerk instance shows is translated (email with a password or a
// code, passkeys, sign-up through the waitlist); a missing key falls back to Clerk's English.
// Same tone as texts.ts: "tu". The emails are Clerk's templates, edited in the Clerk Dashboard.
export const ltLT: LocalizationResource = {
  locale: 'lt-LT',
  backButton: 'Atgal',
  badge__banned: 'Užblokuota',
  badge__default: 'Numatytasis',
  badge__primary: 'Pagrindinis',
  badge__thisDevice: 'Šis įrenginys',
  badge__unverified: 'Nepatvirtintas',
  badge__userDevice: 'Naudotojo įrenginys',
  badge__you: 'Tu',
  dividerText: 'arba',
  footerActionLink__useAnotherMethod: 'Naudoti kitą būdą',
  footerPageLink__help: 'Pagalba',
  footerPageLink__privacy: 'Privatumas',
  footerPageLink__terms: 'Sąlygos',
  formButtonPrimary: 'Tęsti',
  formButtonPrimary__verify: 'Patvirtinti',
  formFieldAction__forgotPassword: 'Pamiršai slaptažodį?',
  formFieldAction__hidePassword: 'Slėpti slaptažodį',
  formFieldAction__showPassword: 'Rodyti slaptažodį',
  formFieldError__matchingPasswords: 'Slaptažodžiai sutampa.',
  formFieldError__notMatchingPasswords: 'Slaptažodžiai nesutampa.',
  formFieldError__verificationLinkExpired:
    'Patvirtinimo nuoroda nebegalioja. Paprašyk naujos nuorodos.',
  formFieldHintText__optional: 'Neprivaloma',
  formFieldInputPlaceholder__confirmDeletionUserAccount: 'Ištrinti paskyrą',
  formFieldInputPlaceholder__emailAddress: 'Įvesk el. pašto adresą',
  formFieldInputPlaceholder__emailAddresses: 'vardas@vu.lt, vardas2@vu.lt',
  formFieldInputPlaceholder__password: 'Įvesk slaptažodį',
  formFieldInputPlaceholder__signUpPassword: 'Sukurk slaptažodį',
  formFieldInput__emailAddress_format: 'Pavyzdys: vardas@vu.lt',
  formFieldLabel__confirmDeletion: 'Patvirtinimas',
  formFieldLabel__confirmPassword: 'Pakartok slaptažodį',
  formFieldLabel__currentPassword: 'Dabartinis slaptažodis',
  formFieldLabel__emailAddress: 'El. pašto adresas',
  formFieldLabel__emailAddresses: 'El. pašto adresai',
  formFieldLabel__newPassword: 'Naujas slaptažodis',
  formFieldLabel__passkeyName: 'Prieigos rakto pavadinimas',
  formFieldLabel__password: 'Slaptažodis',
  formFieldLabel__signOutOfOtherSessions: 'Atsijungti visuose kituose įrenginiuose',
  identityPreviewEditButton__emailAddress: 'Keisti el. pašto adresą',
  identityPreviewEditButton__identifier: 'Keisti',
  lastAuthenticationStrategy: 'Naudota paskutinį kartą',
  maintenanceMode:
    'Šiuo metu vyksta techniniai darbai. Tai neturėtų užtrukti ilgiau nei kelias minutes.',
  signInEnterPasswordTitle: 'Įvesk slaptažodį',
  actionBlocked: {
    subtitle: 'Saugumo sumetimais šios užklausos įvykdyti nepavyko.',
    title: 'Nepavyko įvykdyti užklausos',
    traceIdLabel: 'Nuoroda',
  },
  dates: {
    lastDay: "Vakar {{ date | timeString('lt-LT') }}",
    next6Days: "{{ date | weekday('lt-LT','long') }} {{ date | timeString('lt-LT') }}",
    nextDay: "Rytoj {{ date | timeString('lt-LT') }}",
    numeric: "{{ date | numeric('lt-LT') }}",
    previous6Days: "Praėjusį {{ date | weekday('lt-LT','long') }} {{ date | timeString('lt-LT') }}",
    sameDay: "Šiandien {{ date | timeString('lt-LT') }}",
  },
  taskResetPassword: {
    formButtonPrimary: 'Atkurti slaptažodį',
    signOut: {
      actionLink: 'Atsijungti',
      actionText: 'Prisijungęs kaip {{identifier}}',
    },
    subtitle: 'Prieš tęsiant tavo paskyrai reikia naujo slaptažodžio',
    title: 'Atkurk slaptažodį',
  },
  waitlist: {
    start: {
      actionLink: 'Prisijungti',
      actionText: 'Jau turi prieigą?',
      formButton: 'Užsirašyti',
      subtitle: 'Įvesk el. pašto adresą ir pranešime, kai tau atsiras vieta',
      title: 'Užsirašyk į laukimo sąrašą',
    },
    success: {
      message: 'Netrukus būsi nukreiptas...',
      subtitle: 'Parašysime, kai tau atsiras vieta',
      title: 'Ačiū, kad užsirašei į laukimo sąrašą!',
    },
  },
  userButton: {
    action__addAccount: 'Pridėti paskyrą',
    action__closeUserMenu: 'Uždaryti naudotojo meniu',
    action__manageAccount: 'Tvarkyti paskyrą',
    action__openUserMenu: 'Atidaryti naudotojo meniu',
    action__signOut: 'Atsijungti',
    action__signOutAll: 'Atsijungti iš visų paskyrų',
    label__accountActions: 'Paskyros veiksmai',
    label__activeSessions: 'Aktyvios sesijos',
    label__userButtonPopover: 'Paskyros skydelis',
  },
  reverification: {
    alternativeMethods: {
      actionLink: 'Gauti pagalbos',
      actionText: 'Neturi nė vieno iš jų?',
      blockButton__backupCode: 'Naudoti atsarginį kodą',
      blockButton__emailCode: 'Siųsti kodą į {{identifier}}',
      blockButton__passkey: 'Naudoti prieigos raktą',
      blockButton__password: 'Tęsti su slaptažodžiu',
      blockButton__phoneCode: 'Siųsti SMS kodą į {{identifier}}',
      blockButton__totp: 'Naudoti autentifikavimo programėlę',
      getHelp: {
        blockButton__emailSupport: 'Rašyti pagalbai',
        content:
          'Jei nepavyksta patvirtinti paskyros, parašyk mums ir padėsime kuo greičiau atgauti prieigą.',
        title: 'Gauti pagalbos',
      },
      subtitle: 'Kyla problemų? Patvirtinti gali bet kuriuo iš šių būdų.',
      title: 'Naudoti kitą būdą',
    },
    backupCodeMfa: {
      subtitle: 'Įvesk atsarginį kodą, gautą įjungiant dviejų žingsnių patvirtinimą',
      title: 'Įvesk atsarginį kodą',
    },
    emailCode: {
      formTitle: 'Patvirtinimo kodas',
      resendButton: 'Negavai kodo? Siųsti dar kartą',
      subtitle: 'Norėdamas tęsti, įvesk į el. paštą atsiųstą kodą',
      title: 'Reikia patvirtinimo',
    },
    noAvailableMethods: {
      message: 'Patvirtinti negalima: nesukonfigūruotas joks tinkamas būdas',
      subtitle: 'Įvyko klaida',
      title: 'Nepavyko patvirtinti paskyros',
    },
    passkey: {
      blockButton__passkey: 'Naudoti prieigos raktą',
      subtitle:
        'Prieigos raktas patvirtina, kad tai tu. Įrenginys gali paprašyti piršto atspaudo, veido ar ekrano užrakto.',
      title: 'Naudok prieigos raktą',
    },
    passkeyMfa: {
      blockButton__passkey: 'Naudoti prieigos raktą',
      subtitle:
        'Prieigos raktas patvirtina, kad tai tu. Įrenginys gali paprašyti piršto atspaudo, veido ar ekrano užrakto.',
      title: 'Reikia patvirtinimo',
    },
    password: {
      actionLink: 'Naudoti kitą būdą',
      subtitle: 'Norėdamas tęsti, įvesk dabartinį slaptažodį',
      title: 'Reikia patvirtinimo',
    },
    passwordCompromised: {
      subtitle__saveNewPassword:
        'Dabartinio slaptažodžio naudoti nebegalima. Patvirtink, kad tai tu, ir išsaugok naują slaptažodį.',
      title: 'Slaptažodis nebesaugus',
    },
    passwordPwned: {
      subtitle__saveNewPassword:
        'Tavo dabartinis slaptažodis rastas nutekėjusiuose duomenyse. Patvirtink, kad tai tu, ir išsaugok naują slaptažodį.',
      title: 'Slaptažodis nebesaugus',
    },
    resetPassword: {
      formButtonPrimary: 'Tęsti',
      title: 'Nustatyk naują slaptažodį',
    },
    resetPasswordAlternativeMethods: {
      blockButton__resetPassword: 'Atkurti slaptažodį',
      label__alternativeMethods: 'Arba patvirtink kitu būdu',
    },
    resetPasswordCode: {
      formTitle: 'Slaptažodžio atkūrimo kodas',
      resendButton: 'Negavai kodo? Siųsti dar kartą',
      subtitle__saveNewPassword_email:
        'Įvesk į el. paštą atsiųstą kodą, kad išsaugotum naują slaptažodį',
      title__saveNewPassword_email: 'Patikrink el. paštą',
    },
    totpMfa: {
      formTitle: 'Patvirtinimo kodas',
      subtitle: 'Norėdamas tęsti, įvesk autentifikavimo programėlės sugeneruotą kodą',
      title: 'Reikia patvirtinimo',
    },
  },
  unstable__errors: {
    action_blocked:
      'Šio veiksmo atlikti nepavyko. Bandyk vėliau arba, jei kartojasi, susisiek su pagalba.',
    avatar_file_size_exceeded: 'Failas didesnis nei 10 MB. Pasirink mažesnį failą.',
    avatar_file_type_invalid: 'Toks failo tipas nepalaikomas. Įkelk JPG, PNG, GIF arba WEBP.',
    captcha_unavailable:
      'Nepavyko patikrinti, kad nesi robotas. Atnaujink puslapį ir bandyk dar kartą arba susisiek su pagalba.',
    form_new_password_matches_current: 'Naujas slaptažodis negali sutapti su dabartiniu.',
    form_password_length_too_short: 'Slaptažodis per trumpas: reikia bent 8 simbolių.',
    form_password_matches_identifier:
      'Slaptažodis negali sutapti su el. pašto adresu. Saugumo sumetimais pasirink kitą.',
    form_password_not_strong_enough: 'Slaptažodis nepakankamai stiprus.',
    form_password_pwned:
      'Šis slaptažodis rastas nutekėjusiuose duomenyse ir negali būti naudojamas. Pasirink kitą.',
    form_password_pwned__sign_in:
      'Šis slaptažodis rastas nutekėjusiuose duomenyse ir negali būti naudojamas. Atkurk slaptažodį.',
    form_password_untrusted__sign_in:
      'Tavo slaptažodis gali būti nebesaugus. Prisijunk kitu būdu, o prisijungus reikės atkurti slaptažodį.',
    passkey_already_exists: 'Šiame įrenginyje prieigos raktas jau užregistruotas.',
    passkey_not_supported: 'Šis įrenginys nepalaiko prieigos raktų.',
    passkey_pa_not_supported:
      'Registracijai reikia įrenginio autentifikatoriaus, bet šis įrenginys jo nepalaiko.',
    passkey_registration_cancelled: 'Prieigos rakto registracija atšaukta arba baigėsi laikas.',
    passkey_retrieval_cancelled: 'Prieigos rakto patvirtinimas atšauktas arba baigėsi laikas.',
    passwordComplexity: {
      maximumLength: 'mažiau nei {{length}} simbolių',
      minimumLength: 'bent {{length}} simbolių',
      requireLowercase: 'mažąją raidę',
      requireNumbers: 'skaitmenį',
      requireSpecialCharacter: 'specialųjį simbolį',
      requireUppercase: 'didžiąją raidę',
      sentencePrefix: 'Slaptažodyje turi būti',
    },
    password_confirmation_attempt_remaining: 'Neteisingas slaptažodis. Liko 1 bandymas.',
    password_confirmation_attempts_remaining:
      'Neteisingas slaptažodis. Liko bandymų: {{remainingAttempts}}.',
    password_confirmation_session_ended:
      'Sesija baigta, nes viršytas slaptažodžio bandymų skaičius. Paskyra užrakinta: susisiek su pagalba.',
    protect_check_execution_failed: 'Patikrinimas nebaigtas. Bandyk dar kartą.',
    protect_check_invalid_script:
      'Nepavyko įkelti patikrinimo. Jei kartojasi, susisiek su pagalba.',
    protect_check_invalid_sdk_url: 'Nepavyko pradėti patikrinimo. Susisiek su pagalba.',
    protect_check_required:
      'Šiam prisijungimui reikia papildomo patikrinimo, kurio čia parodyti negalima. Bandyk dar kartą arba prisijunk kitu būdu.',
    protect_check_script_load_failed:
      'Nepavyko įkelti patikrinimo: gali būti tinklo problema. Bandyk dar kartą arba susisiek su pagalba.',
    protect_check_timed_out: 'Patikrinimas laiku nebaigtas. Bandyk dar kartą.',
    protect_check_unsupported_environment:
      'Šioje aplinkoje patikrinimas nepalaikomas. Tęsk įprastoje naršyklėje arba susisiek su pagalba.',
    signup_rate_limit_exceeded: 'Per daug užklausų. Šiek tiek palauk ir bandyk dar kartą.',
    something_went_wrong: 'Kažkas nepavyko. Bandyk dar kartą.',
    ticket_expired_code: 'Ši nuoroda nebegalioja. Pradėk iš naujo arba paprašyk naujos nuorodos.',
    ticket_invalid_code:
      'Ši nuoroda nebegalioja arba jau panaudota. Pradėk iš naujo arba paprašyk naujos nuorodos.',
    too_many_requests: 'Per daug užklausų. Šiek tiek palauk ir bandyk dar kartą.',
    too_many_unverified_identifications:
      'Šioje paskyroje per daug nepatvirtintų adresų. Pašalink nereikalingą nepatvirtintą el. pašto adresą arba palauk kelias minutes ir bandyk dar kartą.',
    zxcvbn: {
      couldBeStronger: 'Slaptažodis tinka, bet galėtų būti stipresnis. Pridėk daugiau simbolių.',
      goodPassword: 'Slaptažodis atitinka visus reikalavimus.',
      notEnough: 'Slaptažodis nepakankamai stiprus.',
      suggestions: {
        allUppercase: 'Rašyk kai kurias, bet ne visas raides didžiosiomis.',
        anotherWord: 'Pridėk daugiau retesnių žodžių.',
        associatedYears: 'Venk su tavimi susijusių metų.',
        capitalization: 'Didžiąja rašyk ne tik pirmą raidę.',
        dates: 'Venk su tavimi susijusių datų ir metų.',
        l33t: "Venk nuspėjamų pakeitimų, pvz., '@' vietoj 'a'.",
        longerKeyboardPattern: 'Naudok ilgesnius klaviatūros raštus ir kelis kartus keisk kryptį.',
        noNeed: 'Stiprų slaptažodį galima sukurti ir be simbolių, skaičių ar didžiųjų raidžių.',
        pwned: 'Jei šį slaptažodį naudoji kitur, pakeisk jį.',
        recentYears: 'Venk pastarųjų metų.',
        repeated: 'Venk pasikartojančių žodžių ir simbolių.',
        reverseWords: 'Venk atvirkščiai parašytų įprastų žodžių.',
        sequences: 'Venk įprastų simbolių sekų.',
        useWords: 'Naudok kelis žodžius, bet venk įprastų frazių.',
      },
      warnings: {
        common: 'Tai dažnai naudojamas slaptažodis.',
        commonNames: 'Įprastus vardus ir pavardes lengva atspėti.',
        dates: 'Datas lengva atspėti.',
        extendedRepeat: 'Pasikartojančius raštus, pvz., „abcabcabc“, lengva atspėti.',
        keyPattern: 'Trumpus klaviatūros raštus lengva atspėti.',
        namesByThemselves: 'Pavienius vardus ar pavardes lengva atspėti.',
        pwned: 'Tavo slaptažodis paviešintas per duomenų nutekėjimą internete.',
        recentYears: 'Pastaruosius metus lengva atspėti.',
        sequences: 'Įprastas simbolių sekas, pvz., „abc“, lengva atspėti.',
        similarToCommon: 'Jis panašus į dažnai naudojamą slaptažodį.',
        simpleRepeat: 'Pasikartojančius simbolius, pvz., „aaa“, lengva atspėti.',
        straightRow: 'Klaviatūros klavišų eiles lengva atspėti.',
        topHundred: 'Tai labai dažnai naudojamas slaptažodis.',
        topTen: 'Tai vienas dažniausiai naudojamų slaptažodžių.',
        userInputs: 'Neturėtų būti asmeninių ar su puslapiu susijusių duomenų.',
        wordByItself: 'Pavienius žodžius lengva atspėti.',
      },
    },
  },
  signIn: {
    alternativeMethods: {
      actionLink: 'Gauti pagalbos',
      actionText: 'Neturi nė vieno iš jų?',
      blockButton__backupCode: 'Naudoti atsarginį kodą',
      blockButton__emailCode: 'Siųsti kodą į {{identifier}}',
      blockButton__emailLink: 'Siųsti nuorodą į {{identifier}}',
      blockButton__passkey: 'Prisijungti su prieigos raktu',
      blockButton__password: 'Prisijungti su slaptažodžiu',
      blockButton__phoneCode: 'Siųsti SMS kodą į {{identifier}}',
      blockButton__totp: 'Naudoti autentifikavimo programėlę',
      getHelp: {
        blockButton__emailSupport: 'Rašyti pagalbai',
        content:
          'Jei nepavyksta prisijungti, parašyk mums ir padėsime kuo greičiau atgauti prieigą.',
        title: 'Gauti pagalbos',
      },
      subtitle: 'Kyla problemų? Prisijungti gali bet kuriuo iš šių būdų.',
      title: 'Naudoti kitą būdą',
    },
    emailCode: {
      formTitle: 'Patvirtinimo kodas',
      resendButton: 'Negavai kodo? Siųsti dar kartą',
      subtitle: 'kad patektum į {{applicationName}}',
      title: 'Patikrink el. paštą',
    },
    emailCodeMfa: {
      formTitle: 'Patikrink el. paštą',
      resendButton: 'Negavai kodo? Siųsti dar kartą',
      subtitle: 'kad patektum į {{applicationName}}',
      title: 'Patikrink el. paštą',
    },
    forgotPassword: {
      formTitle: 'Slaptažodžio atkūrimo kodas',
      resendButton: 'Negavai kodo? Siųsti dar kartą',
      subtitle: 'kad atkurtum slaptažodį',
      subtitle_email: 'Pirmiausia įvesk į el. paštą atsiųstą kodą',
      title: 'Atkurti slaptažodį',
    },
    forgotPasswordAlternativeMethods: {
      blockButton__resetPassword: 'Atkurti slaptažodį',
      label__alternativeMethods: 'Arba prisijunk kitu būdu',
      title: 'Pamiršai slaptažodį?',
    },
    newDeviceVerificationNotice:
      'Jungiesi iš naujo įrenginio. Prašome patvirtinimo, kad paskyra liktų saugi.',
    noAvailableMethods: {
      message: 'Prisijungti negalima: nėra jokio galimo būdo.',
      subtitle: 'Įvyko klaida',
      title: 'Nepavyko prisijungti',
    },
    passkey: {
      subtitle:
        'Prieigos raktas patvirtina, kad tai tu. Įrenginys gali paprašyti piršto atspaudo, veido ar ekrano užrakto.',
      title: 'Naudok prieigos raktą',
    },
    password: {
      actionLink: 'Naudoti kitą būdą',
      subtitle: 'Įvesk savo paskyros slaptažodį',
      title: 'Įvesk slaptažodį',
    },
    passwordCompromised: {
      title: 'Slaptažodis nebesaugus',
    },
    passwordPwned: {
      title: 'Slaptažodis nebesaugus',
    },
    passwordUntrusted: {
      title: 'Slaptažodžiu nepasitikima',
    },
    protectCheck: {
      loading: 'Įkeliama…',
      retryButton: 'Bandyti dar kartą',
      subtitle: 'Palauk, tikriname užklausą.',
      title: 'Tikriname užklausą',
    },
    resetPassword: {
      formButtonPrimary: 'Atkurti slaptažodį',
      requiredMessage: 'Saugumo sumetimais reikia atkurti slaptažodį.',
      successMessage: 'Slaptažodis pakeistas. Jungiame tave, palauk akimirką.',
      title: 'Nustatyk naują slaptažodį',
    },
    start: {
      actionLink: 'Registruotis',
      actionLink__join_waitlist: 'Užsirašyti į laukimo sąrašą',
      actionLink__use_email: 'Naudoti el. paštą',
      actionLink__use_passkey: 'Naudoti prieigos raktą',
      actionText: 'Neturi paskyros?',
      actionText__join_waitlist: 'Dar neturi prieigos?',
      subtitle: 'Sveikas sugrįžęs! Prisijunk, kad tęstum',
      title: 'Prisijunk prie {{applicationName}}',
      titleCombined: 'Tęsti į {{applicationName}}',
    },
  },
  signUp: {
    continue: {
      actionLink: 'Prisijungti',
      actionText: 'Jau turi paskyrą?',
      subtitle: 'Užpildyk likusius laukus, kad tęstum.',
      title: 'Užpildyk trūkstamus laukus',
    },
    // The checkbox of consent to the rules and the privacy policy (Clerk Dashboard → Compliance
    // → Legal, FR-26); the links are its addresses there
    legalConsent: {
      checkbox: {
        label__onlyPrivacyPolicy:
          'Sutinku su {{ privacyPolicyLink || link("privatumo politika") }}',
        label__onlyTermsOfService:
          'Sutinku su {{ termsOfServiceLink || link("naudojimosi taisyklėmis") }}',
        label__termsOfServiceAndPrivacyPolicy:
          'Sutinku su {{ termsOfServiceLink || link("naudojimosi taisyklėmis") }} ir {{ privacyPolicyLink || link("privatumo politika") }}',
      },
      continue: {
        subtitle: 'Perskaityk ir sutik su sąlygomis, kad tęstum',
        title: 'Sutikimas su sąlygomis',
      },
    },
    emailCode: {
      formSubtitle: 'Įvesk į el. paštą atsiųstą patvirtinimo kodą',
      formTitle: 'Patvirtinimo kodas',
      resendButton: 'Negavai kodo? Siųsti dar kartą',
      subtitle: 'Įvesk į el. paštą atsiųstą patvirtinimo kodą',
      title: 'Patvirtink el. paštą',
    },
    protectCheck: {
      loading: 'Įkeliama…',
      retryButton: 'Bandyti dar kartą',
      subtitle: 'Palauk, tikriname užklausą.',
      title: 'Tikriname užklausą',
    },
    restrictedAccess: {
      actionLink: 'Prisijungti',
      actionText: 'Jau turi paskyrą?',
      blockButton__emailSupport: 'Rašyti pagalbai',
      blockButton__joinWaitlist: 'Užsirašyti į laukimo sąrašą',
      subtitle:
        'Registracija šiuo metu išjungta. Jei manai, kad turėtum turėti prieigą, susisiek su pagalba.',
      subtitleWaitlist:
        'Registracija šiuo metu išjungta. Užsirašyk į laukimo sąrašą ir pranešime, kai atsiras vieta.',
      title: 'Prieiga ribota',
    },
    start: {
      actionLink: 'Prisijungti',
      actionText: 'Jau turi paskyrą?',
      subtitle: 'Sveikas! Užpildyk laukus, kad pradėtum.',
      subtitleCombined: 'Sveikas! Užpildyk laukus, kad pradėtum.',
      title: 'Susikurk paskyrą',
      titleCombined: 'Susikurk paskyrą',
    },
  },
  userProfile: {
    navbar: {
      account: 'Profilis',
      description: 'Tvarkyk savo paskyros duomenis.',
      security: 'Saugumas',
      title: 'Paskyra',
    },
    start: {
      activeDevicesSection: {
        destructiveAction: 'Atsijungti įrenginyje',
        title: 'Aktyvūs įrenginiai',
      },
      dangerSection: {
        deleteAccountButton: 'Ištrinti paskyrą',
        title: 'Ištrinti paskyrą',
      },
      emailAddressesSection: {
        destructiveAction: 'Pašalinti adresą',
        detailsAction__nonPrimary: 'Nustatyti pagrindiniu',
        detailsAction__primary: 'Užbaigti patvirtinimą',
        detailsAction__unverified: 'Patvirtinti',
        primaryButton: 'Pridėti el. pašto adresą',
        title: 'El. pašto adresai',
      },
      headerTitle__account: 'Profilio duomenys',
      headerTitle__security: 'Saugumas',
      passkeysSection: {
        menuAction__destructive: 'Pašalinti',
        menuAction__rename: 'Pervadinti',
        primaryButton: 'Pridėti prieigos raktą',
        title: 'Prieigos raktai',
      },
      passwordSection: {
        primaryButton__setPassword: 'Nustatyti slaptažodį',
        primaryButton__updatePassword: 'Keisti slaptažodį',
        title: 'Slaptažodis',
      },
      profileSection: {
        primaryButton: 'Keisti profilį',
        title: 'Profilis',
      },
    },
    profilePage: {
      fileDropAreaHint: 'Rekomenduojamas santykis 1:1, iki 10 MB.',
      imageFormDestructiveActionSubtitle: 'Pašalinti',
      imageFormSubtitle: 'Įkelti',
      imageFormTitle: 'Profilio nuotrauka',
      successMessage: 'Profilis atnaujintas.',
      title: 'Keisti profilį',
    },
    emailAddressPage: {
      emailCode: {
        formHint: 'Į šį adresą bus išsiųstas laiškas su patvirtinimo kodu.',
        formSubtitle: 'Įvesk į {{identifier}} atsiųstą patvirtinimo kodą',
        formTitle: 'Patvirtinimo kodas',
        resendButton: 'Negavai kodo? Siųsti dar kartą',
        successMessage: 'Adresas {{identifier}} pridėtas prie paskyros.',
      },
      formHint: 'Prieš pridedant prie paskyros šį adresą reikės patvirtinti.',
      removeResource: {
        messageLine1: '{{identifier}} bus pašalintas iš šios paskyros.',
        messageLine2: 'Su šiuo adresu nebegalėsi prisijungti.',
        successMessage: '{{emailAddress}} pašalintas iš paskyros.',
        title: 'Pašalinti el. pašto adresą',
      },
      title: 'Pridėti el. pašto adresą',
      verifyTitle: 'Patvirtinti el. pašto adresą',
    },
    passwordPage: {
      checkboxInfoText__signOutOfOtherSessions:
        'Rekomenduojame atsijungti visuose kituose įrenginiuose, kuriuose galėjo būti naudotas senas slaptažodis.',
      successMessage__set: 'Slaptažodis nustatytas.',
      successMessage__signOutOfOtherSessions: 'Visi kiti įrenginiai atjungti.',
      successMessage__update: 'Slaptažodis pakeistas.',
      title__set: 'Nustatyti slaptažodį',
      title__update: 'Keisti slaptažodį',
    },
    passkeyScreen: {
      removeResource: {
        messageLine1: '{{name}} bus pašalintas iš šios paskyros.',
        title: 'Pašalinti prieigos raktą',
      },
      subtitle__rename: 'Pakeisk prieigos rakto pavadinimą, kad lengviau jį atpažintum.',
      title__rename: 'Pervadinti prieigos raktą',
    },
    deletePage: {
      actionDescription: 'Norėdamas tęsti, žemiau įrašyk „Ištrinti paskyrą“.',
      confirm: 'Ištrinti paskyrą',
      messageLine1: 'Ar tikrai nori ištrinti paskyrą? Tavo padėti pikseliai lieka drobėje.',
      messageLine2: 'Šis veiksmas negrįžtamas.',
      title: 'Ištrinti paskyrą',
    },
    formButtonPrimary__add: 'Pridėti',
    formButtonPrimary__continue: 'Tęsti',
    formButtonPrimary__finish: 'Baigti',
    formButtonPrimary__remove: 'Pašalinti',
    formButtonPrimary__save: 'Išsaugoti',
    formButtonReset: 'Atšaukti',
    mobileButton__menu: 'Meniu',
  },
};
