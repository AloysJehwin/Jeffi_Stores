import type { ShowcaseDesignAction, ShowcaseDesignState } from '@/lib/site/themes/showcase/state'
import { LOAD_FAILED, StudioError, studioPost, studioUrl } from '../../_studio/api'

// The design step's side of the studio's Showcase design route (api/(ecom)/ecom/onboard/studio/showcase), through
// studioUrl so every call names this site (?product=showcase&site=).

/** The page as the step shows it; after "Say what to change", also what was really done. */
export type DesignState = ShowcaseDesignState & { done?: string }

const PATH = 'showcase'
export const BUDGET_SPENT = 'budget'

export async function designGet(): Promise<DesignState> {
  const res = await fetch(studioUrl(PATH), { cache: 'no-store' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new StudioError(data.error || LOAD_FAILED, res.status, data.code, data)
  return data as DesignState
}

export const designPost = (action: ShowcaseDesignAction) => studioPost<DesignState>(PATH, action)

/** The site's AI budget is spent: the page stays as it is and everything without AI keeps working. */
export const isBudgetSpent = (e: unknown) => e instanceof StudioError && e.code === BUDGET_SPENT
