import 'server-only'
import type { PageDoc } from '@jeffi/site-blocks'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import type { RevisionMade } from '@controller/lib/showcase-builder/revisions'
import type { CustomDesign, CustomLook, CustomOpening } from './types'

// What makes a custom design: each phase runs inside the design's budget (money.ts), so every AI call is checked
// against what is left before it starts.

export interface OpeningsMade {
  openings: CustomOpening[]
  brief: unknown
  plan: unknown
  answers: Record<string, unknown>
}

export interface LookMade {
  /** The page after its repairs; null when nothing was repaired. */
  page: PageDoc | null
  look: CustomLook
}

export interface Engine {
  /** The plan from the wishes and two clearly different openings. */
  openings(d: CustomDesign, site: ShowcaseSiteRow): Promise<OpeningsMade>
  /** The whole page in the chosen opening's style; at the budget's end the rest comes from the library. */
  rest(d: CustomDesign, site: ShowcaseSiteRow): Promise<RevisionMade>
  /** Measured, looked at, at most three sections repaired, looked at again. */
  look(d: CustomDesign, site: ShowcaseSiteRow): Promise<LookMade>
  /** The included round: up to three wishes at once. */
  changes(d: CustomDesign, site: ShowcaseSiteRow, wishes: string[]): Promise<{ page: PageDoc }>
}

const notYet = async (): Promise<never> => {
  throw new Error('the custom design engine is not built yet')
}

export const customEngine: Engine = { openings: notYet, rest: notYet, look: notYet, changes: notYet }
