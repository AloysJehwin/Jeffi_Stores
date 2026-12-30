// The language a customer wrote in, from its script. Pure; used for per-row-language entities (reviews).
import type { Locale } from '@jeffi/i18n'
import { latinLocale } from './script'

const SCRIPTS: [RegExp, Locale][] = [
  [/[஀-௿]/g, 'ta'],
  [/[ఀ-౿]/g, 'te'],
  [/[ಀ-೿]/g, 'kn'],
  [/[ഀ-ൿ]/g, 'ml'],
  [/[ঀ-৿]/g, 'bn'],
  [/[઀-૿]/g, 'gu'],
  [/[ऀ-ॿ]/g, 'hi'],
  [/[؀-ۿ]/g, 'ar'],
  [/[A-Za-z]/g, 'en'],
]

/**
 * The dominant script's language, or null for text with no letters. Devanagari reads as Marathi only when the store
 * offers Marathi and not Hindi. Latin script reads as `source`, the store's language, when that writes in Latin letters
 * (German, French...), else as English (Hinglish included). Arabic letters count only for a store with Arabic.
 */
export function detectScriptLocale(text: string, enabled: readonly Locale[] = [], source?: Locale | null): Locale | null {
  let best: Locale | null = null
  let most = 0
  const arabic = source === 'ar' || enabled.includes('ar')
  for (const [re, script] of SCRIPTS) {
    if (script === 'ar' && !arabic) continue
    const locale = script === 'en' ? latinLocale(source) : script
    const n = text.match(re)?.length ?? 0
    if (n > most) {
      most = n
      best = locale
    }
  }
  if (best === 'hi' && enabled.includes('mr') && !enabled.includes('hi')) return 'mr'
  return best
}
