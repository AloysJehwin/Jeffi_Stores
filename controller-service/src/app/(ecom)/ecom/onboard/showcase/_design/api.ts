import type { ShowcaseDesignAction, ShowcaseDesignState } from '@/lib/site/themes/showcase/state'
import { isSectionKind } from '@/lib/site/themes/showcase/types'
import { LOAD_FAILED, StudioError, studioPost, studioUrl } from '../../_studio/api'

// The design step's side of the studio's Showcase design route (api/(ecom)/ecom/onboard/studio/showcase), through
// studioUrl so every call names this site (?product=showcase&site=).

/** What "Say what to change" did, in plain words: `noted` when no ready-made design can do it (kept for a custom one). */
export interface ChangeDone {
  ok: boolean
  said: string
  noted?: boolean
  /** `said` as a sentence of controller.ecom.showcase.design.done, for the owner's language. */
  message?: { key: string; values?: Record<string, string | number> }
}

type Translate = ((key: any, values?: Record<string, string | number>) => string) & { has: (key: any) => boolean }

/** What was done in the portal's language: its sentence when the portal has it (a section named in it too), else `said`. */
export function doneText(t: Translate, done: ChangeDone): string {
  const key = done.message?.key ? `showcase.design.done.${done.message.key}` : ''
  if (!key || !t.has(key)) return done.said
  const values = { ...done.message?.values }
  // i18n-keys: controller.ecom.showcase.design.kinds.*
  for (const k of ['section', 'other']) if (isSectionKind(values[k])) values[k] = t(`showcase.design.kinds.${values[k]}`)
  return t(key, values)
}

/** The page as the step shows it; after "Say what to change", also what was really done. */
export type DesignState = ShowcaseDesignState & { done?: ChangeDone }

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
