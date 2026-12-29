import 'server-only'
import { updateShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import type { ShowcaseWords } from '@/lib/showcase/words'
import type { StudioSession } from '@controller/lib/site-studio/sessions'
import { revisedSite } from '@controller/lib/showcase-builder/revisions'
import { keepShowing } from './apply'
import { ownDesignId, ownIdOf, recipeIdOf } from './recipe'
import { getCustom, move, takenCustoms } from './store'
import type { CustomDesign } from './types'

// A paid custom design is never lost: from its take-over on its row keeps it, and the design list wears it again
// ('custom:<revision id>', read by showcase-builder/design.ts). A design put on the studio over it, or it over another,
// keeps what leaves the site as the owner left it. Not behind the switch: what was paid for stays wearable.

const kept = (d: CustomDesign) => d.stage === 'taken' || (d.stage === 'changing' && d.custom.changes?.from === 'taken')

/** The site's taken custom designs, newest first: the design list offers them first, as "Your own design". */
export async function ownDesigns(siteId: string): Promise<{ id: string; at: string }[]> {
  const list = await takenCustoms(siteId)
  return list.filter(d => d.page && d.theme).map(d => ({ id: ownDesignId(d), at: d.readyAt ?? d.createdAt }))
}

async function ownOf(site: ShowcaseSiteRow, recipeId: string | null): Promise<CustomDesign | null> {
  const id = ownIdOf(recipeId)
  const d = id ? await getCustom(id) : null
  return d && d.siteId === site.id && kept(d) ? d : null
}

/**
 * The design list put a design on the studio (`before` and `after`: the studio either side). A custom design leaving
 * it is kept as the owner left it and the other design's words go back on the site; one coming back keeps those words
 * and brings its own. The site when its words changed, else null. No AI; never throws.
 */
export async function ownDesignWorn(site: ShowcaseSiteRow, before: StudioSession, after: StudioSession): Promise<ShowcaseSiteRow | null> {
  try {
    const was = recipeIdOf(before)
    const now = recipeIdOf(after)
    if (was === now) return null
    let words: ShowcaseWords | null = null
    const leaving = await ownOf(site, was)
    if (leaving) {
      await keepShowing(leaving, site, before)
      await move(leaving.id, { from: [leaving.stage], by: 'any', set: { custom: { live: 'other' } } })
      words = leaving.prior?.content?.words ?? null
    }
    const coming = await ownOf(site, now)
    if (coming) {
      await keepShowing(coming, words ? { ...site, content: { ...site.content, words } } : site, before)
      await move(coming.id, { from: [coming.stage], by: 'any', set: { custom: { live: 'new' } } })
      words = coming.content?.words ?? words
    }
    if (!words) return null
    return await updateShowcase(site.id, revisedSite(site, { business: undefined, content: { words } }))
  } catch (err) {
    console.warn('[showcase-custom] design change not kept:', ((err as Error)?.message || 'unknown error').slice(0, 300))
    return null
  }
}
