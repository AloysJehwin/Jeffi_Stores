import { emptyDoc, normalizeDoc, pageRefKey, parsePageRefKey, topBlocks, type PageDoc, type PageKey, type PageRef, type SiteSurface } from '@jeffi/site-blocks'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { queryMany } from '@/lib/shared/db'
import { coreBlockFor } from './blocks'
import { CODE_SECTION } from './code/compile'
import { sitePacks } from './packs'
import { getSiteDraft, saveDraftPage } from './store'
import { withShared } from './studio/install'
import { THEME_PACK_PREFIX, parseThemeId } from './themes/catalog'
import { themeAvailability } from './themes/pages'

// A new look (a ready-made theme, a site pack) over an older one that had more pages: what the new one doesn't bring
// would keep the old design. Those layouts are emptied in the draft, and a layout without a block is not made
// (lib/site/page.ts), so the shop's built-in page stands in. Published versions stay, so an older one brings the page back.

export type LookLayout = Pick<PageRef, 'audience' | 'surface' | 'page'>

const SURFACES: SiteSurface[] = ['web', 'web_mobile']
const layoutKey = (r: LookLayout) => pageRefKey({ ...r, slug: '' })

// The shop has no page to stand in for these.
const KEPT = new Set<PageKey>(['home', 'header', 'footer'])

/** A page as the studio makes it: code sections, beside the page's own working block at most. Any other block is the merchant's. */
export function madeByStudio(doc: PageDoc, page: PageKey): boolean {
  const core = coreBlockFor(page)?.type
  const types = topBlocks(doc).map(b => b.type)
  return types.includes(CODE_SECTION) && types.every(t => t === CODE_SECTION || t === core)
}

/** What a look brings by its id (`theme:<style>.<palette>`, or a site pack's); null for one we don't have. */
export async function layoutsOf(packId: string): Promise<LookLayout[] | null> {
  if (packId.startsWith(THEME_PACK_PREFIX)) {
    const style = parseThemeId(packId.slice(THEME_PACK_PREFIX.length))?.style
    const keys = style && themeAvailability('store')[style]?.keys
    return keys ? withShared(keys as PageKey[]).flatMap(page => SURFACES.map(surface => ({ audience: 'store' as const, surface, page }))) : null
  }
  return sitePacks((await getStoreRegion()).isIndia).find(p => p.id === packId)?.pages ?? null
}

/** The studio's layouts the look doesn't bring, as this draft has them, else as they are live. */
export async function leftBehind(draftId: string, brings: LookLayout[]): Promise<PageRef[]> {
  const draft = await getSiteDraft(draftId)
  if (!draft) throw new Error('Draft not found')
  const audience = brings[0]?.audience ?? 'store'
  const live = await queryMany<{ surface: SiteSurface; page_key: PageKey; published_doc: PageDoc }>(
    `SELECT surface, page_key, published_doc FROM site_pages WHERE audience = $1 AND slug = ''`,
    [audience]
  )
  const docs = new Map<string, PageDoc>(live.map(r => [layoutKey({ audience, surface: r.surface, page: r.page_key }), r.published_doc]))
  for (const [key, doc] of Object.entries(draft.docs.pages ?? {})) docs.set(key, doc)
  const brought = new Set(brings.map(layoutKey))
  return [...docs].flatMap(([key, doc]) => {
    const ref = parsePageRefKey(key)
    if (!ref || ref.audience !== audience || ref.slug || brought.has(key) || KEPT.has(ref.page)) return []
    return madeByStudio(normalizeDoc(doc), ref.page) ? [ref] : []
  })
}

/** The pages that go back to the built-in one: the look has no layout of them at all. */
export async function pagesGoingBack(draftId: string, brings: LookLayout[]): Promise<PageKey[]> {
  const has = new Set(brings.map(b => b.page))
  return [...new Set((await leftBehind(draftId, brings)).map(r => r.page))].filter(p => !has.has(p))
}

/** Empties what the look left behind, in the draft. */
export async function clearLeftBehind(draftId: string, brings: LookLayout[], adminId: string | null): Promise<void> {
  for (const ref of await leftBehind(draftId, brings)) await saveDraftPage(draftId, ref, emptyDoc(), adminId)
}
