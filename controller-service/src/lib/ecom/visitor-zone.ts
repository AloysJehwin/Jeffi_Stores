// Where an ecom visitor is, from the time zone their browser reports. Nothing in front of the ecom host sends a country
// header and Google crawls from the US, so the server always renders India's page; the client only adds to it once it
// knows the zone. An unknown zone counts as India. Client-safe: no server imports.

import { visitorGeo } from '@controller/lib/marketing/ecom-traffic/geo'

// India's zone names, current and old, from visitorGeo's table: the one the sign-up form's country guess reads.
const NO_EDGE = { get: () => null }
const isIndiaZone = (zone: string) => visitorGeo(NO_EDGE, zone).country === 'IN'
const PLACE = /^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Brazil|Canada|Chile|Europe|Indian|Mexico|Pacific|US)\/./

// The EEA (with the EU's outermost regions and Åland), the UK, Switzerland and Brazil, where the ecom host asks before
// it stores cookies. Each zone maps to its ISO country; ECOM_CONSENT_REGIONS (google-tag.ts) lists the same countries
// for Google's own default. Current IANA names plus the older ones some browsers still report.
export const CONSENT_ZONES: ReadonlyMap<string, string> = new Map(Object.entries({
  'Europe/Vienna': 'AT',
  'Europe/Brussels': 'BE',
  'Europe/Sofia': 'BG',
  'Europe/Zagreb': 'HR',
  'Asia/Nicosia': 'CY', 'Asia/Famagusta': 'CY', 'Europe/Nicosia': 'CY',
  'Europe/Prague': 'CZ',
  'Europe/Copenhagen': 'DK',
  'Europe/Tallinn': 'EE',
  'Europe/Helsinki': 'FI', 'Europe/Mariehamn': 'AX',
  'Europe/Paris': 'FR', 'America/Cayenne': 'GF', 'America/Guadeloupe': 'GP', 'America/Martinique': 'MQ',
  'America/Marigot': 'MF', 'Indian/Reunion': 'RE', 'Indian/Mayotte': 'YT',
  'Europe/Berlin': 'DE', 'Europe/Busingen': 'DE',
  'Europe/Athens': 'GR',
  'Europe/Budapest': 'HU',
  'Europe/Dublin': 'IE', Eire: 'IE',
  'Europe/Rome': 'IT',
  'Europe/Riga': 'LV',
  'Europe/Vilnius': 'LT',
  'Europe/Luxembourg': 'LU',
  'Europe/Malta': 'MT',
  'Europe/Amsterdam': 'NL',
  'Europe/Warsaw': 'PL', Poland: 'PL',
  'Europe/Lisbon': 'PT', 'Atlantic/Madeira': 'PT', 'Atlantic/Azores': 'PT', Portugal: 'PT',
  'Europe/Bucharest': 'RO',
  'Europe/Bratislava': 'SK',
  'Europe/Ljubljana': 'SI',
  'Europe/Madrid': 'ES', 'Africa/Ceuta': 'ES', 'Atlantic/Canary': 'ES',
  'Europe/Stockholm': 'SE',
  'Atlantic/Reykjavik': 'IS', Iceland: 'IS',
  'Europe/Vaduz': 'LI',
  'Europe/Oslo': 'NO',
  'Europe/London': 'GB', 'Europe/Belfast': 'GB', GB: 'GB', 'GB-Eire': 'GB',
  'Europe/Zurich': 'CH',
  'America/Sao_Paulo': 'BR', 'America/Noronha': 'BR', 'America/Belem': 'BR', 'America/Fortaleza': 'BR',
  'America/Recife': 'BR', 'America/Araguaina': 'BR', 'America/Maceio': 'BR', 'America/Bahia': 'BR',
  'America/Campo_Grande': 'BR', 'America/Cuiaba': 'BR', 'America/Santarem': 'BR', 'America/Porto_Velho': 'BR',
  'America/Boa_Vista': 'BR', 'America/Manaus': 'BR', 'America/Eirunepe': 'BR', 'America/Rio_Branco': 'BR',
  'America/Porto_Acre': 'BR', 'Brazil/Acre': 'BR', 'Brazil/DeNoronha': 'BR', 'Brazil/East': 'BR', 'Brazil/West': 'BR',
}))

/** The ISO country of a zone in the EEA, the UK, Switzerland or Brazil; null anywhere else. */
export function consentCountry(zone: string | null | undefined): string | null {
  return (zone && CONSENT_ZONES.get(zone)) || null
}

export const isConsentZone = (zone: string | null | undefined): boolean => consentCountry(zone) !== null

/** A zone of a real place outside India, which has one zone. Empty, UTC, Etc/* and unrecognised names read as India. */
export function isAbroadZone(zone: string | null | undefined): boolean {
  return !!zone && !isIndiaZone(zone) && (PLACE.test(zone) || CONSENT_ZONES.has(zone))
}

/** The browser's time zone, '' where it can't say. Client code reads it inside an effect: the server has none. */
export function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    return ''
  }
}
