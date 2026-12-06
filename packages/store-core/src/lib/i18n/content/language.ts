// The language a customer wrote in, from its script. Pure; used for per-row-language entities (reviews).
import type { Locale } from '@jeffi/i18n'

const SCRIPTS: [RegExp, Locale][] = [
  [/[஀-௿]/g, 'ta'],
  [/[ఀ-౿]/g, 'te'],
  [/[ಀ-೿]/g, 'kn'],
  [/[ഀ-ൿ]/g, 'ml'],
  [/[ঀ-৿]/g, 'bn'],
  [/[઀-૿]/g, 'gu'],
  [/[ऀ-ॿ]/g, 'hi'],
  [/[A-Za-z]/g, 'en'],
]

/**
 * The dominant script's language, or null for text with no letters. Devanagari reads as Marathi only when the store
 * offers Marathi and not Hindi; Latin script (Hinglish included) reads as English.
 */
export function detectScriptLocale(text: string, enabled: readonly Locale[] = []): Locale | null {
  let best: Locale | null = null
  let most = 0
  for (const [re, locale] of SCRIPTS) {
    const n = text.match(re)?.length ?? 0
    if (n > most) {
      most = n
      best = locale
    }
  }
  if (best === 'hi' && enabled.includes('mr') && !enabled.includes('hi')) return 'mr'
  return best
}
