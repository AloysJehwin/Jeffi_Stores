import { SHOWCASE_REDESIGN_PRICE_INR } from '@/lib/showcase/types'

// The custom design's switch and terms. Off unless SHOWCASE_CUSTOM_DESIGN is on (1, true, on or yes): off, nothing
// offers it, its routes answer 404 and no stage runs.

export const customDesignOn = (): boolean => /^(1|true|on|yes)$/i.test((process.env.SHOWCASE_CUSTOM_DESIGN ?? '').trim())

/** What the owner pays, once, when the two openings are ready. */
export const CUSTOM_PRICE_INR = SHOWCASE_REDESIGN_PRICE_INR

/** The provider cost (₹) all AI of one design may spend: wishes, openings, the rest, the look check, the changes round. */
export function customBudgetInr(): number {
  const n = Number(process.env.SHOWCASE_CUSTOM_BUDGET_INR)
  return Number.isFinite(n) && n > 0 ? n : 130
}

/** Kept back while the rest of the page is drawn: the look check and its repairs (₹). */
export const LOOK_RESERVE_INR = 25

/** Kept back until the included round of changes is used (₹). */
export const CHANGES_RESERVE_INR = 18

/** Below this much left, the openings are not tried (each costs about ₹8 to ₹9). */
export const OPENINGS_MIN_INR = 12

/** Tries of a stage before the design counts as one that can't be made. */
export const MAX_TRIES = 3

/** A worker that said nothing for this long died with its process: the next look at the design resumes it. */
export const LEASE_SECS = 10 * 60

/** Up to this many wishes in the included round of changes. */
export const MAX_CHANGE_WISHES = 3
