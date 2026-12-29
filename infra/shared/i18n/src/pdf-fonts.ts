// Noto Sans for the Indian scripts and Arabic, for every service that draws PDFs. The files are not in the repository:
// put them in infra/shared/store-core/assets/fonts (or document-service/fonts), name a folder in DOCUMENT_FONTS_DIR, or
// fetch them from DOCUMENT_FONTS_URL. Use the Google Fonts static builds, which also carry Latin and ₹.
import { existsSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { LOCALE_INFO, isIndianLocale, isLocale } from './config'
import { rightToLeft } from './pdf-rtl'

// The danda (U+0964/5) is left out of Devanagari: Bengali and Gujarati text uses it too.
const SCRIPTS = {
  Devanagari: /[ऀ-ॣ०-ॿ]/,
  Bengali: /[ঀ-৿]/,
  Gujarati: /[઀-૿]/,
  Tamil: /[஀-௿]/,
  Telugu: /[ఀ-౿]/,
  Kannada: /[ಀ-೿]/,
  Malayalam: /[ഀ-ൿ]/,
  Arabic: /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufefc]/,
} as const

export type Script = keyof typeof SCRIPTS
const ALL = Object.keys(SCRIPTS) as Script[]

const LOCALE_SCRIPT: Record<string, Script> = {
  hi: 'Devanagari', mr: 'Devanagari', bn: 'Bengali', gu: 'Gujarati', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', ar: 'Arabic',
}

export interface ScriptFont {
  script: Script
  family: string
  regular: string
  bold: string
}

export const scriptOf = (text: string): Script | null => ALL.find(s => SCRIPTS[s].test(text)) ?? null

export const localeScript = (locale: string): Script | null => LOCALE_SCRIPT[locale] ?? null

/** The language's script, plus any other script in the document's own data (names, addresses, items). */
export function scriptsIn(locale: string, data: unknown): Script[] {
  const text = JSON.stringify(data, (_key, value) => (value?.type === 'Buffer' ? undefined : value)) ?? ''
  return ALL.filter(s => s === LOCALE_SCRIPT[locale] || SCRIPTS[s].test(text))
}

const isRtl = (locale?: string) => !!locale && isLocale(locale) && LOCALE_INFO[locale].dir === 'rtl'

/** The language a document can be drawn in: its own once its script's font is loaded, else English. A right-to-left one
 *  also needs `mirrored`: a pdfkit renderer that places everything by x and y, so that its page can be turned. */
export function drawableLocale(locale: string, fonts: ScriptFont[], { mirrored = false } = {}): string {
  if (isRtl(locale) && !mirrored) return 'en'
  const script = LOCALE_SCRIPT[locale]
  return !script || fonts.some(f => f.script === script) ? locale : 'en'
}

// pdfkit's built-in fonts (Helvetica, Times) draw Latin-1 and these WinAnsi extras, which covers German, French,
// Spanish, Portuguese and Indonesian letters. French grouping and some dates bring spaces and dashes outside it,
// which print as junk: those get the nearest drawable one, and a letter outside it that decomposes loses its accent.
const WIN_ANSI_EXTRA = new Set([...'ƒ–—‘’‚“”„†‡•…€‰‹›ˆ˜™ŒœŠšŸŽž'].map(c => c.codePointAt(0)))
const STAND_INS: Record<string, string> = {
  '\u2002': ' ', '\u2003': ' ', '\u2009': ' ', '\u200a': ' ', '\u2007': '\u00a0', '\u202f': '\u00a0',
  '\u2010': '-', '\u2011': '-', '\u2212': '-', '\u200b': '', '\u200e': '', '\u200f': '', '\u2060': '',
}
const winAnsi = (c: string) => c.codePointAt(0)! <= 0xff || WIN_ANSI_EXTRA.has(c.codePointAt(0))

/** Text a built-in PDF font can draw: what it can't is swapped as above, anything else (₹, Indian scripts) is kept. */
export function winAnsiText(text: string): string {
  if (!/[^\u0000-\u00ff]/.test(text)) return text
  let out = ''
  for (const c of text) {
    if (winAnsi(c)) out += c
    else if (c in STAND_INS) out += STAND_INS[c]
    else {
      const base = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      out += base && [...base].every(winAnsi) ? base : c
    }
  }
  return out
}

/** A language from outside India (German, French, Arabic…): its dates and numbers need winAnsiText. */
const abroad = (locale?: string) => !!locale && isLocale(locale) && locale !== 'en' && !isIndianLocale(locale)

// Relative to the working directory: a service's own folder locally, the repository root in some images.
const FONT_DIRS = [
  'infra/shared/store-core/assets/fonts', '../infra/shared/store-core/assets/fonts', '../../infra/shared/store-core/assets/fonts',
  'fonts', 'document-service/fonts', '../document-service/fonts',
]

async function fontFile(name: string): Promise<string | null> {
  const dirs = process.env.DOCUMENT_FONTS_DIR ? [process.env.DOCUMENT_FONTS_DIR, ...FONT_DIRS] : FONT_DIRS
  for (const dir of dirs) {
    const local = path.resolve(dir, name)
    if (existsSync(local)) return local
  }
  const base = process.env.DOCUMENT_FONTS_URL
  if (!base) return null
  const cached = path.join(tmpdir(), 'jeffi-document-fonts', name)
  if (existsSync(cached)) return cached
  const res = await fetch(`${base.replace(/\/+$/, '')}/${name}`, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  await mkdir(path.dirname(cached), { recursive: true })
  const partial = `${cached}.${process.pid}.part`
  await writeFile(partial, Buffer.from(await res.arrayBuffer()))
  await rename(partial, cached)
  return cached
}

const loading = new Map<Script, Promise<ScriptFont | null>>()
const warned = new Set<Script>()

async function load(script: Script): Promise<ScriptFont | null> {
  const stem = `NotoSans${script}`
  try {
    const regular = await fontFile(`${stem}-Regular.ttf`)
    if (!regular) throw new Error('not found')
    const bold = await fontFile(`${stem}-Bold.ttf`).catch(() => null)
    return { script, family: stem, regular, bold: bold ?? regular }
  } catch (error) {
    if (!warned.has(script)) console.warn(`[documents] no ${stem} font (${(error as Error).message}); ${script} text will not show`)
    warned.add(script)
    return null
  }
}

export async function scriptFonts(scripts: Script[]): Promise<ScriptFont[]> {
  const found = await Promise.all(scripts.map(script => {
    let pending = loading.get(script)
    if (!pending) {
      pending = load(script)
      loading.set(script, pending)
      // A miss is retried on the next document.
      void pending.then(font => { if (!font) loading.delete(script) })
    }
    return pending
  }))
  return found.filter((f): f is ScriptFont => !!f)
}

/**
 * pdfkit has no font fallback: a string holding an Indian script is measured and drawn in that script's font,
 * then the font the renderer chose is put back. In a `locale` from outside India other strings go through winAnsiText.
 * With neither the document is left alone. Texts with Arabic in them are laid out word by word (pdf-rtl), and in an
 * Arabic document the page is mirrored.
 */
export function applyScriptFonts(doc: object, fonts: ScriptFont[], locale?: string): void {
  const latin = abroad(locale)
  if (!fonts.length && !latin) return
  const target = doc as Record<string, (...args: unknown[]) => unknown>
  const setFont = target.font.bind(doc)
  let chosen: unknown = 'Helvetica'
  let busy = false
  target.font = (...args) => {
    chosen = args[0]
    return setFont(...args)
  }
  for (const method of ['text', 'widthOfString', 'heightOfString']) {
    const original = target[method].bind(doc)
    target[method] = (value, ...rest) => {
      const script = busy ? null : scriptOf(String(value ?? ''))
      const font = script && fonts.find(f => f.script === script)
      if (!font) return original(latin && typeof value === 'string' ? winAnsiText(value) : value, ...rest)
      busy = true
      setFont(/bold[^/]*$/i.test(String(chosen)) ? font.bold : font.regular)
      try {
        return original(value, ...rest)
      } finally {
        busy = false
        setFont(chosen)
      }
    }
  }
  if (isRtl(locale) || fonts.some(f => f.script === 'Arabic')) rightToLeft(doc, isRtl(locale))
}
