import { SUPPORTED_STORE_CURRENCIES } from '@jeffi/i18n'

// Amounts in a store's own currency, for the price guard outside India: sign or code before or after the number, and
// either number style ("€1,299.00", "1.299,00 €", "CHF 1’299.50", "50 euros"). An amount in any other currency is
// flagged as foreign, so a sentence quoting one never passes.

const NUM = String.raw`\d{1,3}(?:[.,'’\u00a0\u202f ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`
// A currency sign with the letters some languages attach to it: A$, US$, $US, CN¥.
const SIGN = String.raw`(?:(?<!\p{L})\p{Lu}{1,3})?\p{Sc}(?:\p{Lu}{1,2}(?!\p{L}))?`
const SIGN_LOCALES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pt']
// Codes that are also English words in capitals ("TOP 10") count only in their own store.
const WORD_CODES = new Set(['ALL', 'BAM', 'BOB', 'CUP', 'GEL', 'MAD', 'MOP', 'PEN', 'RUB', 'SOS', 'TOP', 'TRY'])
const OTHER_CODES = SUPPORTED_STORE_CURRENCIES.filter(c => !WORD_CODES.has(c))

const ci = (word: string) => [...word].map(c => `[${c.toLowerCase()}${c.toUpperCase()}]`).join('')
const norm = (mark: string) => mark.toLowerCase().replace(/\.$/, '')

function signOf(currency: string, locale: string, currencyDisplay: 'symbol' | 'narrowSymbol'): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay }).formatToParts(0).find(p => p.type === 'currency')?.value ?? currency
  } catch {
    return currency
  }
}

function nameOf(currency: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'currency' }).of(currency)?.split(' ').pop()?.toLowerCase() ?? ''
  } catch {
    return ''
  }
}

const patterns = new Map<string, { re: RegExp; own: ReadonlySet<string> }>()

function patternFor(currency: string): { re: RegExp; own: ReadonlySet<string> } {
  const hit = patterns.get(currency)
  if (hit) return hit
  const own = new Set([currency, ...SIGN_LOCALES.map(l => signOf(currency, l, 'symbol')), signOf(currency, 'en', 'narrowSymbol')].map(norm))
  const name = nameOf(currency)
  if (name) own.add(name).add(`${name}s`)
  const words = [...own].filter(t => /^\p{L}+$/u.test(t)).sort((a, b) => b.length - a.length).map(ci)
  const word = `(?<!\\p{L})(?:${[...words, ...OTHER_CODES, ...['rupees', 'rupee', 'inr', 'rs'].map(ci)].join('|')})\\.?(?!\\p{L})`
  const mark = `${SIGN}|${word}`
  const made = { re: new RegExp(`(${mark})\\s*(${NUM})|(${NUM})\\s*(${mark}|\\/-)`, 'gu'), own }
  patterns.set(currency, made)
  return made
}

/** "1.299,00", "1,299.00", "1 299" and "1’299.50" all read as 1299 (.50); a lone separator before three digits groups. */
export function readAmount(raw: string): number {
  const s = raw.replace(/[\s'’]/g, '')
  const dec = /[.,](\d{1,2})$/.exec(s)
  const whole = (dec ? s.slice(0, dec.index) : s).replace(/[.,]/g, '')
  return Number(dec ? `${whole}.${dec[1]}` : whole)
}

/** The amounts written in `currency` in a text, and whether any amount is written in another currency. */
export function storeAmounts(text: string, currency: string): { amounts: number[]; foreign: boolean } {
  const { re, own } = patternFor(currency)
  const amounts: number[] = []
  let foreign = false
  for (const m of text.matchAll(re)) {
    if (own.has(norm(m[1] ?? m[4]))) amounts.push(readAmount(m[2] ?? m[3]))
    else foreign = true
  }
  return { amounts, foreign }
}
