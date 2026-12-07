// Noto Sans for the Indian scripts, for every service that draws PDFs. The files are not in the repository: put
// them in packages/store-core/assets/fonts (or document-service/fonts), name a folder in DOCUMENT_FONTS_DIR, or
// fetch them from DOCUMENT_FONTS_URL. Use the Google Fonts static builds, which also carry Latin and ₹.
import { existsSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

// The danda (U+0964/5) is left out of Devanagari: Bengali and Gujarati text uses it too.
const SCRIPTS = {
  Devanagari: /[ऀ-ॣ०-ॿ]/,
  Bengali: /[ঀ-৿]/,
  Gujarati: /[઀-૿]/,
  Tamil: /[஀-௿]/,
  Telugu: /[ఀ-౿]/,
  Kannada: /[ಀ-೿]/,
  Malayalam: /[ഀ-ൿ]/,
} as const

export type Script = keyof typeof SCRIPTS
const ALL = Object.keys(SCRIPTS) as Script[]

const LOCALE_SCRIPT: Record<string, Script> = {
  hi: 'Devanagari', mr: 'Devanagari', bn: 'Bengali', gu: 'Gujarati', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam',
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

/** The language a document can be drawn in: its own once its script's font is loaded, else English. */
export function drawableLocale(locale: string, fonts: ScriptFont[]): string {
  const script = LOCALE_SCRIPT[locale]
  return !script || fonts.some(f => f.script === script) ? locale : 'en'
}

// Relative to the working directory: a service's own folder locally, the repository root in some images.
const FONT_DIRS = [
  'packages/store-core/assets/fonts', '../packages/store-core/assets/fonts', '../../packages/store-core/assets/fonts',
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
 * then the font the renderer chose is put back. With no script fonts the document is left alone.
 */
export function applyScriptFonts(doc: object, fonts: ScriptFont[]): void {
  if (!fonts.length) return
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
      if (!font) return original(value, ...rest)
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
}
