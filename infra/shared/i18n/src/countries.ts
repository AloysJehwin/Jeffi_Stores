// Every ISO 3166-1 country with the defaults a store starts from. Data only: which countries may sign up is decided by the
// controller, not here.
export interface CountryInfo {
  code: string
  english: string
  currency: string
  /** IANA names, the first being the default. One per set of clock rules in use today (state capitals in Australia). */
  timeZones: string[]
  /** Digits without '+'. The North American plan shares '1'; Russia and Kazakhstan share '7'. */
  callingCode: string
  /** An EU member state. Outermost regions with a code of their own (GF, GP, MQ, RE, YT, MF) and AX are not flagged. */
  eu: boolean
  /** Month (1-12) the usual financial or tax year starts in. */
  fyStartMonth: number
}

// [English name, default currency, time zones, calling code]
type Row = readonly [string, string, readonly string[], string]

const ROWS: Record<string, Row> = {
  AD: ['Andorra', 'EUR', ['Europe/Andorra'], '376'],
  AE: ['United Arab Emirates', 'AED', ['Asia/Dubai'], '971'],
  AF: ['Afghanistan', 'AFN', ['Asia/Kabul'], '93'],
  AG: ['Antigua and Barbuda', 'XCD', ['America/Antigua'], '1'],
  AI: ['Anguilla', 'XCD', ['America/Anguilla'], '1'],
  AL: ['Albania', 'ALL', ['Europe/Tirane'], '355'],
  AM: ['Armenia', 'AMD', ['Asia/Yerevan'], '374'],
  AO: ['Angola', 'AOA', ['Africa/Luanda'], '244'],
  AQ: ['Antarctica', 'USD', ['Antarctica/McMurdo', 'Antarctica/Casey', 'Antarctica/Davis', 'Antarctica/DumontDUrville', 'Antarctica/Mawson', 'Antarctica/Palmer', 'Antarctica/Rothera', 'Antarctica/Syowa', 'Antarctica/Troll', 'Antarctica/Vostok'], '672'],
  AR: ['Argentina', 'ARS', ['America/Argentina/Buenos_Aires'], '54'],
  AS: ['American Samoa', 'USD', ['Pacific/Pago_Pago'], '1'],
  AT: ['Austria', 'EUR', ['Europe/Vienna'], '43'],
  AU: ['Australia', 'AUD', ['Australia/Sydney', 'Australia/Melbourne', 'Australia/Brisbane', 'Australia/Adelaide', 'Australia/Darwin', 'Australia/Perth', 'Australia/Hobart', 'Australia/Lord_Howe', 'Australia/Eucla'], '61'],
  AW: ['Aruba', 'AWG', ['America/Aruba'], '297'],
  AX: ['Åland Islands', 'EUR', ['Europe/Mariehamn'], '358'],
  AZ: ['Azerbaijan', 'AZN', ['Asia/Baku'], '994'],
  BA: ['Bosnia and Herzegovina', 'BAM', ['Europe/Sarajevo'], '387'],
  BB: ['Barbados', 'BBD', ['America/Barbados'], '1'],
  BD: ['Bangladesh', 'BDT', ['Asia/Dhaka'], '880'],
  BE: ['Belgium', 'EUR', ['Europe/Brussels'], '32'],
  BF: ['Burkina Faso', 'XOF', ['Africa/Ouagadougou'], '226'],
  BG: ['Bulgaria', 'EUR', ['Europe/Sofia'], '359'],
  BH: ['Bahrain', 'BHD', ['Asia/Bahrain'], '973'],
  BI: ['Burundi', 'BIF', ['Africa/Bujumbura'], '257'],
  BJ: ['Benin', 'XOF', ['Africa/Porto-Novo'], '229'],
  BL: ['Saint Barthélemy', 'EUR', ['America/St_Barthelemy'], '590'],
  BM: ['Bermuda', 'BMD', ['Atlantic/Bermuda'], '1'],
  BN: ['Brunei', 'BND', ['Asia/Brunei'], '673'],
  BO: ['Bolivia', 'BOB', ['America/La_Paz'], '591'],
  BQ: ['Caribbean Netherlands', 'USD', ['America/Kralendijk'], '599'],
  BR: ['Brazil', 'BRL', ['America/Sao_Paulo', 'America/Manaus', 'America/Rio_Branco', 'America/Noronha'], '55'],
  BS: ['Bahamas', 'BSD', ['America/Nassau'], '1'],
  BT: ['Bhutan', 'BTN', ['Asia/Thimphu'], '975'],
  BV: ['Bouvet Island', 'NOK', ['Europe/Oslo'], '47'],
  BW: ['Botswana', 'BWP', ['Africa/Gaborone'], '267'],
  BY: ['Belarus', 'BYN', ['Europe/Minsk'], '375'],
  BZ: ['Belize', 'BZD', ['America/Belize'], '501'],
  CA: ['Canada', 'CAD', ['America/Toronto', 'America/Vancouver', 'America/Edmonton', 'America/Winnipeg', 'America/Halifax', 'America/St_Johns', 'America/Regina', 'America/Whitehorse'], '1'],
  CC: ['Cocos (Keeling) Islands', 'AUD', ['Indian/Cocos'], '61'],
  CD: ['Democratic Republic of the Congo', 'CDF', ['Africa/Kinshasa', 'Africa/Lubumbashi'], '243'],
  CF: ['Central African Republic', 'XAF', ['Africa/Bangui'], '236'],
  CG: ['Republic of the Congo', 'XAF', ['Africa/Brazzaville'], '242'],
  CH: ['Switzerland', 'CHF', ['Europe/Zurich'], '41'],
  CI: ["Côte d'Ivoire", 'XOF', ['Africa/Abidjan'], '225'],
  CK: ['Cook Islands', 'NZD', ['Pacific/Rarotonga'], '682'],
  CL: ['Chile', 'CLP', ['America/Santiago', 'America/Punta_Arenas', 'Pacific/Easter'], '56'],
  CM: ['Cameroon', 'XAF', ['Africa/Douala'], '237'],
  CN: ['China', 'CNY', ['Asia/Shanghai', 'Asia/Urumqi'], '86'],
  CO: ['Colombia', 'COP', ['America/Bogota'], '57'],
  CR: ['Costa Rica', 'CRC', ['America/Costa_Rica'], '506'],
  CU: ['Cuba', 'CUP', ['America/Havana'], '53'],
  CV: ['Cabo Verde', 'CVE', ['Atlantic/Cape_Verde'], '238'],
  CW: ['Curaçao', 'XCG', ['America/Curacao'], '599'],
  CX: ['Christmas Island', 'AUD', ['Indian/Christmas'], '61'],
  CY: ['Cyprus', 'EUR', ['Asia/Nicosia'], '357'],
  CZ: ['Czechia', 'CZK', ['Europe/Prague'], '420'],
  DE: ['Germany', 'EUR', ['Europe/Berlin'], '49'],
  DJ: ['Djibouti', 'DJF', ['Africa/Djibouti'], '253'],
  DK: ['Denmark', 'DKK', ['Europe/Copenhagen'], '45'],
  DM: ['Dominica', 'XCD', ['America/Dominica'], '1'],
  DO: ['Dominican Republic', 'DOP', ['America/Santo_Domingo'], '1'],
  DZ: ['Algeria', 'DZD', ['Africa/Algiers'], '213'],
  EC: ['Ecuador', 'USD', ['America/Guayaquil', 'Pacific/Galapagos'], '593'],
  EE: ['Estonia', 'EUR', ['Europe/Tallinn'], '372'],
  EG: ['Egypt', 'EGP', ['Africa/Cairo'], '20'],
  EH: ['Western Sahara', 'MAD', ['Africa/El_Aaiun'], '212'],
  ER: ['Eritrea', 'ERN', ['Africa/Asmara'], '291'],
  ES: ['Spain', 'EUR', ['Europe/Madrid', 'Atlantic/Canary'], '34'],
  ET: ['Ethiopia', 'ETB', ['Africa/Addis_Ababa'], '251'],
  FI: ['Finland', 'EUR', ['Europe/Helsinki'], '358'],
  FJ: ['Fiji', 'FJD', ['Pacific/Fiji'], '679'],
  FK: ['Falkland Islands', 'FKP', ['Atlantic/Stanley'], '500'],
  FM: ['Micronesia', 'USD', ['Pacific/Pohnpei', 'Pacific/Chuuk'], '691'],
  FO: ['Faroe Islands', 'DKK', ['Atlantic/Faroe'], '298'],
  FR: ['France', 'EUR', ['Europe/Paris'], '33'],
  GA: ['Gabon', 'XAF', ['Africa/Libreville'], '241'],
  GB: ['United Kingdom', 'GBP', ['Europe/London'], '44'],
  GD: ['Grenada', 'XCD', ['America/Grenada'], '1'],
  GE: ['Georgia', 'GEL', ['Asia/Tbilisi'], '995'],
  GF: ['French Guiana', 'EUR', ['America/Cayenne'], '594'],
  GG: ['Guernsey', 'GBP', ['Europe/Guernsey'], '44'],
  GH: ['Ghana', 'GHS', ['Africa/Accra'], '233'],
  GI: ['Gibraltar', 'GIP', ['Europe/Gibraltar'], '350'],
  GL: ['Greenland', 'DKK', ['America/Nuuk', 'America/Danmarkshavn', 'America/Scoresbysund', 'America/Thule'], '299'],
  GM: ['Gambia', 'GMD', ['Africa/Banjul'], '220'],
  GN: ['Guinea', 'GNF', ['Africa/Conakry'], '224'],
  GP: ['Guadeloupe', 'EUR', ['America/Guadeloupe'], '590'],
  GQ: ['Equatorial Guinea', 'XAF', ['Africa/Malabo'], '240'],
  GR: ['Greece', 'EUR', ['Europe/Athens'], '30'],
  GS: ['South Georgia and the South Sandwich Islands', 'GBP', ['Atlantic/South_Georgia'], '500'],
  GT: ['Guatemala', 'GTQ', ['America/Guatemala'], '502'],
  GU: ['Guam', 'USD', ['Pacific/Guam'], '1'],
  GW: ['Guinea-Bissau', 'XOF', ['Africa/Bissau'], '245'],
  GY: ['Guyana', 'GYD', ['America/Guyana'], '592'],
  HK: ['Hong Kong', 'HKD', ['Asia/Hong_Kong'], '852'],
  HM: ['Heard Island and McDonald Islands', 'AUD', ['Indian/Kerguelen'], '672'],
  HN: ['Honduras', 'HNL', ['America/Tegucigalpa'], '504'],
  HR: ['Croatia', 'EUR', ['Europe/Zagreb'], '385'],
  HT: ['Haiti', 'HTG', ['America/Port-au-Prince'], '509'],
  HU: ['Hungary', 'HUF', ['Europe/Budapest'], '36'],
  ID: ['Indonesia', 'IDR', ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'], '62'],
  IE: ['Ireland', 'EUR', ['Europe/Dublin'], '353'],
  IL: ['Israel', 'ILS', ['Asia/Jerusalem'], '972'],
  IM: ['Isle of Man', 'GBP', ['Europe/Isle_of_Man'], '44'],
  IN: ['India', 'INR', ['Asia/Kolkata'], '91'],
  IO: ['British Indian Ocean Territory', 'USD', ['Indian/Chagos'], '246'],
  IQ: ['Iraq', 'IQD', ['Asia/Baghdad'], '964'],
  IR: ['Iran', 'IRR', ['Asia/Tehran'], '98'],
  IS: ['Iceland', 'ISK', ['Atlantic/Reykjavik'], '354'],
  IT: ['Italy', 'EUR', ['Europe/Rome'], '39'],
  JE: ['Jersey', 'GBP', ['Europe/Jersey'], '44'],
  JM: ['Jamaica', 'JMD', ['America/Jamaica'], '1'],
  JO: ['Jordan', 'JOD', ['Asia/Amman'], '962'],
  JP: ['Japan', 'JPY', ['Asia/Tokyo'], '81'],
  KE: ['Kenya', 'KES', ['Africa/Nairobi'], '254'],
  KG: ['Kyrgyzstan', 'KGS', ['Asia/Bishkek'], '996'],
  KH: ['Cambodia', 'KHR', ['Asia/Phnom_Penh'], '855'],
  KI: ['Kiribati', 'AUD', ['Pacific/Tarawa', 'Pacific/Kanton', 'Pacific/Kiritimati'], '686'],
  KM: ['Comoros', 'KMF', ['Indian/Comoro'], '269'],
  KN: ['Saint Kitts and Nevis', 'XCD', ['America/St_Kitts'], '1'],
  KP: ['North Korea', 'KPW', ['Asia/Pyongyang'], '850'],
  KR: ['South Korea', 'KRW', ['Asia/Seoul'], '82'],
  KW: ['Kuwait', 'KWD', ['Asia/Kuwait'], '965'],
  KY: ['Cayman Islands', 'KYD', ['America/Cayman'], '1'],
  KZ: ['Kazakhstan', 'KZT', ['Asia/Almaty'], '7'],
  LA: ['Laos', 'LAK', ['Asia/Vientiane'], '856'],
  LB: ['Lebanon', 'LBP', ['Asia/Beirut'], '961'],
  LC: ['Saint Lucia', 'XCD', ['America/St_Lucia'], '1'],
  LI: ['Liechtenstein', 'CHF', ['Europe/Vaduz'], '423'],
  LK: ['Sri Lanka', 'LKR', ['Asia/Colombo'], '94'],
  LR: ['Liberia', 'LRD', ['Africa/Monrovia'], '231'],
  LS: ['Lesotho', 'LSL', ['Africa/Maseru'], '266'],
  LT: ['Lithuania', 'EUR', ['Europe/Vilnius'], '370'],
  LU: ['Luxembourg', 'EUR', ['Europe/Luxembourg'], '352'],
  LV: ['Latvia', 'EUR', ['Europe/Riga'], '371'],
  LY: ['Libya', 'LYD', ['Africa/Tripoli'], '218'],
  MA: ['Morocco', 'MAD', ['Africa/Casablanca'], '212'],
  MC: ['Monaco', 'EUR', ['Europe/Monaco'], '377'],
  MD: ['Moldova', 'MDL', ['Europe/Chisinau'], '373'],
  ME: ['Montenegro', 'EUR', ['Europe/Podgorica'], '382'],
  MF: ['Saint Martin', 'EUR', ['America/Marigot'], '590'],
  MG: ['Madagascar', 'MGA', ['Indian/Antananarivo'], '261'],
  MH: ['Marshall Islands', 'USD', ['Pacific/Majuro'], '692'],
  MK: ['North Macedonia', 'MKD', ['Europe/Skopje'], '389'],
  ML: ['Mali', 'XOF', ['Africa/Bamako'], '223'],
  MM: ['Myanmar', 'MMK', ['Asia/Yangon'], '95'],
  MN: ['Mongolia', 'MNT', ['Asia/Ulaanbaatar', 'Asia/Hovd'], '976'],
  MO: ['Macao', 'MOP', ['Asia/Macau'], '853'],
  MP: ['Northern Mariana Islands', 'USD', ['Pacific/Saipan'], '1'],
  MQ: ['Martinique', 'EUR', ['America/Martinique'], '596'],
  MR: ['Mauritania', 'MRU', ['Africa/Nouakchott'], '222'],
  MS: ['Montserrat', 'XCD', ['America/Montserrat'], '1'],
  MT: ['Malta', 'EUR', ['Europe/Malta'], '356'],
  MU: ['Mauritius', 'MUR', ['Indian/Mauritius'], '230'],
  MV: ['Maldives', 'MVR', ['Indian/Maldives'], '960'],
  MW: ['Malawi', 'MWK', ['Africa/Blantyre'], '265'],
  MX: ['Mexico', 'MXN', ['America/Mexico_City', 'America/Cancun', 'America/Mazatlan', 'America/Tijuana', 'America/Matamoros', 'America/Ciudad_Juarez'], '52'],
  MY: ['Malaysia', 'MYR', ['Asia/Kuala_Lumpur'], '60'],
  MZ: ['Mozambique', 'MZN', ['Africa/Maputo'], '258'],
  NA: ['Namibia', 'NAD', ['Africa/Windhoek'], '264'],
  NC: ['New Caledonia', 'XPF', ['Pacific/Noumea'], '687'],
  NE: ['Niger', 'XOF', ['Africa/Niamey'], '227'],
  NF: ['Norfolk Island', 'AUD', ['Pacific/Norfolk'], '672'],
  NG: ['Nigeria', 'NGN', ['Africa/Lagos'], '234'],
  NI: ['Nicaragua', 'NIO', ['America/Managua'], '505'],
  NL: ['Netherlands', 'EUR', ['Europe/Amsterdam'], '31'],
  NO: ['Norway', 'NOK', ['Europe/Oslo'], '47'],
  NP: ['Nepal', 'NPR', ['Asia/Kathmandu'], '977'],
  NR: ['Nauru', 'AUD', ['Pacific/Nauru'], '674'],
  NU: ['Niue', 'NZD', ['Pacific/Niue'], '683'],
  NZ: ['New Zealand', 'NZD', ['Pacific/Auckland', 'Pacific/Chatham'], '64'],
  OM: ['Oman', 'OMR', ['Asia/Muscat'], '968'],
  PA: ['Panama', 'USD', ['America/Panama'], '507'],
  PE: ['Peru', 'PEN', ['America/Lima'], '51'],
  PF: ['French Polynesia', 'XPF', ['Pacific/Tahiti', 'Pacific/Marquesas', 'Pacific/Gambier'], '689'],
  PG: ['Papua New Guinea', 'PGK', ['Pacific/Port_Moresby', 'Pacific/Bougainville'], '675'],
  PH: ['Philippines', 'PHP', ['Asia/Manila'], '63'],
  PK: ['Pakistan', 'PKR', ['Asia/Karachi'], '92'],
  PL: ['Poland', 'PLN', ['Europe/Warsaw'], '48'],
  PM: ['Saint Pierre and Miquelon', 'EUR', ['America/Miquelon'], '508'],
  PN: ['Pitcairn Islands', 'NZD', ['Pacific/Pitcairn'], '64'],
  PR: ['Puerto Rico', 'USD', ['America/Puerto_Rico'], '1'],
  PS: ['Palestine', 'ILS', ['Asia/Hebron', 'Asia/Gaza'], '970'],
  PT: ['Portugal', 'EUR', ['Europe/Lisbon', 'Atlantic/Azores'], '351'],
  PW: ['Palau', 'USD', ['Pacific/Palau'], '680'],
  PY: ['Paraguay', 'PYG', ['America/Asuncion'], '595'],
  QA: ['Qatar', 'QAR', ['Asia/Qatar'], '974'],
  RE: ['Réunion', 'EUR', ['Indian/Reunion'], '262'],
  RO: ['Romania', 'RON', ['Europe/Bucharest'], '40'],
  RS: ['Serbia', 'RSD', ['Europe/Belgrade'], '381'],
  RU: ['Russia', 'RUB', ['Europe/Moscow', 'Europe/Kaliningrad', 'Europe/Samara', 'Asia/Yekaterinburg', 'Asia/Omsk', 'Asia/Novosibirsk', 'Asia/Irkutsk', 'Asia/Yakutsk', 'Asia/Vladivostok', 'Asia/Magadan', 'Asia/Kamchatka'], '7'],
  RW: ['Rwanda', 'RWF', ['Africa/Kigali'], '250'],
  SA: ['Saudi Arabia', 'SAR', ['Asia/Riyadh'], '966'],
  SB: ['Solomon Islands', 'SBD', ['Pacific/Guadalcanal'], '677'],
  SC: ['Seychelles', 'SCR', ['Indian/Mahe'], '248'],
  SD: ['Sudan', 'SDG', ['Africa/Khartoum'], '249'],
  SE: ['Sweden', 'SEK', ['Europe/Stockholm'], '46'],
  SG: ['Singapore', 'SGD', ['Asia/Singapore'], '65'],
  SH: ['Saint Helena', 'SHP', ['Atlantic/St_Helena'], '290'],
  SI: ['Slovenia', 'EUR', ['Europe/Ljubljana'], '386'],
  SJ: ['Svalbard and Jan Mayen', 'NOK', ['Arctic/Longyearbyen'], '47'],
  SK: ['Slovakia', 'EUR', ['Europe/Bratislava'], '421'],
  SL: ['Sierra Leone', 'SLE', ['Africa/Freetown'], '232'],
  SM: ['San Marino', 'EUR', ['Europe/San_Marino'], '378'],
  SN: ['Senegal', 'XOF', ['Africa/Dakar'], '221'],
  SO: ['Somalia', 'SOS', ['Africa/Mogadishu'], '252'],
  SR: ['Suriname', 'SRD', ['America/Paramaribo'], '597'],
  SS: ['South Sudan', 'SSP', ['Africa/Juba'], '211'],
  ST: ['São Tomé and Príncipe', 'STN', ['Africa/Sao_Tome'], '239'],
  SV: ['El Salvador', 'USD', ['America/El_Salvador'], '503'],
  SX: ['Sint Maarten', 'XCG', ['America/Lower_Princes'], '1'],
  SY: ['Syria', 'SYP', ['Asia/Damascus'], '963'],
  SZ: ['Eswatini', 'SZL', ['Africa/Mbabane'], '268'],
  TC: ['Turks and Caicos Islands', 'USD', ['America/Grand_Turk'], '1'],
  TD: ['Chad', 'XAF', ['Africa/Ndjamena'], '235'],
  TF: ['French Southern Territories', 'EUR', ['Indian/Kerguelen'], '262'],
  TG: ['Togo', 'XOF', ['Africa/Lome'], '228'],
  TH: ['Thailand', 'THB', ['Asia/Bangkok'], '66'],
  TJ: ['Tajikistan', 'TJS', ['Asia/Dushanbe'], '992'],
  TK: ['Tokelau', 'NZD', ['Pacific/Fakaofo'], '690'],
  TL: ['Timor-Leste', 'USD', ['Asia/Dili'], '670'],
  TM: ['Turkmenistan', 'TMT', ['Asia/Ashgabat'], '993'],
  TN: ['Tunisia', 'TND', ['Africa/Tunis'], '216'],
  TO: ['Tonga', 'TOP', ['Pacific/Tongatapu'], '676'],
  TR: ['Türkiye', 'TRY', ['Europe/Istanbul'], '90'],
  TT: ['Trinidad and Tobago', 'TTD', ['America/Port_of_Spain'], '1'],
  TV: ['Tuvalu', 'AUD', ['Pacific/Funafuti'], '688'],
  TW: ['Taiwan', 'TWD', ['Asia/Taipei'], '886'],
  TZ: ['Tanzania', 'TZS', ['Africa/Dar_es_Salaam'], '255'],
  UA: ['Ukraine', 'UAH', ['Europe/Kyiv'], '380'],
  UG: ['Uganda', 'UGX', ['Africa/Kampala'], '256'],
  UM: ['U.S. Outlying Islands', 'USD', ['Pacific/Midway', 'Pacific/Wake'], '1'],
  US: ['United States', 'USD', ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'America/Adak', 'Pacific/Honolulu'], '1'],
  UY: ['Uruguay', 'UYU', ['America/Montevideo'], '598'],
  UZ: ['Uzbekistan', 'UZS', ['Asia/Tashkent'], '998'],
  VA: ['Vatican City', 'EUR', ['Europe/Vatican'], '39'],
  VC: ['Saint Vincent and the Grenadines', 'XCD', ['America/St_Vincent'], '1'],
  VE: ['Venezuela', 'VES', ['America/Caracas'], '58'],
  VG: ['British Virgin Islands', 'USD', ['America/Tortola'], '1'],
  VI: ['U.S. Virgin Islands', 'USD', ['America/St_Thomas'], '1'],
  VN: ['Vietnam', 'VND', ['Asia/Ho_Chi_Minh'], '84'],
  VU: ['Vanuatu', 'VUV', ['Pacific/Efate'], '678'],
  WF: ['Wallis and Futuna', 'XPF', ['Pacific/Wallis'], '681'],
  WS: ['Samoa', 'WST', ['Pacific/Apia'], '685'],
  YE: ['Yemen', 'YER', ['Asia/Aden'], '967'],
  YT: ['Mayotte', 'EUR', ['Indian/Mayotte'], '262'],
  ZA: ['South Africa', 'ZAR', ['Africa/Johannesburg'], '27'],
  ZM: ['Zambia', 'ZMW', ['Africa/Lusaka'], '260'],
  ZW: ['Zimbabwe', 'USD', ['Africa/Harare'], '263'],
}

const EU = new Set([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU',
  'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
])

// Countries whose usual financial or tax year does not start in January. Owners can change it.
const FY_START: Record<string, number> = {
  IN: 4, GB: 4, IM: 4, HK: 4, JP: 4, LK: 4, NZ: 4, ZA: 3,
  AU: 7, CC: 7, CX: 7, NF: 7, BD: 7, PK: 7,
}

// Where a week doesn't start on Monday, by CLDR's week data (all of Europe is on Monday here, Portugal and Malta too). Written
// out: browsers know Intl's weekInfo by different names or not at all.
const SUNDAY_FIRST = `AG AS BD BR BS BT BW BZ CA CO DM DO ET GT GU HK HN ID IL IN JM JP KE KH KR LA MH MM MO MX MZ NI NP PA PE PH PK
  PR PY SA SG SV TH TT TW UM US VE VI WS YE ZA ZW`
const SATURDAY_FIRST = 'AF BH DJ DZ EG IQ IR JO KW LY OM QA SD SY'
const WEEK_START: Record<string, number> = {
  ...Object.fromEntries(SUNDAY_FIRST.split(/\s+/).map(c => [c, 0])),
  ...Object.fromEntries(SATURDAY_FIRST.split(' ').map(c => [c, 6])),
  MV: 5,
}
const DAYS = [0, 1, 2, 3, 4, 5, 6]
const WEEKS: readonly (readonly number[])[] = DAYS.map(first => DAYS.map(i => (first + i) % 7))

/** The weekdays in the order a country's calendars show them, 0 being Sunday as in getDay(): Monday first in most of the
 *  world, Sunday first in India and while no country is known. The same array each time, so it can stand in a dependency list. */
export const calendarWeek = (country: string | null | undefined): readonly number[] => WEEKS[country ? (WEEK_START[country] ?? 1) : 0]

// Frozen all the way down: a caller sorting timeZones in place would otherwise change every store's default zone.
export const COUNTRIES: Readonly<Record<string, CountryInfo>> = /*#__PURE__*/ Object.freeze(Object.fromEntries(
  Object.entries(ROWS).map(([code, [english, currency, timeZones, callingCode]]): [string, CountryInfo] => [code, Object.freeze({
    code, english, currency, timeZones: Object.freeze([...timeZones]) as string[], callingCode, eu: EU.has(code), fyStartMonth: FY_START[code] ?? 1,
  })]),
))

/** Upper-case ISO code only ('IN'); anything else is null. */
export function countryInfo(code: string | null | undefined): CountryInfo | null {
  return code && Object.prototype.hasOwnProperty.call(COUNTRIES, code) ? COUNTRIES[code] : null
}

/** Short names in common use that are not ISO codes. */
export const COUNTRY_ALIASES: Readonly<Record<string, string>> = { UK: 'GB', USA: 'US', UAE: 'AE' }

/** What a country is also looked for by, whatever the page's language: 'GB United Kingdom UK'. */
export function countryWords(code: string): string {
  const aliases = Object.keys(COUNTRY_ALIASES).filter(a => COUNTRY_ALIASES[a] === code)
  return [code, countryInfo(code)?.english, ...aliases].filter(Boolean).join(' ')
}

/** A country as somebody reading `locale` names it (Deutschland): its English name in English and where no other is known,
 *  the code itself for an unknown one. */
export function countryName(code: string, locale = 'en'): string {
  if (locale !== 'en') {
    try {
      const name = new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' }).of(code)
      if (name) return name
    } catch {
      // An older browser without the names, or no country code.
    }
  }
  return countryInfo(code)?.english ?? code
}
