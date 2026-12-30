import { randomUUID } from 'crypto'
import { normalizeDoc, validateDoc, type Block, type PageDoc, type PageKey, type SiteAudience } from '@jeffi/site-blocks'
import { siteRegistry } from '../blocks'
import { CODE_SECTION, ONCE_COMPONENTS, compileSection, type CompiledSection } from '../code/compile'
import { CARD_PAGE } from '../code/ast'
import { allowedOnPage, codeLibrary } from '../code/library'
import { CARD_KEY } from '../card'
import { THEME_STYLES, isThemeStyle, type ThemeStyleId } from '../themes/catalog'
import { carriesPlaceholder, templateMode } from '../themes/template-rules'
import { saidAbroad } from '../abroad-words'
import { uiStyle } from './ui-styles'
import type { DesignDirection, PlannedPage, StudioBrief, StudioCtx } from './types'

// Library sections: what stands in for a section the AI could not write (it failed twice, or the page's budget is
// spent). They come from the ready-made themes (themes/templates), the style nearest the owner's first; their copy is
// generic and they reach store data only through <Store>, so any store wears them in its own palette and fonts.
// Never in template mode (which writes those themes). A Showcase's one page has its own (showcaseSection).

/** A code section block. */
export function codeBlock(label: string, source: string, compiled: CompiledSection, id: string = randomUUID()): Block {
  return { id, type: CODE_SECTION, v: siteRegistry.get(CODE_SECTION)?.v ?? 1, props: { label, source, compiled } }
}

// The theme style nearest a studio style or a direction's layout feel.
const NEAREST: Record<string, ThemeStyleId> = {
  editorial: 'luxury',
  poster: 'brutalist',
  crafted: 'minimalist',
  bazaar: 'brutalist',
  soft: 'glass',
  boutique: 'glass',
  grid: 'minimalist',
  gallery: 'minimalist',
}
const nearest = (id: unknown): ThemeStyleId | null => (isThemeStyle(id) ? id : typeof id === 'string' ? (NEAREST[id] ?? null) : null)

/** The theme styles to draw from, nearest first: the brief's style, the direction's feel, minimalist, then the rest. */
export function libraryStyles(brief: Pick<StudioBrief, 'uiStyle'>, direction?: Pick<DesignDirection, 'feel'> | null): ThemeStyleId[] {
  const picked = [nearest(uiStyle(brief.uiStyle)?.id), nearest(direction?.feel), 'minimalist' as const, ...THEME_STYLES]
  return [...new Set(picked.filter((s): s is ThemeStyleId => !!s))]
}

/** Whether a page may take library sections. */
export const libraryAllowed = (ctx: Pick<StudioCtx, 'brief'>, p: Pick<PlannedPage, 'audience' | 'page'>) =>
  !templateMode() && ctx.brief.kind !== 'showcase' && p.page !== 'showcase' && (p.audience === 'store' || p.audience === 'business')

// The template page a studio page draws from: the business home and catalog take the store's home and listing.
const TEMPLATE_KEY: Record<string, string> = { 'business:home': 'store:home', 'business:catalog': 'store:products' }
const templateKeyOf = (p: Pick<PlannedPage, 'key' | 'page'>) => TEMPLATE_KEY[p.key] ?? `store:${p.page}`

// Loaded on first use: the templates are large and most callers of the studio never need them.
const themePages = () => import('../themes/pages')

interface Candidate {
  rank: number
  order: number
  label: string
  source: string
  parts: string[]
  /** From another page's template (BORROW_FROM). */
  borrowed?: boolean
}

/** Library parts a source names, read from its JSX (before compiling it). */
function partsIn(source: string): string[] {
  const lib = codeLibrary()
  return [...new Set([...source.matchAll(/<([A-Z][A-Za-z0-9]*)\b/g)].map(m => m[1]))].filter(n => lib.has(n))
}

async function candidates(ctx: Pick<StudioCtx, 'brief' | 'direction'>, key: string): Promise<Candidate[]> {
  const { templateFile } = await themePages()
  return libraryStyles(ctx.brief, ctx.direction).flatMap((style, rank) =>
    (templateFile(style, 'store')?.pages[key]?.sections ?? [])
      .map((s, order) => ({ rank, order, label: s.label, source: ctx.brief.country ? saidAbroad(s.source) : s.source, parts: partsIn(s.source) }))
      .filter(c => !carriesPlaceholder(c.source))
  )
}

// Pages whose later bands (store data only) may fill another page short of its fewest sections; never a shell page.
const BORROW_FROM = ['store:home', 'store:about']
const NO_BORROW = new Set<string>(['announcement', 'header', 'footer', CARD_PAGE])

async function borrowed(ctx: Pick<StudioCtx, 'brief' | 'direction'>, own: string, page: PageKey): Promise<Candidate[]> {
  if (NO_BORROW.has(page)) return []
  const out: Candidate[] = []
  for (const key of BORROW_FROM) {
    if (key === own) continue
    for (const c of await candidates(ctx, key)) if (c.order > 0 && !c.parts.includes('HeroPicture')) out.push({ ...c, borrowed: true })
  }
  return out
}

// Compiled and checked once per audience, page and source (themes/pages.ts keeps its own cache private).
const compiled = new Map<string, Promise<CompiledSection | null>>()

function compileFor(source: string, page: PageKey, audience: SiteAudience): Promise<CompiledSection | null> {
  const key = `${audience}\u0000${page}\u0000${source}`
  let hit = compiled.get(key)
  if (!hit) {
    hit = compileSection(source, { page })
      .then(r => {
        if (!r.ok) return null
        const probe = codeBlock('Section', source, r.section)
        const v = validateDoc(normalizeDoc({ blocks: { [probe.id]: probe }, order: [probe.id] }), siteRegistry, { audience, surface: 'web', page })
        return v.doc.order.length ? r.section : null
      })
      .catch(err => {
        console.warn('[studio] library section failed to compile:', (err as Error).message)
        compiled.delete(key)
        return null
      })
    compiled.set(key, hit)
  }
  return hit
}

/** The parts may go on the page: allowed there, and none page-specific or once-only that the page already has. */
function eligible(parts: readonly string[], page: PageKey, used: ReadonlySet<string>): boolean {
  const lib = codeLibrary()
  return parts.every(n => {
    const def = lib.get(n)
    if (!def) return true
    if (!allowedOnPage(def, page)) return false
    return !used.has(n) || (def.pages === 'any' && !ONCE_COMPONENTS.has(n))
  })
}

export interface LibraryPick {
  count: number
  /** The parts the section was planned with: candidates holding more of them come first. */
  want?: string[]
  /** Only candidates holding at least one wanted part. */
  strict?: boolean
  /** Parts and sources already on the page; picks are added to both. */
  usedParts: Set<string>
  usedSources: Set<string>
}

/** Up to `count` library sections for the page, compiled and ready for its doc (fresh block ids). */
export async function librarySections(ctx: Pick<StudioCtx, 'brief' | 'direction'>, page: Pick<PlannedPage, 'key' | 'page' | 'audience'>, o: LibraryPick): Promise<Block[]> {
  if (o.count <= 0 || !libraryAllowed(ctx, page)) return []
  const want = new Set(o.want ?? [])
  const own = templateKeyOf(page)
  const ranked = [...(await candidates(ctx, own)), ...(await borrowed(ctx, own, page.page))]
    .map(c => ({ c, hits: c.parts.filter(x => want.has(x)).length, repeats: c.parts.filter(x => o.usedParts.has(x)).length }))
    .filter(x => !o.strict || x.hits > 0)
    .sort((a, b) => b.hits - a.hits || Number(!!a.c.borrowed) - Number(!!b.c.borrowed) || a.repeats - b.repeats || a.c.rank - b.c.rank || a.c.order - b.c.order)
  const out: Block[] = []
  for (const { c } of ranked) {
    if (out.length >= o.count) break
    if (o.usedSources.has(c.source) || !eligible(c.parts, page.page, o.usedParts)) continue
    const section = await compileFor(c.source, page.page, page.audience)
    // Checked again after the wait: a section kept meanwhile may hold these parts now.
    if (!section || o.usedSources.has(c.source) || !eligible(section.components, page.page, o.usedParts)) continue
    o.usedSources.add(c.source)
    section.components.forEach(x => o.usedParts.add(x))
    out.push(codeBlock(c.label, c.source, structuredClone(section)))
  }
  return out
}

// A Showcase's parts that show a list: the page shows each once.
const SHOWCASE_LISTS = ['LeadForm', 'Services', 'Faqs', 'Work', 'Testimonials', 'Stats']

/**
 * A Showcase's ready-made section for a planned one the AI could not write, from the ready-made theme nearest its look:
 * the header, the opening and the footer by their place, any other by the list it shows. Null where none can stand for
 * it (a story) or the page shows that list already.
 */
export async function showcaseSection(ctx: Pick<StudioCtx, 'brief' | 'direction'>, p: Pick<PlannedPage, 'sections'>, index: number, used: ReadonlySet<string>): Promise<Block | null> {
  const { templateFile, SHOWCASE_HOME } = await themePages()
  const list = SHOWCASE_LISTS.find(x => p.sections[index].parts?.includes(x))
  const holds = (part: string) => (s: { source: string }) => partsIn(s.source).includes(part)
  for (const style of libraryStyles(ctx.brief, ctx.direction)) {
    const all = templateFile(style, 'showcase')?.pages[SHOWCASE_HOME]?.sections ?? []
    const s =
      index === 0
        ? all[0]
        : index === p.sections.length - 1
          ? all[all.length - 1]
          : index === 1
            ? all.slice(1).find(holds('BusinessPicture'))
            : list && !used.has(list)
              ? all.find(holds(list))
              : undefined
    const source = s && (ctx.brief.country ? saidAbroad(s.source) : s.source)
    const section = source ? await compileFor(source, 'showcase', 'store') : null
    if (s && source && section) return codeBlock(s.label, source, structuredClone(section))
  }
  return null
}

/** The product card of the nearest style that has one, as a `card` page doc; null when none compiles. */
export async function libraryCard(ctx: Pick<StudioCtx, 'brief' | 'direction'>): Promise<PageDoc | null> {
  if (templateMode() || ctx.brief.kind === 'showcase') return null
  for (const c of await candidates(ctx, CARD_KEY)) {
    const section = await compileFor(c.source, CARD_PAGE, 'store')
    if (!section) continue
    const block = codeBlock('Product card', c.source, structuredClone(section))
    const v = validateDoc(normalizeDoc({ blocks: { [block.id]: block }, order: [block.id] }), siteRegistry, { audience: 'store', surface: 'web', page: CARD_PAGE })
    if (v.doc.order.length) return v.doc
  }
  return null
}
