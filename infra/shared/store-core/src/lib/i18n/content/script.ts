// Which script a translation must be written in. A model asked for Tamil can answer in Hindi; such a reply is never
// kept, whichever engine or memory it came from. Pure.
import type { Locale } from '@jeffi/i18n'

export const LOCALE_SCRIPT: Record<Locale, string> = {
  en: 'Latin',
  hi: 'Devanagari',
  mr: 'Devanagari',
  ta: 'Tamil',
  te: 'Telugu',
  kn: 'Kannada',
  ml: 'Malayalam',
  bn: 'Bengali',
  gu: 'Gujarati',
  es: 'Latin',
  pt: 'Latin',
  fr: 'Latin',
  de: 'Latin',
  id: 'Latin',
  ar: 'Arabic',
}

const SCRIPTS = [...new Set(Object.values(LOCALE_SCRIPT))]
// Tags and their attributes, and {placeholders}, are kept as written.
const KEPT = /<[^>]*>|\{[^{}]*\}/g
const WORD = /[\p{L}\p{M}]+/gu
const EDGES = /^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu

const letters = (script: string) => new RegExp(`\\p{Script=${script}}`, 'gu')
const outside = (script: string) =>
  new RegExp(`[^\\p{Script=Latin}\\p{Script=Common}\\p{Script=Inherited}\\p{Script=${script}}]`, 'u')

const count = (text: string, script: string) => text.match(letters(script))?.length ?? 0

function mainScript(text: string): string | null {
  let best: string | null = null
  let most = 0
  for (const script of SCRIPTS) {
    const n = count(text, script)
    if (n > most) {
      most = n
      best = script
    }
  }
  return best
}

const plain = (text: string) => text.replace(KEPT, ' ')
const normal = (text: string) => plain(text).replace(/\s+/g, ' ').trim().toLowerCase()

/** The language Latin letters are taken to be: the store's own when it writes in them (German, French...), else English. */
export function latinLocale(source?: Locale | null): Locale {
  return source && LOCALE_SCRIPT[source] === 'Latin' ? source : 'en'
}
const wordsOf = (texts: readonly string[]) => new Set(texts.flatMap(t => t.match(WORD) ?? []))

/** Whether the text has letters of a script that is neither the language's nor Latin, other than words to keep. */
export function hasForeignScript(source: string, out: string, locale: Locale, keep: readonly string[] = []): boolean {
  const foreign = outside(LOCALE_SCRIPT[locale])
  const kept = wordsOf(keep)
  const from = plain(source)
  const main = mainScript(from)
  const sourceWords = wordsOf([from])
  return (plain(out).match(WORD) ?? []).some(word => {
    if (!foreign.test(word) || kept.has(word)) return false
    // A name in a third script that the source carries is kept; the source's own words must be translated.
    return !(sourceWords.has(word) && !(main && count(word, main)))
  })
}

// Words that are expected to change: not codes (all capitals, or with digits) and not the names to keep.
function ordinaryWords(source: string, keep: readonly string[]): number {
  const kept = new Set([...wordsOf(keep)].map(w => w.toLowerCase()))
  return plain(source)
    .split(/\s+/)
    .map(w => w.replace(EDGES, ''))
    .filter(w => /^[\p{L}\p{M}]{2,}$/u.test(w) && !(w === w.toUpperCase() && w !== w.toLowerCase()) && !kept.has(w.toLowerCase())).length
}

/** Why a translation's script is wrong for the language, or null. `keep`: names that are never translated. `from`: the
 *  source's language; between two languages in Latin letters (German and English) the script tells nothing, so a reply
 *  that repeats its source is untranslated. */
export function scriptProblem(source: string, out: string, locale: Locale, keep: readonly string[] = [], from?: Locale | null): 'foreign' | 'untranslated' | null {
  if (hasForeignScript(source, out, locale, keep)) return 'foreign'
  const script = LOCALE_SCRIPT[locale]
  if (script !== 'Latin' && !count(plain(out), script) && ordinaryWords(source, keep) >= 3) return 'untranslated'
  if (from && from !== locale && script === 'Latin' && LOCALE_SCRIPT[from] === 'Latin' && normal(out) === normal(source) && ordinaryWords(source, keep) >= 3) return 'untranslated'
  return null
}
