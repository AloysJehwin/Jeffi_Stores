import 'server-only'
import { StudioBudgetError } from '@/lib/site/studio/ai'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { funded } from '@controller/lib/site-studio/funded'
import { getStudioSession, type StudioSession } from '@controller/lib/site-studio/sessions'
import { startShowcaseStudio } from './studio'

// One budget for all the AI of a free Showcase site (words, services, questions, pictures, checks and changes), on its
// studio's spent_inr: never a new one per round, wish or job. At the limit the page stays as it is and all that needs no
// AI goes on. A paid custom design has its own (showcase-custom).

export const SHOWCASE_SITE_BUDGET_INR = 50

/** What is left of the site's budget on its studio; what a site made before this budget spent is set aside. */
export const leftOf = (s: Pick<StudioSession, 'spent_inr' | 'spent_before_inr'> | null | undefined) =>
  Math.max(0, SHOWCASE_SITE_BUDGET_INR - (Number(s?.spent_inr || 0) - Number(s?.spent_before_inr || 0)))

/** What is left of the site's budget, asked before every AI call of the site. */
export async function left(site: Pick<ShowcaseSiteRow, 'id' | 'ownerId'>): Promise<number> {
  return leftOf(await getStudioSession(site.ownerId, 'showcase', site.id))
}

/** fn on what is left of the site's budget (at most `max`), its spend added to the site's studio; StudioBudgetError when nothing is left. */
export async function siteFunded<T>(site: ShowcaseSiteRow, fn: () => Promise<T>, max = Infinity): Promise<T> {
  const session = await startShowcaseStudio(site.ownerId, site)
  const rest = leftOf(session)
  if (rest <= 0) throw new StudioBudgetError()
  return funded(session.id, Math.min(rest, max), fn)
}
