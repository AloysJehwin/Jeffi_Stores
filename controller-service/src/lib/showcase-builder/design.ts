import 'server-only'
import { googleFontsHref, normalizeTheme, type PageDoc, type ThemeTokens } from '@jeffi/site-blocks'
import { cleanContent } from '@/lib/showcase/clean'
import { getShowcaseById, updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { cleanWords, fitWord, freshPage, freshReading, isTrade, READING, tradeOf, wordSpec, wordsView, WORD_KEYS, type Trade, type WordKey } from '@/lib/showcase/words'
import type { DesignDirection } from '@/lib/site/studio'
import { uiStyle } from '@/lib/site/studio/ui-styles'
import {
  designFits,
  designPage,
  designSections,
  FULL_PAGE,
  isSectionKind,
  KEPT_KINDS,
  kindOfBusiness,
  lookFit,
  needsOf,
  showcaseDesign,
  showcaseDesigns,
  versionOf,
  versionsFor,
  wordsOfVersion,
  type DesignChoice,
  type DesignSectionState,
  type Need,
  type SectionKind,
  type SectionVersion,
  type ShowcaseDesign,
  type ShowcaseDesignState,
  type TradeKind,
} from '@/lib/site/themes/showcase'
import { LOOK_PALETTES, lookPalette, lookTokens } from '@/lib/site/themes/showcase/palettes'
import { buildRunning, updateStudioSession, type StudioSession } from '@controller/lib/site-studio/sessions'
import { copyStudioPage } from './publish'
import { getRevision } from './revisions'
import { startShowcaseStudio } from './studio'

// A Showcase site wears a ready-made design (lib/site/themes/showcase): its recipe (design, colours, the owner's
// section versions, hidden kinds and order) is kept on the site's studio (direction.design) and every change draws the
// page again from it, over the site's own details and words, at once and without AI. The same functions serve the
// call and the portal. A paid custom design (`custom:<revision id>`) is worn the same way and can always be worn again.

export const CUSTOM_DESIGN = 'custom:'

export interface DesignRecipe {
  /** A ready-made design's id, or `custom:<revision id>`. */
  id: string
  /** The look's colour set; '' for a custom design. */
  colours: string
  /** The trade it was picked for: the next sites of that trade get another (pick.ts). */
  trade?: Trade
  use?: Partial<Record<SectionKind, string>>
  hide?: SectionKind[]
  /** The owner's order; the header stays first and the footer last. */
  order?: SectionKind[]
  /** What the site had when the page was drawn: refitDesign draws it again once that changes. */
  has?: Need[]
  /** The designs worn before, by id: their colours and section versions, which come back with them. */
  kept?: Record<string, { colours: string; use?: Partial<Record<SectionKind, string>> }>
}

export type DesignResult = { ok: true; site: ShowcaseSiteRow; session: StudioSession } | { ok: false; status: number; error: string; code?: string }

const kinds = (v: unknown): SectionKind[] => (Array.isArray(v) ? [...new Set(v.filter(isSectionKind))] : [])
const needs = (v: unknown): Need[] => (Array.isArray(v) ? [...new Set(v.filter((n): n is Need => typeof n === 'string'))].sort() : [])

const versionsOf = (v: unknown): Partial<Record<SectionKind, string>> =>
  v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k, x]) => isSectionKind(k) && typeof x === 'string')) : {}

function keptOf(v: unknown): NonNullable<DesignRecipe['kept']> {
  const out: NonNullable<DesignRecipe['kept']> = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  for (const [id, k] of Object.entries(v as Record<string, unknown>)) {
    if (!showcaseDesign(id) || !k || typeof k !== 'object') continue
    const x = k as { colours?: unknown; use?: unknown }
    const use = versionsOf(x.use)
    out[id] = { colours: typeof x.colours === 'string' ? x.colours : '', ...(Object.keys(use).length ? { use } : {}) }
  }
  return out
}

/** The design a site's studio wears, or null (a page from a theme, an AI design or none). */
export function recipeOf(s: Pick<StudioSession, 'direction'> | null | undefined): DesignRecipe | null {
  const d = (s?.direction as { design?: Record<string, unknown> } | null)?.design
  if (!d || typeof d.id !== 'string' || !d.id) return null
  const use = versionsOf(d.use)
  const kept = keptOf(d.kept)
  return {
    id: d.id,
    colours: typeof d.colours === 'string' ? d.colours : '',
    ...(isTrade(d.trade) ? { trade: d.trade } : {}),
    ...(Object.keys(use).length ? { use } : {}),
    ...(kinds(d.hide).length ? { hide: kinds(d.hide) } : {}),
    ...(kinds(d.order).length ? { order: kinds(d.order) } : {}),
    ...(Array.isArray(d.has) ? { has: needs(d.has) } : {}),
    ...(Object.keys(kept).length ? { kept } : {}),
  }
}

/**
 * The recipe a design is worn with. Hidden kinds and the order go along to any design; the worn one's colours and
 * section versions are kept, and a design worn before comes back in its own. Colours named for the worn design change
 * them; null when the design does not exist.
 */
export function recipeFor(now: DesignRecipe | null, designId: string, colours?: string | null): DesignRecipe | null {
  if (now && now.id === designId) {
    if (designId.startsWith(CUSTOM_DESIGN)) return now
    const same = showcaseDesign(designId)
    return same ? { ...now, colours: (lookPalette(same.look, colours) ?? lookPalette(same.look, now.colours) ?? LOOK_PALETTES[same.look][0]).id } : null
  }
  const kept = { ...now?.kept }
  if (now && !now.id.startsWith(CUSTOM_DESIGN) && showcaseDesign(now.id)) kept[now.id] = { colours: now.colours, ...(now.use ? { use: now.use } : {}) }
  const back = kept[designId]
  delete kept[designId]
  const carried = { ...(now?.hide ? { hide: now.hide } : {}), ...(now?.order ? { order: now.order } : {}), ...(Object.keys(kept).length ? { kept } : {}) }
  if (designId.startsWith(CUSTOM_DESIGN)) return { id: designId, colours: '', ...carried }
  const design = showcaseDesign(designId)
  if (!design) return null
  const worn = now ? showcaseDesign(now.id) : null
  const palette =
    (back ? lookPalette(design.look, back.colours) : null) ??
    lookPalette(design.look, colours) ??
    (worn?.look === design.look ? lookPalette(design.look, now!.colours) : null) ??
    LOOK_PALETTES[design.look][0]
  return { id: design.id, colours: palette.id, ...(back?.use ? { use: back.use } : {}), ...carried }
}

/** What the business has of what a section can need, from what its page would show. */
export const whatItHas = (site: Pick<ShowcaseSiteRow, 'business' | 'content'>): Need[] => needsOf(site.business, site.content)

/** The site's trade as its page reads it; `fresh` for a page about to be drawn (the current reading). */
export const siteTrade = (site: Pick<ShowcaseSiteRow, 'business' | 'content'>, fresh = freshReading(site.content.words)): Trade =>
  tradeOf(site.business.profession, site.content.services, fresh)

/** The kind of business (trades.ts) the site's own facts name: its profession, services and name, else its trade's nearest. */
export const businessKind = (site: Pick<ShowcaseSiteRow, 'business' | 'content'>): TradeKind =>
  kindOfBusiness({ category: site.business.profession, services: (site.content.services ?? []).map(s => s.title), name: site.business.name }, siteTrade(site, true))

const abroad = (site: Pick<ShowcaseSiteRow, 'country'>) => !!site.country && site.country !== 'IN'

// Kinds in the owner's order: the header first, the footer last, a kind they never placed before the footer.
const rank = (order: SectionKind[] | undefined, kind: SectionKind | undefined) => {
  if (kind === 'header') return -1
  if (kind === 'footer') return 10_000
  const i = order && kind ? order.indexOf(kind) : -1
  return i < 0 ? 5_000 : i
}
const byOrder = <T>(list: T[], kindOf: (x: T) => SectionKind | undefined, order?: SectionKind[]) =>
  order?.length
    ? list
        .map((x, i) => ({ x, i, r: rank(order, kindOf(x)) }))
        .sort((a, b) => a.r - b.r || a.i - b.i)
        .map(y => y.x)
    : list

function designDirection(design: ShowcaseDesign, colours: string, recipe: DesignRecipe): DesignDirection & { design: DesignRecipe } {
  const st = uiStyle(design.look)!
  const palette = lookPalette(design.look, colours) ?? LOOK_PALETTES[design.look][0]
  const theme = lookTokens(design.look, palette)
  return {
    id: `design:${design.id}.${palette.id}`,
    name: `${design.name} · ${palette.name}`,
    theme,
    feel: st.feel,
    layoutFeel: `${st.name}: ${st.rules}`,
    rationale: `The ready-made ${design.name} design in its ${palette.name} colours.`,
    fontsHref: googleFontsHref(theme),
    design: { ...recipe, colours: palette.id },
  }
}

interface Drawn {
  page: PageDoc
  theme: ThemeTokens
  direction: DesignDirection & { design: DesignRecipe }
}

// A custom design made for this site: its own page and look, whatever the recipe says of sections.
async function drawCustom(site: ShowcaseSiteRow, recipe: DesignRecipe): Promise<Drawn | null> {
  const rev = await getRevision(recipe.id.slice(CUSTOM_DESIGN.length)).catch(() => null)
  if (!rev || rev.siteId !== site.id || !rev.page || !rev.theme || (rev.status !== 'ready' && rev.status !== 'published')) return null
  const own = rev.studio?.direction && typeof rev.studio.direction === 'object' ? (rev.studio.direction as Partial<DesignDirection>) : {}
  // Normalised, so a revision kept before a token was added still wears whole.
  const theme = normalizeTheme(rev.theme)
  const direction = {
    name: 'Your custom design',
    feel: '',
    layoutFeel: '',
    rationale: 'The design made from your own wishes.',
    ...own,
    theme: own.theme ?? (theme as DesignDirection['theme']),
    fontsHref: own.fontsHref ?? googleFontsHref(theme),
    id: recipe.id,
    // What the owner set on the ready-made designs waits here for the next one.
    design: { id: recipe.id, colours: '', ...(recipe.hide ? { hide: recipe.hide } : {}), ...(recipe.order ? { order: recipe.order } : {}), ...(recipe.kept ? { kept: recipe.kept } : {}) },
  }
  return { page: rev.page, theme, direction }
}

/**
 * The page a recipe draws over the site's details, its theme and the studio direction that keeps the recipe. `fresh`
 * for a design newly chosen (or a page drawn so before): a full page with the mark. Without it the sections of the
 * pages drawn before, so a page live today never gains sections by itself.
 */
export async function drawDesign(site: ShowcaseSiteRow, recipe: DesignRecipe, fresh = false): Promise<Drawn | null> {
  if (recipe.id.startsWith(CUSTOM_DESIGN)) return drawCustom(site, recipe)
  const design = showcaseDesign(recipe.id)
  if (!design) return null
  const has = whatItHas(site)
  const page = await designPage(design.id, { has, use: recipe.use, hide: recipe.hide, ...(fresh ? { fill: FULL_PAGE } : {}), india: !abroad(site) })
  if (!page) return null
  const direction = designDirection(design, recipe.colours, { ...recipe, trade: siteTrade(site, fresh || undefined), has: needs(has) })
  const order = byOrder(page.order, id => versionOf(page.blocks[id])?.kind, recipe.order)
  return { page: { ...page, order, ...(fresh ? { settings: { ...page.settings, reading: READING } } : {}) }, theme: direction.theme, direction }
}

const NO_DESIGN: DesignResult = { ok: false, status: 409, error: 'Pick a design first.', code: 'no_design' }
const BUSY: DesignResult = { ok: false, status: 409, error: 'Your page is being made. Wait for it to finish first.', code: 'running' }

/** The recipe drawn and saved on the studio; a draft site takes the page at once (its preview link shows it). */
export async function wearDesign(site: ShowcaseSiteRow, session: StudioSession, recipe: DesignRecipe, fresh = freshPage(session.pages?.[SHOWCASE_PAGE_KEY])): Promise<DesignResult> {
  if (buildRunning(session)) return BUSY
  const was = recipeOf(session)?.id ?? ''
  // A paid design already worn is not drawn again: its row takes the owner's edits only when it leaves the studio.
  if (recipe.id.startsWith(CUSTOM_DESIGN) && was === recipe.id) return { ok: true, site, session }
  const drawn = await drawDesign(site, recipe, fresh)
  if (!drawn) return { ok: false, status: 422, error: 'That design could not be made for this site. Pick another.', code: 'not_drawn' }
  const saved = await updateStudioSession(session.id, {
    status: 'ready',
    pages: { ...session.pages, [SHOWCASE_PAGE_KEY]: drawn.page },
    theme: drawn.theme,
    direction: drawn.direction,
    directions: [drawn.direction],
    progress: { done: [SHOWCASE_PAGE_KEY], failed: [], total: 1, message: `Made from the ${drawn.direction.name} design`, at: new Date().toISOString() },
    error: null,
  })
  if (!saved) return { ok: false, status: 404, error: 'Your site could not be found. Reload the page.', code: 'gone' }
  if (site.status === 'draft') await copyStudioPage(site, saved).catch(err => console.warn('[showcase design] page not copied:', (err as Error).message))
  // A paid design leaving or coming back keeps what the owner left on it (showcase-custom/own.ts).
  if (!was.startsWith(CUSTOM_DESIGN) && !recipe.id.startsWith(CUSTOM_DESIGN)) return { ok: true, site, session: saved }
  const { ownDesignWorn } = await import('@controller/lib/showcase-custom/own')
  return { ok: true, site: (await ownDesignWorn(site, session, saved)) ?? site, session: saved }
}

/**
 * The worn design drawn again once the site has more or less than when it was drawn (pictures found, words or reviews
 * in): the same design, colours and choices, its sections in the versions that now fit. False when nothing changed.
 */
export async function refitDesign(site: ShowcaseSiteRow): Promise<boolean> {
  const session = await startShowcaseStudio(site.ownerId, site)
  const recipe = recipeOf(session)
  if (!recipe || recipe.id.startsWith(CUSTOM_DESIGN) || buildRunning(session)) return false
  if (recipe.has && recipe.has.join() === needs(whatItHas(site)).join()) return false
  return (await wearDesign(site, session, recipe)).ok
}

/** A design (and colour set) as the site's, as recipeFor makes it: hidden sections and order stay, a design comes back as left. */
export async function chooseDesign(site: ShowcaseSiteRow, designId: string, o: { colours?: string | null } = {}): Promise<DesignResult> {
  const session = await startShowcaseStudio(site.ownerId, site)
  const recipe = recipeFor(recipeOf(session), designId, o.colours)
  if (!recipe) return { ok: false, status: 404, error: 'That design does not exist.', code: 'no_such_design' }
  return wearDesign(site, session, recipe, true)
}

async function worn(site: ShowcaseSiteRow): Promise<{ session: StudioSession; recipe: DesignRecipe; design: ShowcaseDesign } | null> {
  const session = await startShowcaseStudio(site.ownerId, site)
  const recipe = recipeOf(session)
  const design = recipe ? showcaseDesign(recipe.id) : null
  return recipe && design ? { session, recipe, design } : null
}

const shownVersion = (page: PageDoc | undefined, kind: SectionKind) => (page ? page.order.map(id => versionOf(page.blocks[id])).find(v => v?.kind === kind) : undefined)

/** A section of the page in another version of its kind ('next': the one after the version shown), shown if it was hidden. */
export async function chooseSection(site: ShowcaseSiteRow, kind: SectionKind, version: string): Promise<DesignResult> {
  const w = await worn(site)
  if (!w) return NO_DESIGN
  const all = versionsFor(w.design.look, kind, whatItHas(site))
  const now = shownVersion(w.session.pages?.[SHOWCASE_PAGE_KEY], kind)?.id
  const pick = version === 'next' ? all[(all.findIndex(v => v.id === now) + 1) % Math.max(1, all.length)] : all.find(v => v.id === version)
  if (!pick) return { ok: false, status: 404, error: 'That section does not fit this site yet.', code: 'not_fit' }
  return wearDesign(site, w.session, { ...w.recipe, use: { ...w.recipe.use, [kind]: pick.id }, hide: (w.recipe.hide ?? []).filter(k => k !== kind) })
}

/** A kind out of the page or back in; the header, the opening and the contact section always show. */
export async function showSection(site: ShowcaseSiteRow, kind: SectionKind, shown: boolean): Promise<DesignResult> {
  if (!shown && KEPT_KINDS.includes(kind)) return { ok: false, status: 400, error: 'This section always shows.', code: 'always_shows' }
  const w = await worn(site)
  if (!w) return NO_DESIGN
  const hide = (w.recipe.hide ?? []).filter(k => k !== kind)
  return wearDesign(site, w.session, { ...w.recipe, hide: shown ? hide : [...hide, kind] })
}

/** Where a section goes: one place up (-1) or down (+1), first or last among the sections, or next to another kind. */
export type Place = -1 | 1 | 'first' | 'last' | { before: SectionKind } | { after: SectionKind }

/** The order with a kind at its new place, or null where it cannot go: the header stays first, the footer last, and "first" is after the opening. */
export function placed(order: SectionKind[], kind: SectionKind, to: Place): SectionKind[] | null {
  const pinned = (k?: SectionKind) => k === 'header' || k === 'footer'
  const i = order.indexOf(kind)
  if (i < 0 || pinned(kind)) return null
  const rest = order.filter(k => k !== kind)
  let at: number
  if (to === -1 || to === 1) at = !order[i + to] || pinned(order[i + to]) ? -1 : i + to
  else if (to === 'first') at = rest.findIndex(k => k !== 'header' && k !== 'opening')
  else if (to === 'last') at = rest.includes('footer') ? rest.indexOf('footer') : rest.length
  else if ('before' in to) at = to.before === 'header' ? -1 : rest.indexOf(to.before)
  else at = to.after === 'footer' || !rest.includes(to.after) ? -1 : rest.indexOf(to.after) + 1
  return at < 0 ? null : [...rest.slice(0, at), kind, ...rest.slice(at)]
}

/** A kind moved among the sections (placed); the page drawn once. */
export async function moveSection(site: ShowcaseSiteRow, kind: SectionKind, to: Place): Promise<DesignResult> {
  const w = await worn(site)
  if (!w) return NO_DESIGN
  const order = placed(sectionRows(w.design, w.recipe, w.session.pages?.[SHOWCASE_PAGE_KEY], whatItHas(site)).map(r => r.kind), kind, to)
  if (!order) return { ok: false, status: 400, error: 'That section cannot move there.', code: 'cannot_move' }
  return wearDesign(site, w.session, { ...w.recipe, order })
}

/** One word of the page, as the owner or a change wrote it ('' goes back to the neutral text); no AI, no new page. */
export async function setWord(site: ShowcaseSiteRow, key: WordKey, text: string, o: { typed?: boolean } = {}): Promise<ShowcaseSiteRow | null> {
  const spec = wordSpec(key)
  if (!spec) return null
  // On the site as it is now: what was saved while the text was written (words, pictures, services) stays.
  const now = (await getShowcaseById(site.id)) ?? site
  const words = cleanWords(now.content.words)
  const v = fitWord(text, spec.max)
  if (v) words[key] = v
  else delete words[key]
  // A text the owner typed stays when the words are written again; one written for them does not.
  const typed = (now.content.typed ?? []).filter(k => k !== key)
  if (v && o.typed) typed.push(key)
  return updateShowcase(site.id, { content: cleanContent({ ...now.content, words, typed }) })
}

// The design's sections in the page's order, hidden ones where they would be: the page's own version of a kind shown,
// the design's for one hidden.
function sectionRows(design: ShowcaseDesign, recipe: DesignRecipe, page: PageDoc | undefined, has: Need[]): DesignSectionState[] {
  const shown = new Map<SectionKind, { block: string; v: SectionVersion }>()
  for (const id of page?.order ?? []) {
    const v = versionOf(page!.blocks[id])
    if (v && !shown.has(v.kind)) shown.set(v.kind, { block: id, v })
  }
  const hidden = new Set(recipe.hide ?? [])
  const rows = designSections(design, { has, use: recipe.use, fill: FULL_PAGE })
    .filter(v => shown.has(v.kind) || hidden.has(v.kind))
    .map(v => {
      const s = shown.get(v.kind)
      const x = s?.v ?? v
      return { kind: x.kind, block: s?.block ?? '', version: x.id, label: x.label, hidden: !s, others: Math.max(0, versionsFor(x.look, x.kind, has).length - 1), words: wordsOfVersion(x.source) }
    })
  return byOrder(rows, r => r.kind, recipe.order)
}

/** The designs to offer: the worn one first, then those made for the trade whose needs the business meets. */
export function designChoices(trade: Trade, has: Need[], wornId?: string | null, kind?: TradeKind | null) {
  // The looks that fit the kind of business first, then the trade's designs.
  const score = (d: ShowcaseDesign) => (d.id === wornId ? 100 : 0) + (kind ? lookFit(kind, d.look) * 8 + (d.kinds?.includes(kind.id) ? 4 : 0) : 0) + (d.trades.includes(trade) ? 4 : 0) + (designFits(d, has) ? 2 : 0)
  return showcaseDesigns()
    .map((d, i) => ({ d, i, s: score(d) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map(({ d }) => ({ id: d.id, name: d.name, look: d.look, fits: designFits(d, has) }))
}

/** AI shows ("Write it for me", "Say what to change") while this much is left of the site's budget. */
export const AI_MIN_INR = 1

/** What the portal's design step shows of a site's page. `paid`: its own custom designs, offered first. */
export function designState(site: ShowcaseSiteRow, session: StudioSession, aiLeftInr: number, paid: { id: string; at: string }[] = []): ShowcaseDesignState {
  const recipe = recipeOf(session)
  const design = recipe ? showcaseDesign(recipe.id) : null
  const has = whatItHas(site)
  const trade = siteTrade(site)
  const own = cleanWords(site.content.words)
  return {
    design: recipe ? { id: recipe.id, colours: recipe.colours } : null,
    sections: design && recipe ? sectionRows(design, recipe, session.pages?.[SHOWCASE_PAGE_KEY], has) : [],
    words: wordsView(site.content.words, site.business, trade),
    written: WORD_KEYS.filter(k => !!own[k]),
    designs: [
      ...paid.map((o): DesignChoice => ({ id: o.id, name: 'Your own design', look: design?.look ?? 'glass', fits: true, own: { at: paid.length > 1 ? o.at : null } })),
      ...designChoices(trade, has, recipe?.id, businessKind(site)),
    ],
    colours: design ? LOOK_PALETTES[design.look].map(p => ({ id: p.id, name: p.name, primary: p.primary, accent: p.accent })) : [],
    preview: { session: session.id, page: SHOWCASE_PAGE_KEY },
    ai: aiLeftInr >= AI_MIN_INR,
  }
}
