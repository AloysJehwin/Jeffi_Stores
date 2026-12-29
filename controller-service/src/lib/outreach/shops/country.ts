import { COUNTRIES } from '@jeffi/i18n'

const BY_NAME = new Map(Object.values(COUNTRIES).map(c => [c.english.toLowerCase(), c.code]))
const SHORT: Record<string, string> = { usa: 'US', uk: 'GB', uae: 'AE' }

/** "US" for "us", "USA" and "United States": people type all three. What nobody knows stays as it is. Client-safe. */
export function countryCode(raw: string): string {
  const s = raw.trim()
  return SHORT[s.toLowerCase()] ?? BY_NAME.get(s.toLowerCase()) ?? s.toUpperCase()
}
