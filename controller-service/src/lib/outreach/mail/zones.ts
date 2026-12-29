import { regionOf } from '../shops/regions'

// When it is working time where a business is. A state with two zones has the one most people there live in.

const ZONES: Record<string, Record<string, string>> = {
  US: {
    'America/New_York': 'CT DE DC FL GA KY ME MD MA NH NJ NY NC OH PA RI SC VT VA WV',
    'America/Detroit': 'MI',
    'America/Indiana/Indianapolis': 'IN',
    'America/Chicago': 'AL AR IL IA KS LA MN MS MO NE ND OK SD TN TX WI',
    'America/Denver': 'CO MT NM UT WY',
    'America/Boise': 'ID',
    'America/Phoenix': 'AZ',
    'America/Los_Angeles': 'CA NV OR WA',
    'America/Anchorage': 'AK',
    'Pacific/Honolulu': 'HI',
  },
  AU: {
    'Australia/Sydney': 'NSW ACT',
    'Australia/Melbourne': 'VIC',
    'Australia/Brisbane': 'QLD',
    'Australia/Adelaide': 'SA',
    'Australia/Darwin': 'NT',
    'Australia/Hobart': 'TAS',
    'Australia/Perth': 'WA',
  },
}

const BY_REGION = new Map(Object.entries(ZONES).flatMap(([country, zones]) => Object.entries(zones).flatMap(([zone, list]) => list.split(' ').map(s => [`${country}-${s}`, zone] as const))))

/** The zone of a state ("US-TX", or "TX" with its country); the country's first one when the state is not known. */
export function zoneOf(country: string, region?: string | null): string {
  const code = region?.trim().toUpperCase() ?? ''
  const known = regionOf(code) ? code : `${country}-${code}`
  return BY_REGION.get(known) ?? Object.keys(ZONES[country] ?? { UTC: '' })[0]
}

const FROM = 9
const TO = 17

/** Monday to Friday, 9:00 to 17:00 there. */
export function openNow(zone: string, now: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(now)
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? ''
  const hour = Number(part('hour'))
  return !['Sat', 'Sun'].includes(part('weekday')) && hour >= FROM && hour < TO
}
