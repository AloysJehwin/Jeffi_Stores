// Checks the WhatsApp template library (seed/library/README.md) against Meta's rules and the house format.
// npm run wa:library:check [-- <domain> …] [--strict]   (--strict: a missing translation is an error too)

import { placeholders, validateForMeta } from '@jeffi/api-contracts'
import { CATALOG } from '../seed/catalog.js'
import { LIBRARY_AUDIENCES, LIBRARY_LOCALES, libraryEnglish, librarySeed, libraryWords, type LibraryEntry } from '../seed/library.js'

const args = process.argv.slice(2)
const strict = args.includes('--strict')
const only = args.filter(a => !a.startsWith('--'))
const errors: string[] = []
const warnings: string[] = []
const TAIL = '\n— from {{brand_name}} team'
const PROMO = /\b(offer|discount|sale|deal|coupon|cashback|% off|free shipping|limited time|shop now)\b/i
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()
// Meta rejects two variables with nothing but spaces between them.
const ADJACENT = /\{\{\s*(\d+|brand_name)\s*\}\}\s*\{\{\s*(\d+|brand_name)\s*\}\}/
const vars = (s: string) => [...placeholders(s), ...(/\{\{\s*brand_name\s*\}\}/.test(s) ? ['brand_name'] : [])].join(',')

const english = libraryEnglish()
const words = libraryWords()
const catalogSlugs = new Set(CATALOG.map(t => t.slug))
const bodies = new Map(CATALOG.filter(t => t.channel === 'whatsapp').map(t => [norm(t.body), `catalog ${t.slug}`]))
const slugs = new Map<string, string>()

function checkEntry(domain: string, e: LibraryEntry, i: number) {
  const at = `en/${domain}.json #${i + 1} ${e?.slug ?? ''}`
  const err = (m: string) => errors.push(`${at}: ${m}`)
  if (!e || typeof e !== 'object') return err('not an object')
  if (!new RegExp(`^${domain}/[a-z0-9_]{3,60}$`).test(e.slug ?? '')) err(`slug must look like ${domain}/lower_snake_name`)
  if (slugs.has(e.slug)) err(`slug repeats ${slugs.get(e.slug)}`)
  slugs.set(e.slug, `en/${domain}.json`)
  if (catalogSlugs.has(e.slug)) err('slug is already in seed/catalog.ts')
  if (!e.name?.trim() || e.name.length > 60) err('name: 1–60 characters')
  if (!e.use_case?.trim()) err('use_case is empty')
  if (!LIBRARY_AUDIENCES.includes(e.audience as any)) err(`audience must be one of ${LIBRARY_AUDIENCES.join(', ')}`)
  if (e.meta_category !== 'UTILITY' && e.meta_category !== 'MARKETING') err('meta_category must be UTILITY or MARKETING')
  if (typeof e.body !== 'string') return err('body is missing')
  if (!e.body.endsWith(TAIL)) err('body must end with "\\n— from {{brand_name}} team"')
  if (ADJACENT.test(e.body)) err('two variables side by side: put words between them')
  if (e.meta_category === 'UTILITY' && PROMO.test(e.body)) warnings.push(`${at}: UTILITY body reads as promotional ("${e.body.match(PROMO)?.[0]}")`)
  const b = e.buttons as any
  if (b) {
    if (b.type === 'url') { if (!b.label?.trim() || b.label.length > 25) err('url button label: 1–25 characters') }
    else if (b.type === 'quick_reply') {
      if (!Array.isArray(b.labels) || !b.labels.length || b.labels.length > 3) err('quick_reply needs 1–3 labels')
      else for (const l of b.labels) if (!l?.trim() || l.length > 25) err(`reply label "${l}": 1–25 characters`)
    } else err('buttons.type must be url or quick_reply')
  }
  const key = norm(e.body)
  if (bodies.has(key)) err(`same body as ${bodies.get(key)}`)
  bodies.set(key, e.slug)
  try {
    const seed = librarySeed(e)
    for (const m of validateForMeta(seed.body, seed.blocks as any, (seed.blocks as any).variables)) err(m)
  } catch (x: any) { err(`does not build: ${x.message}`) }
}

function checkWords(locale: string, domain: string, entries: LibraryEntry[]) {
  const file = `${locale}/${domain}.json`
  const own = words[locale]?.[domain] ?? {}
  const bySlug = new Map(entries.map(e => [e.slug, e]))
  for (const slug of Object.keys(own)) if (!bySlug.has(slug)) errors.push(`${file}: ${slug} has no English entry`)
  for (const e of entries) {
    const w = own[e.slug]
    const err = (m: string) => errors.push(`${file} ${e.slug}: ${m}`)
    if (!w) { (strict ? errors : warnings).push(`${file}: missing ${e.slug}`); continue }
    if (typeof w.body !== 'string' || !w.body.trim()) { err('body is empty'); continue }
    if (vars(w.body) !== vars(e.body)) err(`variables ${vars(w.body) || 'none'} differ from English ${vars(e.body)}`)
    if (!/\n— .*\{\{brand_name\}\}.*$/.test(w.body)) err('must end with a "\\n— … {{brand_name}} …" line')
    if (ADJACENT.test(w.body)) err('two variables side by side: put words between them')
    const want = e.buttons?.type === 'url' ? 1 : e.buttons?.type === 'quick_reply' ? e.buttons.labels.length : 0
    if ((w.buttons?.length ?? 0) !== want) err(`needs ${want} button label(s)`)
    for (const l of w.buttons ?? []) if (!l?.trim() || l.length > 25) err(`button "${l}": 1–25 characters`)
    const key = norm(w.body)
    if (bodies.has(key)) err(`same body as ${bodies.get(key)}`)
    bodies.set(key, `${locale} ${e.slug}`)
    try {
      const seed = librarySeed(e, locale, w)
      for (const m of validateForMeta(seed.body, seed.blocks as any, (seed.blocks as any).variables)) err(m)
    } catch (x: any) { err(`does not build: ${x.message}`) }
  }
}

const domains = Object.keys(english).filter(d => !only.length || only.includes(d))
let total = 0
const rows: string[] = []
for (const domain of domains) {
  const entries = english[domain]
  if (!Array.isArray(entries)) { errors.push(`en/${domain}.json: must be an array`); continue }
  entries.forEach((e, i) => checkEntry(domain, e, i))
  const per = LIBRARY_LOCALES.map(l => { checkWords(l, domain, entries); return Object.keys(words[l]?.[domain] ?? {}).length })
  total += entries.length + per.reduce((a, b) => a + b, 0)
  rows.push(`${domain.padEnd(14)} en ${String(entries.length).padStart(3)}  ${LIBRARY_LOCALES.map((l, i) => `${l} ${per[i]}`).join('  ')}`)
}
for (const l of LIBRARY_LOCALES) for (const d of Object.keys(words[l] ?? {})) if (!english[d]) errors.push(`${l}/${d}.json: no en/${d}.json`)

console.log(rows.join('\n'))
console.log(`\n${total} templates (every language counted), ${errors.length} errors, ${warnings.length} warnings`)
for (const w of warnings.slice(0, 200)) console.log(`warn  ${w}`)
if (warnings.length > 200) console.log(`warn  … ${warnings.length - 200} more`)
for (const e of errors) console.log(`error ${e}`)
process.exit(errors.length ? 1 : 0)
