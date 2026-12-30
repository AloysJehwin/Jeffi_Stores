import { randomUUID } from 'crypto'
import { normalizeDoc, validateDoc, type Block, type PageDoc } from '@jeffi/site-blocks'
import { siteRegistry } from '../../blocks'
import { CODE_SECTION, checkPageParts, compileSection, type CompiledSection } from '../../code/compile'
import { saidAbroad } from '../../abroad-words'
import type { UiStyleId } from '../../studio/ui-styles'
import { SHOWCASE_DESIGNS } from './designs'
import { SHOWCASE_VERSION_FILES } from './versions/index'
import { KEPT_KINDS, SECTION_KINDS, type Fact, type Need, type SectionKind, type SectionVersion, type ShowcaseDesign } from './types'

// The ready-made Showcase designs and their section versions (types.ts), and a design as a page: its sections, each
// swapped for another version of its kind when the business lacks what it needs, compiled and validated as the
// studio's own pages are. The words come from content.words through <Words>, so a page changes design and keeps them.

export * from './types'
export * from './state'
export { needsOf } from './needs'
export * from './trades'

const VERSIONS = new Map<string, SectionVersion>(SHOWCASE_VERSION_FILES.flatMap(f => f.versions).map(v => [v.id, v]))

export const showcaseDesigns = (): ShowcaseDesign[] => SHOWCASE_DESIGNS
export const showcaseDesign = (id: unknown): ShowcaseDesign | null => SHOWCASE_DESIGNS.find(d => d.id === id) ?? null
export const showcaseVersion = (id: unknown): SectionVersion | null => (typeof id === 'string' ? (VERSIONS.get(id) ?? null) : null)

const fits = (needs: Need[], has: readonly Need[]) => needs.every(n => has.includes(n))

/** A design's own needs are met: it looks as meant. */
export const designFits = (design: ShowcaseDesign, has: readonly Need[]) => fits(design.needs, has)

/** A look's versions of a kind that the business can fill, the one needing most first (the richest it can show). */
export function versionsFor(look: UiStyleId, kind: SectionKind, has: readonly Need[]): SectionVersion[] {
  return [...VERSIONS.values()].filter(v => v.look === look && v.kind === kind && fits(v.needs, has)).sort((a, b) => b.needs.length - a.needs.length)
}

/** The version a page's section was made from (its block's version prop), or null for one written another way. */
export function versionOf(block: { props?: unknown } | null | undefined): SectionVersion | null {
  const p = block?.props
  return p && typeof p === 'object' ? showcaseVersion((p as { version?: unknown }).version) : null
}

export interface DesignPageOptions {
  /** What the business has (needsOf). */
  has: readonly Need[]
  /** A version to use for a kind instead of the design's (a section the design lacks is added in its place). */
  use?: Partial<Record<SectionKind, string>>
  /** Kinds to leave out; the header, the opening and the contact section stay. */
  hide?: SectionKind[]
  /** Kinds to add, in the look's richest version the business can fill, where the design has none (FULL_PAGE). */
  fill?: readonly SectionKind[]
  /** False for a business abroad: the sections in the words used there. */
  india?: boolean
}

/**
 * The kinds a finished page shows whatever design it wears: what they sell or do, why them, about, their own pictures,
 * reviews, questions and where to find them. Each draws only with something true to say: reviews and pictures only
 * with their own (the parts hide), the story with a story, the visit with an address.
 */
export const FULL_PAGE: readonly SectionKind[] = ['services', 'why', 'story', 'work', 'reviews', 'questions', 'visit']

/**
 * The versions of a design's page, in order: the owner's choices, a version the business cannot fill swapped for one of
 * its kind that it can (one showing no more facts first), kinds the design lacks that the owner chose, and each fact
 * shown once (a later section that would repeat one swaps for a version that does not, else is left out).
 */
const PICTURED = /<BusinessPicture\b/

export function designSections(design: ShowcaseDesign, opts: Omit<DesignPageOptions, 'india'>): SectionVersion[] {
  const { has, use = {}, hide = [], fill = [] } = opts
  const order = (k: SectionKind) => SECTION_KINDS.indexOf(k)
  const kept = (k: SectionKind) => KEPT_KINDS.includes(k)
  const swap = (v: SectionVersion) => {
    const all = versionsFor(v.look, v.kind, has)
    return all.find(x => x.facts.every(f => v.facts.includes(f))) ?? all[0] ?? null
  }
  const out: SectionVersion[] = []
  for (const id of design.sections) {
    const v = VERSIONS.get(id)
    if (!v || (hide.includes(v.kind) && !kept(v.kind))) continue
    const chosen = showcaseVersion(use[v.kind])
    const pick = chosen && chosen.kind === v.kind && chosen.look === v.look ? chosen : v
    const ok = fits(pick.needs, has) ? pick : (swap(pick) ?? (kept(v.kind) ? pick : null))
    if (ok) out.push(ok)
  }
  for (const [kind, id] of Object.entries(use) as [SectionKind, string][]) {
    const v = showcaseVersion(id)
    if (!v || v.kind !== kind || v.look !== design.look || out.some(o => o.kind === kind) || hide.includes(kind) || !fits(v.needs, has)) continue
    const at = out.findIndex(o => o.kind !== 'header' && o.kind !== 'opening' && order(o.kind) > order(kind))
    out.splice(at < 0 ? out.length : at, 0, v)
  }
  for (const kind of fill) {
    // A gallery comes in with three of their own photos, as a design's own does.
    if (out.some(o => o.kind === kind) || hide.includes(kind) || (kind === 'work' && !has.includes('work3'))) continue
    const v = versionsFor(design.look, kind, has)[0]
    if (!v) continue
    const at = out.findIndex(o => o.kind !== 'header' && o.kind !== 'opening' && order(o.kind) > order(kind))
    out.splice(at < 0 ? out.length : at, 0, v)
  }
  // A full page opens on a picture when it has one (a type-only opening gives way to the look's pictured one).
  const o = out.findIndex(v => v.kind === 'opening')
  if (fill.length && has.includes('photo') && o >= 0 && !use.opening && !PICTURED.test(out[o].source)) {
    const p = versionsFor(design.look, 'opening', has).find(v => PICTURED.test(v.source))
    if (p) out[o] = p
  }
  const shown = new Set<Fact>()
  const page: SectionVersion[] = []
  for (const v of out) {
    const clash = (x: SectionVersion) => x.facts.some(f => shown.has(f))
    const s = !clash(v) ? v : (versionsFor(v.look, v.kind, has).filter(x => !clash(x)).sort((a, b) => b.facts.length - a.facts.length)[0] ?? (kept(v.kind) ? v : null))
    if (!s) continue
    for (const f of s.facts) shown.add(f)
    page.push(s)
  }
  return withOneMap(withGallerySkip(fill.length ? withKnownFacts(page, has) : page))
}

// The hours and the address show somewhere when known: else the contact section takes a version that shows them.
function withKnownFacts(page: SectionVersion[], has: readonly Need[]): SectionVersion[] {
  const want: Fact[] = [...(has.includes('hours') ? (['hours'] as const) : []), ...(has.includes('map') ? (['address'] as const) : [])]
  const missing = want.filter(f => !page.some(v => v.facts.includes(f)))
  const at = page.findIndex(v => v.kind === 'contact')
  if (!missing.length || at < 0) return page
  const others = new Set(page.filter((_, i) => i !== at).flatMap(v => v.facts))
  const swap = versionsFor(page[at].look, 'contact', has).find(v => missing.every(f => v.facts.includes(f)) && !v.facts.some(f => others.has(f)))
  return swap ? page.map((v, i) => (i === at ? swap : v)) : page
}

// The opening shows the page's first pictures (<BusinessPicture>, index 0 unless given), so the gallery leaves that
// work out instead of showing it again right under it (Work's skipFirst).
function withGallerySkip(page: SectionVersion[]): SectionVersion[] {
  const opening = page.find(v => v.kind === 'opening')
  const shown = [...(opening?.source.matchAll(/<BusinessPicture\b([^>]*)>/g) ?? [])].map(m => Number(/\bindex=\{(\d)\}/.exec(m[1])?.[1] ?? 0))
  let n = 0
  while (shown.includes(n)) n++
  if (!n) return page
  return page.map(v => (v.kind === 'work' && !v.source.includes('skipFirst=') ? { ...v, source: v.source.replace(/<Work\b/g, `<Work skipFirst={${n}}`) } : v))
}

// The map shows once: after a section that draws it (visit, or the full contact), the contact form leaves its own out.
const MAP_SLOT = /\n\s*\{b\.hasMap && <BusinessMap\b[^>]*\/>\}/g
function withOneMap(page: SectionVersion[]): SectionVersion[] {
  let drawn = false
  return page.map(v => {
    if (!v.source.includes('<BusinessMap')) return v
    if (!drawn) return (drawn = true), v
    return { ...v, source: v.source.replace(MAP_SLOT, '') }
  })
}

const compiled = new Map<string, Promise<CompiledSection | null>>()
function compileOnce(source: string): Promise<CompiledSection | null> {
  let hit = compiled.get(source)
  if (!hit) {
    hit = compileSection(source, { page: 'showcase' })
      .then(r => {
        if (!r.ok) console.warn('[showcase designs] a section no longer compiles:', r.issues[0]?.message)
        return r.ok ? r.section : null
      })
      .catch(err => {
        console.warn('[showcase designs] compile failed:', (err as Error).message)
        compiled.delete(source)
        return null
      })
    compiled.set(source, hit)
  }
  return hit
}

/** A design as a fresh Showcase page doc (new block ids), or null for an unknown design or one that cannot draw. */
export async function designPage(designId: string, opts: DesignPageOptions): Promise<PageDoc | null> {
  const design = showcaseDesign(designId)
  if (!design) return null
  const v = siteRegistry.get(CODE_SECTION)?.v ?? 1
  const blocks: Block[] = []
  for (const s of designSections(design, opts)) {
    const source = opts.india === false ? saidAbroad(s.source) : s.source
    const c = await compileOnce(source)
    if (c) blocks.push({ id: randomUUID(), type: CODE_SECTION, v, props: { label: s.label, source, compiled: structuredClone(c), version: s.id } })
  }
  if (!blocks.length) return null
  const doc = normalizeDoc({ blocks: Object.fromEntries(blocks.map(b => [b.id, b])), order: blocks.map(b => b.id) })
  if (checkPageParts(doc, 'showcase', null).length) return null
  const checked = validateDoc(doc, siteRegistry, { audience: 'store', surface: 'web', page: 'showcase' })
  if (!checked.ok) console.warn(`[showcase designs] ${designId}: sections dropped:`, checked.issues.map(i => i.message).join('; '))
  return checked.doc
}
