import { AsyncLocalStorage } from 'async_hooks'

// Provider cost (₹, what the gateway reports it paid) of the AI calls made inside runMetered, against a budget. A site
// generation stops calling the AI once the budget is spent and is charged on this cost (ai/paid-generation.ts). Fed as
// each answer arrives: aiChat/aiChatStream (lib/shared/ai-client.ts) and image/video settle (billing.ts). Calls run in
// parallel each hold their most before they start (holdMeter), so together they can't run past the budget.

interface Meter {
  budgetInr: number
  costInr: number
  reservedInr: number
  onCost?: (costInr: number) => void
}

const meter = new AsyncLocalStorage<Meter>()

/** `onCost` hears the running total after each costed call (a paid generation checkpoints it on its hold). */
export function runMetered<T>(budgetInr: number, fn: () => Promise<T>, onCost?: (costInr: number) => void): Promise<T> {
  return meter.run({ budgetInr, costInr: 0, reservedInr: 0, onCost }, fn)
}

/** Adds one call's provider cost to the current meter; a no-op outside runMetered. */
export function meterAiCost(costInr: unknown): void {
  const m = meter.getStore()
  const n = Number(costInr)
  if (!m || !Number.isFinite(n) || n <= 0) return
  m.costInr += n
  m.onCost?.(m.costInr)
}

// Float sums of holds settle near, not at, zero.
const HELD_EPS = 1e-6

/**
 * Inside runMetered: holds `estimateInr` of the budget for a call about to run; the returned release frees it once the
 * call has answered (its cost reaches the meter through meterAiCost). A no-op outside runMetered.
 */
export function holdMeter(estimateInr: number): () => void {
  const m = meter.getStore()
  const n = Number(estimateInr)
  if (!m || !Number.isFinite(n) || n <= 0) return () => {}
  m.reservedInr += n
  let held = true
  return () => {
    if (!held) return
    held = false
    m.reservedInr = m.reservedInr - n < HELD_EPS ? 0 : m.reservedInr - n
  }
}

/** Inside runMetered: the provider cost so far, what calls in flight hold and what is left of the budget net of both; else null. */
export function metered(): { costInr: number; reservedInr: number; remainingInr: number } | null {
  const m = meter.getStore()
  return m
    ? {
        costInr: Math.round(m.costInr * 10000) / 10000,
        reservedInr: m.reservedInr,
        remainingInr: Math.max(0, m.budgetInr - m.costInr - m.reservedInr),
      }
    : null
}
