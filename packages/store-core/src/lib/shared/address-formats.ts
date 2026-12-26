// Address rules per country: the fields a form shows and in what order, which are required, the region list and the
// postcode pattern (tested on the trimmed, upper-cased value). Countries not listed get the generic format.
// India's PIN rule and state list stay where they already live (zIndianPin, gst.ts, the PIN lookup), so its row lists
// fields only. Client-safe: no zod and no server imports, so forms and routes read the same table.

import { COUNTRIES, DEFAULT_LOCALE, countryInfo, formatList } from '@jeffi/i18n'

export interface AddressFormat {
  country: string
  fields: ('line1' | 'line2' | 'city' | 'region' | 'postcode')[]
  required: string[]
  regionLabel: 'state' | 'province' | 'county' | 'emirate' | 'region' | 'prefecture'
  regions?: { code: string; name: string }[]
  postcode?: { pattern: string; example: string }
}

export type AddressField = AddressFormat['fields'][number]
type RegionLabel = AddressFormat['regionLabel']

const list = (...fields: AddressField[]) => Object.freeze(fields) as AddressField[]

const STREET = list('line1', 'line2', 'city', 'region', 'postcode')
const POSTCODE_CITY = list('line1', 'line2', 'postcode', 'city')
const POSTCODE_CITY_REGION = list('line1', 'line2', 'postcode', 'city', 'region')
const CITY_POSTCODE = list('line1', 'line2', 'city', 'postcode')
const CITY_REGION = list('line1', 'line2', 'city', 'region')
const ALL_BUT_LINE2 = list('line1', 'city', 'region', 'postcode')
const LINE_POSTCODE_CITY = list('line1', 'postcode', 'city')
const LINE_CITY = list('line1', 'city')

// 'CODE Name|CODE Name': one string per list keeps the table short.
function regionList(entries: string): { code: string; name: string }[] {
  return entries.split('|').map(entry => {
    const space = entry.indexOf(' ')
    return Object.freeze({ code: entry.slice(0, space), name: entry.slice(space + 1) })
  })
}

function row(country: string, fields: AddressField[], required: AddressField[], regionLabel: RegionLabel, postcode?: [string, string], regions?: string): AddressFormat {
  const format: AddressFormat = { country, fields, required, regionLabel }
  if (regions) format.regions = Object.freeze(regionList(regions)) as AddressFormat['regions']
  if (postcode) format.postcode = Object.freeze({ pattern: postcode[0], example: postcode[1] })
  return Object.freeze(format)
}

// Most of Europe: street, then postcode and city; no region on the envelope.
const europe = (country: string, regionLabel: RegionLabel, pattern: string, example: string) =>
  row(country, POSTCODE_CITY, LINE_POSTCODE_CITY, regionLabel, [pattern, example])

const US_STATES =
  'AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|' +
  'FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|' +
  'MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|' +
  'NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|' +
  'PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|' +
  'WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming|AS American Samoa|GU Guam|MP Northern Mariana Islands|' +
  'PR Puerto Rico|VI U.S. Virgin Islands|AA Armed Forces Americas|AE Armed Forces Europe|AP Armed Forces Pacific'

const CA_PROVINCES =
  'AB Alberta|BC British Columbia|MB Manitoba|NB New Brunswick|NL Newfoundland and Labrador|NS Nova Scotia|' +
  'NT Northwest Territories|NU Nunavut|ON Ontario|PE Prince Edward Island|QC Quebec|SK Saskatchewan|YT Yukon'

const AU_STATES =
  'ACT Australian Capital Territory|NSW New South Wales|NT Northern Territory|QLD Queensland|SA South Australia|' +
  'TAS Tasmania|VIC Victoria|WA Western Australia'

const AE_EMIRATES = 'AZ Abu Dhabi|AJ Ajman|DU Dubai|FU Fujairah|RK Ras Al Khaimah|SH Sharjah|UQ Umm Al Quwain'

const JP_PREFECTURES =
  '01 Hokkaido|02 Aomori|03 Iwate|04 Miyagi|05 Akita|06 Yamagata|07 Fukushima|08 Ibaraki|09 Tochigi|10 Gunma|11 Saitama|' +
  '12 Chiba|13 Tokyo|14 Kanagawa|15 Niigata|16 Toyama|17 Ishikawa|18 Fukui|19 Yamanashi|20 Nagano|21 Gifu|22 Shizuoka|' +
  '23 Aichi|24 Mie|25 Shiga|26 Kyoto|27 Osaka|28 Hyogo|29 Nara|30 Wakayama|31 Tottori|32 Shimane|33 Okayama|34 Hiroshima|' +
  '35 Yamaguchi|36 Tokushima|37 Kagawa|38 Ehime|39 Kochi|40 Fukuoka|41 Saga|42 Nagasaki|43 Kumamoto|44 Oita|45 Miyazaki|' +
  '46 Kagoshima|47 Okinawa'

const MY_STATES =
  '01 Johor|02 Kedah|03 Kelantan|04 Melaka|05 Negeri Sembilan|06 Pahang|07 Pulau Pinang|08 Perak|09 Perlis|10 Selangor|' +
  '11 Terengganu|12 Sabah|13 Sarawak|14 Kuala Lumpur|15 Labuan|16 Putrajaya'

const ZA_PROVINCES =
  'EC Eastern Cape|FS Free State|GP Gauteng|KZN KwaZulu-Natal|LP Limpopo|MP Mpumalanga|NC Northern Cape|NW North West|WC Western Cape'

const HK_REGIONS = 'HK Hong Kong Island|KL Kowloon|NT New Territories'

const FORMATS: Readonly<Record<string, AddressFormat>> = Object.freeze(Object.fromEntries([
  europe('AT', 'state', '^\\d{4}$', '1010'),
  europe('BE', 'province', '^\\d{4}$', '1000'),
  europe('BG', 'region', '^\\d{4}$', '1000'),
  europe('HR', 'county', '^\\d{5}$', '10000'),
  europe('CY', 'region', '^\\d{4}$', '1010'),
  europe('CZ', 'region', '^\\d{3} ?\\d{2}$', '110 00'),
  europe('DK', 'region', '^\\d{4}$', '1050'),
  europe('EE', 'county', '^\\d{5}$', '10111'),
  europe('FI', 'region', '^\\d{5}$', '00100'),
  europe('FR', 'region', '^\\d{5}$', '75001'),
  europe('DE', 'state', '^\\d{5}$', '10115'),
  europe('GR', 'region', '^\\d{3} ?\\d{2}$', '105 57'),
  europe('HU', 'county', '^\\d{4}$', '1011'),
  row('IE', STREET, LINE_CITY, 'county', ['^(?:[AC-FHKNPRTV-Y]\\d{2}|D6W) ?[0-9AC-FHKNPRTV-Y]{4}$', 'D02 X285']),
  row('IT', POSTCODE_CITY_REGION, LINE_POSTCODE_CITY, 'province', ['^\\d{5}$', '00184']),
  europe('LV', 'region', '^(?:LV-?)?\\d{4}$', 'LV-1050'),
  europe('LT', 'region', '^(?:LT-?)?\\d{5}$', 'LT-01103'),
  europe('LU', 'region', '^(?:L-?)?\\d{4}$', 'L-1111'),
  row('MT', CITY_POSTCODE, list('line1', 'city', 'postcode'), 'region', ['^[A-Z]{3} ?\\d{2,4}$', 'VLT 1117']),
  europe('NL', 'province', '^[1-9]\\d{3} ?[A-Z]{2}$', '1012 AB'),
  europe('PL', 'region', '^\\d{2}-?\\d{3}$', '00-950'),
  europe('PT', 'region', '^\\d{4}[- ]?\\d{3}$', '1000-001'),
  row('RO', POSTCODE_CITY_REGION, LINE_POSTCODE_CITY, 'county', ['^\\d{6}$', '010011']),
  europe('SK', 'region', '^\\d{3} ?\\d{2}$', '811 01'),
  europe('SI', 'region', '^(?:SI-?)?\\d{4}$', '1000'),
  row('ES', POSTCODE_CITY_REGION, LINE_POSTCODE_CITY, 'province', ['^\\d{5}$', '28013']),
  europe('SE', 'county', '^\\d{3} ?\\d{2}$', '111 22'),
  row('GB', CITY_POSTCODE, list('line1', 'city', 'postcode'), 'county', ['^(?:GIR ?0AA|[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2})$', 'SW1A 1AA']),
  europe('CH', 'region', '^\\d{4}$', '8001'),
  europe('NO', 'county', '^\\d{4}$', '0150'),
  row('US', STREET, ALL_BUT_LINE2, 'state', ['^\\d{5}(?:-\\d{4})?$', '10001'], US_STATES),
  row('CA', STREET, ALL_BUT_LINE2, 'province', ['^[ABCEGHJ-NPRSTVXY]\\d[ABCEGHJ-NPRSTV-Z] ?\\d[ABCEGHJ-NPRSTV-Z]\\d$', 'K1A 0B1'], CA_PROVINCES),
  row('AU', STREET, ALL_BUT_LINE2, 'state', ['^\\d{4}$', '2000'], AU_STATES),
  row('NZ', CITY_POSTCODE, list('line1', 'city', 'postcode'), 'region', ['^\\d{4}$', '6011']),
  row('AE', CITY_REGION, list('line1', 'city', 'region'), 'emirate', undefined, AE_EMIRATES),
  row('SA', CITY_POSTCODE, LINE_CITY, 'province', ['^\\d{5}(?:-\\d{4})?$', '11564']),
  row('QA', list('line1', 'line2', 'city'), LINE_CITY, 'region'),
  row('KW', CITY_POSTCODE, LINE_CITY, 'region', ['^\\d{5}$', '13001']),
  row('BH', CITY_POSTCODE, LINE_CITY, 'region', ['^\\d{3,4}$', '317']),
  row('OM', CITY_POSTCODE, LINE_CITY, 'region', ['^\\d{3}$', '100']),
  // A city-state: no city field; zAddress stores the country name as the city.
  row('SG', list('line1', 'line2', 'postcode'), list('line1', 'postcode'), 'region', ['^\\d{6}$', '018956']),
  row('MY', POSTCODE_CITY_REGION, list('line1', 'postcode', 'city', 'region'), 'state', ['^\\d{5}$', '50050'], MY_STATES),
  row('HK', CITY_REGION, list('line1', 'region'), 'region', undefined, HK_REGIONS),
  row('JP', list('postcode', 'region', 'city', 'line1', 'line2'), ALL_BUT_LINE2, 'prefecture', ['^\\d{3}-?\\d{4}$', '100-0001'], JP_PREFECTURES),
  row('ZA', STREET, ALL_BUT_LINE2, 'province', ['^\\d{4}$', '0001'], ZA_PROVINCES),
  row('KE', CITY_POSTCODE, LINE_CITY, 'county', ['^\\d{5}$', '00100']),
  row('NG', STREET, list('line1', 'city', 'region'), 'state', ['^\\d{6}$', '100001']),
  row('LK', CITY_POSTCODE, LINE_CITY, 'province', ['^\\d{5}$', '00100']),
  // India: PIN rule in zIndianPin, states from the PIN lookup and gst.ts.
  row('IN', STREET, ALL_BUT_LINE2, 'state'),
].map((format): [string, AddressFormat] => [format.country, format])))

// Anywhere else: city required, region and a loose postcode optional.
const GENERIC = row('', STREET, LINE_CITY, 'region', ['^[A-Z0-9][A-Z0-9 -]{0,8}[A-Z0-9]$', ''])

/** Whether the country's addresses name a state (province, county…); most of Europe writes the town only. */
export function addressHasRegion(country: string): boolean {
  return addressFormat(country).fields.includes('region')
}

/** The format for a country code or English name; countries not in the table get the generic format. */
export function addressFormat(country: string): AddressFormat {
  const code = countryCodeFor(country)
  return (code && FORMATS[code]) || { ...GENERIC, country: code ?? '' }
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
const ALIASES: Record<string, string> = { UK: 'GB', USA: 'US', UAE: 'AE' }
let byName: Map<string, string> | null = null

/** ISO code for a code or English name ('de', 'Germany', 'UK' give DE, DE, GB); null when unknown. */
export function countryCodeFor(value: string | null | undefined): string | null {
  const v = typeof value === 'string' ? value.trim() : ''
  if (!v) return null
  const upper = v.toUpperCase()
  if (countryInfo(upper)) return upper
  if (Object.prototype.hasOwnProperty.call(ALIASES, upper)) return ALIASES[upper]
  if (!byName) byName = new Map(Object.values(COUNTRIES).map((c): [string, string] => [fold(c.english), c.code]))
  return byName.get(fold(v)) ?? null
}

/** A two-letter ISO code in any case ('de'); names and aliases are not codes. */
export function isCountryCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z]{2}$/.test(value.trim()) && countryInfo(value.trim().toUpperCase()) !== null
}

/** Country of an address body: a valid country_code, else the country text, else the fallback (old rows read IN). */
export function addressCountryCode(body: unknown, fallback = 'IN'): string {
  const { country_code, country } = (body && typeof body === 'object' ? body : {}) as { country_code?: unknown; country?: unknown }
  if (isCountryCode(country_code)) return country_code.trim().toUpperCase()
  return (typeof country === 'string' ? countryCodeFor(country) : null) ?? fallback
}

/** Display text stored with a code: the caller's own text when it names the same country, else the English name. */
export function countryNameFor(code: string, current?: string | null): string {
  if (current && countryCodeFor(current) === code) return current
  return countryInfo(code)?.english ?? code
}

/** The country as somebody reading `locale` names it ("Deutschland"). English keeps the address's own text, as countryNameFor does. */
export function countryNameIn(locale: string, code: string, current?: string | null): string {
  if (locale !== DEFAULT_LOCALE) {
    try {
      const name = new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' }).of(code)
      if (name) return name
    } catch {
      // An older browser without the names.
    }
  }
  return countryNameFor(code, current)
}

/** "Germany and Austria" in the reader's language. Server text only: a browser may name a country differently. */
export function countryNames(codes: readonly string[], locale: string): string {
  const names = new Intl.DisplayNames([locale, 'en'], { type: 'region' })
  return formatList(codes.map(c => names.of(c) ?? c), locale)
}

/** The listed region a code or name points to ('ca' or 'California' give California), or null. */
export function regionOf(format: AddressFormat, value: string | null | undefined): { code: string; name: string } | null {
  const v = fold(value ?? '')
  if (!v || !format.regions) return null
  return format.regions.find(r => r.code.toLowerCase() === v || fold(r.name) === v) ?? null
}

const compiled = new Map<string, RegExp>()

/** True when the value fits the country's postcode pattern, and wherever the format has none. */
export function postcodeMatches(format: AddressFormat, value: string): boolean {
  if (!format.postcode) return true
  let re = compiled.get(format.postcode.pattern)
  if (!re) compiled.set(format.postcode.pattern, (re = new RegExp(format.postcode.pattern)))
  return re.test(value.trim().toUpperCase())
}

export type PostcodeLabel = 'zip' | 'postal' | 'postcode' | 'eircode'

/** The word a form uses for the postcode. */
export function postcodeLabel(country: string): PostcodeLabel {
  const code = countryCodeFor(country)
  if (code === 'US') return 'zip'
  if (code === 'IE') return 'eircode'
  return code === 'GB' || code === 'AU' || code === 'NZ' ? 'postcode' : 'postal'
}

// Countries that write the house number after the street name.
const NUMBER_LAST = new Set(['AT', 'BE', 'BG', 'CH', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'GR', 'HR', 'HU', 'IT', 'LT', 'LV', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'])

/** First address line from a place lookup's street number and route, in the country's order. */
export function streetLine(country: string, number: string, route: string): string {
  return (NUMBER_LAST.has(country) ? [route, number] : [number, route]).filter(Boolean).join(' ')
}

/** Region text from a place lookup: the listed name where the country has a list, '' where it has no region field. */
export function regionFromPlace(format: AddressFormat, shortName: string, longName: string): string {
  if (!format.fields.includes('region')) return ''
  if (!format.regions) return longName
  return (regionOf(format, shortName) ?? regionOf(format, longName))?.name ?? ''
}
