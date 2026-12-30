import 'server-only'
import { createHash } from 'crypto'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import type { Trade } from '@/lib/showcase/words'
import { designFits, lookFit, showcaseDesigns, type Need, type TradeKind } from '@/lib/site/themes/showcase'
import { LOOK_PALETTES } from '@/lib/site/themes/showcase/palettes'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { categoryName, kindPalette } from '@controller/lib/outreach/build/sketch-copy'
import { businessKind, recipeOf, siteTrade, chooseDesign, whatItHas, type DesignResult } from './design'
import { KIND_PALETTES, PALETTE_WORDS, STYLE_WORDS } from './look-words'
import { startShowcaseStudio } from './studio'

// A site's first design, by rules and without AI: a look they named, else a design made for the trade whose needs the
// business meets, in colours they named or that suit the kind of business, never the design and colours of the last
// twenty sites of its trade or its town (neighbours differ). The site's id breaks ties, so a pick does not wander.

export interface DesignPick {
  design: string
  colours: string
}

const tie = (seed: string, id: string) => parseInt(createHash('sha256').update(`${seed}:${id}`).digest('hex').slice(0, 8), 16)

export function pickDesign(o: { trade: Trade; business?: TradeKind | null; has: readonly Need[]; wish?: string | null; kind?: string | null; avoid?: DesignPick[]; seed: string }): DesignPick {
  const wish = o.wish ?? ''
  const look = STYLE_WORDS.find(([, re]) => re.test(wish))?.[0]
  const avoided = new Set((o.avoid ?? []).map(a => `${a.design}|${a.colours}`))
  const biz = o.business
  let best: { pick: DesignPick; score: number; tie: number } | null = null
  for (const d of showcaseDesigns()) {
    // Only the looks that fit the kind of business, unless they named another.
    const fit = biz ? lookFit(biz, d.look) : 0
    if (biz && !fit && d.look !== look) continue
    // A design made for some kinds (a sweet counter) only for them.
    if (d.kinds?.length && !(biz && d.kinds.includes(biz.id))) continue
    const ds = (look && d.look === look ? 200 : 0) + fit * 20 + (biz && d.kinds?.includes(biz.id) ? 10 : 0) + (d.trades.includes(o.trade) ? 6 : 0) + (designFits(d, o.has) ? 8 : 0) + (d.trades[0] === o.trade ? 2 : 0)
    for (const p of LOOK_PALETTES[d.look]) {
      const ps = (PALETTE_WORDS[p.id]?.test(wish) ? 32 : 0) + (o.kind && KIND_PALETTES[d.look]?.[o.kind] === p.id ? 2 : 0)
      const score = ds + ps - (avoided.has(`${d.id}|${p.id}`) ? 1000 : 0)
      const t = tie(o.seed, `${d.id}.${p.id}`)
      if (!best || score > best.score || (score === best.score && t < best.tie)) best = { pick: { design: d.id, colours: p.id }, score, tie: t }
    }
  }
  return best!.pick
}

/**
 * The kind of business (a palette id, sketch-copy.ts) the site's own facts name: its trade, else its services. A call
 * puts what it heard on the site first (build.ts), so the call and the portal pick from the same facts.
 */
// Pictures come by default (default-pictures.ts): a design that wants them is not passed over for lack of them.
const COMING: Need[] = ['photo', 'photos3']

export const siteKind = (site: Pick<ShowcaseSiteRow, 'business' | 'content'>): string | null =>
  kindPalette(categoryName(site.business.profession)) ?? kindPalette((site.content.services ?? []).map(s => s.title).join(', '))

/** The designs and colours of the last twenty other sites of the trade and of the town. */
export async function recentPicks(siteId: string, trade: Trade, city: string | null | undefined): Promise<DesignPick[]> {
  const r = await controlPlanePool().query<{ design: string | null; colours: string | null }>(
    `(SELECT s.direction->'design'->>'id' AS design, s.direction->'design'->>'colours' AS colours FROM site_studio_sessions s
       WHERE s.product = 'showcase' AND s.site_id IS DISTINCT FROM $1 AND s.direction->'design'->>'trade' = $2
       ORDER BY s.updated_at DESC LIMIT 20)
     UNION ALL
     (SELECT s.direction->'design'->>'id', s.direction->'design'->>'colours' FROM site_studio_sessions s JOIN showcase_sites w ON w.id = s.site_id
       WHERE s.product = 'showcase' AND s.site_id IS DISTINCT FROM $1 AND $3 <> '' AND lower(w.business->>'city') = $3 AND s.direction->'design' IS NOT NULL
       ORDER BY s.updated_at DESC LIMIT 20)`,
    [siteId, trade, (city ?? '').trim().toLowerCase()]
  )
  return r.rows.filter(x => x.design && x.colours).map(x => ({ design: x.design!, colours: x.colours! }))
}

/**
 * The site's first design, picked and worn at once: the same for the call and the portal from the same facts, in the
 * look they named (`wish`). A site that wears one, or has a page of its own (an earlier theme or AI design), keeps it
 * unless `replace`.
 */
export async function firstDesign(site: ShowcaseSiteRow, o: { wish?: string | null; replace?: boolean } = {}): Promise<DesignResult> {
  const session = await startShowcaseStudio(site.ownerId, site)
  if (!o.replace && (recipeOf(session) || session.pages?.[SHOWCASE_PAGE_KEY])) return { ok: true, site, session }
  const trade = siteTrade(site, true)
  const avoid = await recentPicks(site.id, trade, site.business.city).catch(err => (console.warn('[showcase design] recent picks not read:', (err as Error).message), []))
  const has = [...new Set([...whatItHas(site), ...COMING])]
  const pick = pickDesign({ trade, business: businessKind(site), has, wish: o.wish, kind: siteKind(site), avoid, seed: site.id })
  return chooseDesign(site, pick.design, { colours: pick.colours })
}
