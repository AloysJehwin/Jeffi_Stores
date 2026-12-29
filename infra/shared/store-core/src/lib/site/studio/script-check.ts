// Whether a text is written in the script of its site's language. Languages that share a script pass each other (English,
// Spanish, French; Hindi and Marathi): the script is what tells here, with no AI.

const SCRIPT: Record<string, string> = {
  hi: 'Devanagari', mr: 'Devanagari', bn: 'Bengali', gu: 'Gujarati', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', pa: 'Gurmukhi', or: 'Oriya', ar: 'Arabic',
}
const scriptRe = new Map<string, RegExp>()
const ownScript = (locale?: string | null): RegExp => {
  const s = SCRIPT[locale ?? ''] ?? 'Latin'
  if (!scriptRe.has(s)) scriptRe.set(s, new RegExp(`\\p{Script=${s}}`, 'u'))
  return scriptRe.get(s)!
}

/** A text with words in it: a letter and two characters at least. */
export const wordy = (s: string) => /\p{L}/u.test(s) && s.trim().length >= 2

/** Fewer than half its letters in the language's script (a brand or an English word in a Tamil sentence is fine); English when none is given. */
export function wrongScript(text: string | null | undefined, locale?: string | null): boolean {
  const letters = (text ?? '').match(/[\p{L}\p{M}]/gu) ?? []
  if (letters.length < 2) return false
  const own = ownScript(locale)
  return letters.filter(l => own.test(l)).length * 2 < letters.length
}
