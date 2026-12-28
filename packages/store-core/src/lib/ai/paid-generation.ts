import { trueUp } from '@jeffi/wallet'
import { query } from '@/lib/shared/db'
import { controlPlanePool, lookupTenantContextById } from '@/lib/tenant-registry'
import { resolveTenant, runWithTenantContext, type TenantContext } from '@/lib/tenancy/tenant-context'
import { runPlatformFunded } from './billing'
import { loadMargins, marginFactor } from '@/lib/billing/margins'
import { metered, runMetered } from './cost-meter'
import { noteHoldError, openHold, recordHoldCost, settleHold, staleHolds, type HoldTerms, type OpenHold, type Settlement } from './generation-holds'

// AI generations the owner pays for: a site's full generations after its free first one. The cap is held on the
// tenant's AI wallet (control plane) before the AI starts, and the hold recorded (./generation-holds.ts); the AI runs
// on a provider-cost budget of cap / margin and stops there, keeping what it built, checkpointing its cost on the hold;
// then the hold is trued-up to provider cost × margin, never above the cap. A hold its run never settled (the process
// died) is settled the same way on the checkpointed cost by sweepStaleHolds. A flat-priced generation (a Showcase
// redesign) keeps its whole hold when it succeeds and none when it fails; it checkpoints no cost, so the sweep refunds
// one whose process died. Each AI call is logged at price 0 under the generation's wallet_ref and one ai_usage row
// carries the charge, in the request's store database or, when there is none (the ecom console, a services tenant),
// the platform's. A site's free first generation runs through runFreeGeneration on the same meter, paid by the platform.

const round2 = (n: number) => Math.round(n * 100) / 100

/** Provider cost × this is what a generation charges: the AI margin every AI call carries (controller › Pricing,
 *  3× by default); the last loaded value, so call loadMargins() first. */
export function aiRegenMargin(): number {
  return marginFactor('ai')
}

// The provider cost a whole-site build may spend.
const SITE_AI_BUDGET_INR = 1000
/** A whole-site build charges provider cost × this, not the AI margin: 50% on top (founder, 2026-12-20). GST is paid
 *  on the wallet top-up (lib/billing/topup-amounts.ts), so it is never added here. */
export const SITE_REGEN_MARGIN = 1.5

/** The most a store's paid whole-site generation charges (env SITE_REGEN_CAP_INR, default ₹1,500: ₹1,000 of AI at SITE_REGEN_MARGIN). */
export function siteRegenCapInr(): number {
  const n = Number(process.env.SITE_REGEN_CAP_INR)
  return Number.isFinite(n) && n > 0 ? n : Math.round(SITE_AI_BUDGET_INR * SITE_REGEN_MARGIN)
}

/** What a generation charges: provider cost × margin to the paisa, never more than the cap. */
export function generationCharge(costInr: number, capInr: number, margin = aiRegenMargin()): number {
  const cost = Number.isFinite(costInr) && costInr > 0 ? costInr : 0
  return Math.min(round2(capInr), round2(cost * margin))
}

export type GenerationKind = 'store_site'

// Typical provider cost (₹) of one generation at the gateway's prices. A store site is the AI Site Studio pipeline
// (Site Builder's redesign, lib/site/studio/redesign.ts): a plan, the product card and 20–25 pages (51–63 sections on
// the stored plans) written on Opus at ₹8.2 a call, 1.3 calls a section in the measured build (₹333 for 11 pages) to
// 1.8 (studio/cost.ts), plus ~₹35: ₹580–₹965. Business pages add ~₹100. Pictures add up to six draft images. Only for
// the UI's range: the charge is what the run cost.
const TYPICAL_COST_INR: Record<GenerationKind, [number, number]> = { store_site: [600, 950] }
const PICTURES_COST_INR: [number, number] = [2, 40]

/** A typical charge for the UI ("About ₹low–₹high"), in whole rupees, never above the cap. */
export function estimateGeneration(kind: GenerationKind, opts: { images?: boolean; capInr?: number } = {}): { lowInr: number; highInr: number; capInr: number } {
  const capInr = opts.capInr ?? siteRegenCapInr()
  const margin = SITE_REGEN_MARGIN
  const [lo, hi] = TYPICAL_COST_INR[kind]
  const [plo, phi] = opts.images ? PICTURES_COST_INR : [0, 0]
  const at = (cost: number) => Math.min(capInr, Math.round(cost * margin))
  return { lowInr: at(lo + plo), highInr: at(hi + phi), capInr }
}

/** A paid generation that did not start: the wallet can't hold the cap (402), its ref already ran (409), or the owner
 *  hadn't seen its price, e.g. was shown it as free (409 price_changed: show the price and ask again). */
export class PaidGenerationError extends Error {
  readonly status: 402 | 409
  constructor(
    readonly code: 'wallet_low' | 'duplicate' | 'price_changed',
    message: string,
    readonly balanceInr = 0,
    readonly neededInr = 0,
    readonly capInr = 0
  ) {
    super(message)
    this.name = 'PaidGenerationError'
    this.status = code === 'wallet_low' ? 402 : 409
  }

  /** The JSON a route answers with, at `status`. */
  body() {
    return { error: this.message, code: this.code, balanceInr: this.balanceInr, neededInr: this.neededInr, capInr: this.capInr }
  }
}

export interface PaidGeneration {
  /** Whose AI wallet pays: the store's, the services tenant's or Jeffi Stores' id. */
  tenantId: string
  /** The most it can charge (₹); this much is held on the wallet while it runs. */
  capInr: number
  /** Unique per generation, at most 58 characters: the ledger entry is aigen:<ref>, and a ref that already ran is refused. */
  ref: string
  /** For the owner: the ledger note is 'AI: <label>'. */
  label: string
  /** Charge provider cost × this (default: the AI margin). */
  margin?: number
  /** ai_usage feature of the charge row (default 'site_generation'). */
  feature?: string
  /** A flat price: the whole cap is charged when fn succeeds and nothing when it throws, whatever the AI used; the AI
   *  stops at `budgetInr` of provider cost (any cost above the cap is the platform's). */
  flat?: { budgetInr: number }
  /** Hears the run's provider cost as it grows (the caller's own record of it). */
  onCost?: (costInr: number) => void
}

const both = (a?: (n: number) => void, b?: (n: number) => void) => (a && b ? (n: number) => (a(n), b(n)) : (a ?? b))

export interface PaidGenerationResult<T> {
  /** What the wallet was charged (₹). */
  chargedInr: number
  /** What the AI cost the platform (₹, provider cost as the gateway reports it). */
  costInr: number
  result: T
}

/**
 * Runs `fn` as a generation the owner pays for. Throws PaidGenerationError before anything runs when the wallet can't
 * hold `capInr`. AI calls inside `fn` stop once capInr / margin of provider cost is spent (lib/site/agent.ts and the
 * studio's chat() check the budget). If `fn` throws, the error comes back out after the true-up: nothing spent is
 * refunded in full, otherwise what was spent is charged; a `flat` one is refunded in full either way. Call it from a
 * request without a services tenant's database scope (the ecom console), so each call's usage row lands in the
 * platform's database:
 *
 *   const { chargedInr, result } = await runPaidGeneration(
 *     { tenantId, capInr: SHOWCASE_REDESIGN_PRICE_INR, flat: { budgetInr: 100 }, ref: `showcase:${site.id}:${run}`, label: 'Showcase redesign', feature: 'showcase_generation' },
 *     () => designAndSavePage(...)
 *   )
 */
export async function runPaidGeneration<T>(g: PaidGeneration, fn: () => Promise<T>): Promise<PaidGenerationResult<T>> {
  const capInr = round2(g.capInr)
  const walletRef = `aigen:${g.ref}`
  if (!(capInr > 0) || !g.ref || walletRef.length > 64) throw new Error('runPaidGeneration needs a positive capInr and a ref of 1 to 58 characters')
  if (g.flat && !(g.flat.budgetInr > 0)) throw new Error('A flat-priced generation needs a positive budgetInr')
  await loadMargins()
  const margin = g.margin ?? aiRegenMargin()
  const note = `AI: ${g.label}`
  const feature = (g.feature ?? 'site_generation').slice(0, 64)
  const tenant = await resolveTenant().catch(() => null)
  const hold = await openHold({ tenantId: g.tenantId, capInr, walletRef, note, margin, feature, usageDb: tenant?.infra?.rdsEndpoint ? 'store' : 'platform' })
  if (!hold.ok) {
    const more = `Your AI wallet needs ₹${hold.needed.toFixed(2)} more`
    throw new PaidGenerationError(
      'wallet_low',
      g.flat ? `${more}: this costs ₹${capInr}.` : `${more}: ₹${capInr} is held while the AI works, and what it doesn't use comes back.`,
      hold.balance,
      hold.needed,
      capInr
    )
  }
  if (!hold.charged) throw new PaidGenerationError('duplicate', 'This generation has already run.', hold.balance, 0, capInr)

  let costInr = 0
  let out: { ok: true; result: T } | { ok: false; error: unknown }
  try {
    const result = await runMetered(
      g.flat ? g.flat.budgetInr : capInr / margin,
      async () => {
        try {
          return await runPlatformFunded(walletRef, Infinity, fn, walletRef)
        } finally {
          costInr = metered()?.costInr ?? 0
        }
      },
      both(!g.flat ? costCheckpoint(g.tenantId, walletRef) : undefined, g.onCost)
    )
    out = { ok: true, result }
  } catch (error) {
    out = { ok: false, error }
  }

  const flatInr = out.ok ? capInr : 0
  const s = await settleRun(g.tenantId, walletRef, { costInr, capInr, margin }, note, g.flat ? () => flatInr : chargeOf, !g.flat)
  // A true-up that kept failing leaves the whole hold charged until the sweep settles it: say so.
  const chargedInr = s?.chargedInr ?? capInr
  // When the sweep settled it first, the sweep wrote the charge row.
  if (s?.by === 'run' && chargedInr > 0) {
    await recordCharge(tenant, feature, walletRef, g.ref, chargedInr).catch(err => console.warn('[paid-generation] charge row failed:', (err as Error).message))
  }
  if (!out.ok) throw out.error
  return { chargedInr, costInr, result: out.result }
}

/** A site's free first full generation: the platform pays (usage logged as platform:<label>) and the AI stops once
 *  `budgetInr` of provider cost is spent. Returns what it cost the platform. */
export async function runFreeGeneration<T>(label: string, budgetInr: number, fn: () => Promise<T>): Promise<{ costInr: number; result: T }> {
  let costInr = 0
  const result = await runMetered(budgetInr, async () => {
    try {
      return await runPlatformFunded(label, Infinity, fn)
    } finally {
      costInr = metered()?.costInr ?? 0
    }
  })
  return { costInr, result }
}

const chargeOf = (t: HoldTerms) => generationCharge(t.costInr, t.capInr, t.margin)

// Settles the run's own hold at charge(run), retrying briefly; null when it could not (the hold stands until the sweep
// settles it).
async function settleRun(tenantId: string, walletRef: string, run: HoldTerms, note: string, charge: (t: HoldTerms) => number, keepCost: boolean): Promise<Settlement | null> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const s = await settleHold(tenantId, walletRef, 'run', charge, run.costInr)
      if (s) return s
      // No hold recorded: true the debit up directly.
      const chargedInr = charge(run)
      await trueUp({ tenantId, amountInr: chargedInr, externalRef: walletRef, note })
      return { chargedInr, costInr: run.costInr, by: 'run', now: true }
    } catch (err) {
      if (attempt === 3) {
        console.error(`[paid-generation] true-up failed: ${walletRef} of tenant ${tenantId} stays held at ₹${run.capInr} until the ai_hold_sweep cron settles it`, (err as Error).message)
        // So the sweep charges the whole run, not its last checkpoint; a flat run's hold keeps no cost, so it is refunded.
        if (keepCost) await recordHoldCost(tenantId, walletRef, run.costInr).catch(() => {})
        return null
      }
      await new Promise(r => setTimeout(r, 1000 * attempt))
    }
  }
  return null
}

// Writes the run's provider cost to its hold as it grows: one write at a time, the latest total winning.
function costCheckpoint(tenantId: string, walletRef: string): (costInr: number) => void {
  let latest = 0
  let writing = false
  return costInr => {
    latest = costInr
    if (writing) return
    writing = true
    void (async () => {
      for (let written = 0; written < latest; ) {
        written = latest
        await recordHoldCost(tenantId, walletRef, written).catch(err => console.warn('[paid-generation] cost checkpoint failed:', (err as Error).message))
      }
      writing = false
    })()
  }
}

const CHARGE_SQL = `INSERT INTO ai_usage (feature, capability, provider, model, cost_inr, price_inr, wallet_ref, status, ref)
                    VALUES ($1, 'text', 'platform', 'generation', 0, $2, $3, 'ok', $4)`

// The charge as one ai_usage row (each call was logged at price 0). A services tenant's context has no database of its
// own, so its row goes to the platform's; otherwise the request's (a store's, or the platform's with no tenant).
async function recordCharge(tenant: TenantContext | null, feature: string, walletRef: string, ref: string, chargedInr: number): Promise<void> {
  const params = [feature, chargedInr, walletRef, ref.slice(0, 128)]
  if (tenant && !tenant.infra?.rdsEndpoint) await controlPlanePool().query(CHARGE_SQL, params)
  else await query(CHARGE_SQL, params)
}

// The sweep's charge row, in the database its run logged the calls in.
async function sweepChargeRow(h: OpenHold, chargedInr: number): Promise<void> {
  const params = [h.feature, chargedInr, h.walletRef, h.walletRef.slice('aigen:'.length, 'aigen:'.length + 128)]
  if (h.usageDb === 'platform') {
    await controlPlanePool().query(CHARGE_SQL, params)
    return
  }
  const ctx = await lookupTenantContextById(h.tenantId)
  if (!ctx) throw new Error(`no tenant ${h.tenantId}`)
  await runWithTenantContext(ctx, () => query(CHARGE_SQL, params))
}

/** How long a hold stays open before the sweep settles it: far longer than any run. */
export const STALE_HOLD_MS = 2 * 60 * 60 * 1000

export interface HoldSweep {
  settled: { tenantId: string; walletRef: string; costInr: number; chargedInr: number; refundedInr: number }[]
  failed: { tenantId: string; walletRef: string; capInr: number; error: string; firstFailure: boolean }[]
}

/**
 * Settles paid-generation holds still open STALE_HOLD_MS after they were taken (their run's process died): charges the
 * provider cost the run checkpointed × the hold's margin, never above the cap, refunds the rest and writes the charge
 * row. A flat-priced run checkpoints nothing, so its hold is refunded in full. A hold its run settles meanwhile is left
 * alone. The controller's ai_hold_sweep cron, every 15 min.
 */
export async function sweepStaleHolds(olderThanMs = STALE_HOLD_MS): Promise<HoldSweep> {
  const out: HoldSweep = { settled: [], failed: [] }
  for (const h of await staleHolds(olderThanMs)) {
    try {
      const s = await settleHold(h.tenantId, h.walletRef, 'sweep', chargeOf)
      if (!s?.now) continue
      out.settled.push({ tenantId: h.tenantId, walletRef: h.walletRef, costInr: s.costInr, chargedInr: s.chargedInr, refundedInr: round2(h.capInr - s.chargedInr) })
      if (s.chargedInr > 0) {
        await sweepChargeRow(h, s.chargedInr).catch(err => console.error(`[ai-hold-sweep] ${h.walletRef} settled at ₹${s.chargedInr}; its charge row failed:`, (err as Error).message))
      }
    } catch (err) {
      const error = (err as Error)?.message || String(err)
      console.error(`[ai-hold-sweep] could not settle ${h.walletRef} of tenant ${h.tenantId}; ₹${h.capInr} stays held:`, error)
      out.failed.push({ tenantId: h.tenantId, walletRef: h.walletRef, capInr: h.capInr, error, firstFailure: !h.lastError })
      await noteHoldError(h.tenantId, h.walletRef, error).catch(() => {})
    }
  }
  return out
}
