import 'server-only'
import { RUPEE, inrOfMinor, minorUnits } from '@jeffi/pricing'
import { runPaidGeneration } from '@/lib/ai/paid-generation'
import { settleHold } from '@/lib/ai/generation-holds'
import { holdMeter, metered, runMetered } from '@/lib/ai/cost-meter'
import { runPlatformFunded } from '@/lib/ai/billing'
import { creditWallet, getWalletBalance } from '@/lib/payments/wallet'
import { controlPlanePool } from '@/lib/tenant-registry'
import { query } from '@/lib/shared/db'
import { holdCharge, walletCharge } from '@controller/lib/showcase/wallet-price'
import { takenAs } from './price'
import { addCustomSpend, markRefunded } from './store'
import { customBudgetInr } from './switch'
import type { CustomDesign, Price } from './types'

// The money of a custom design. The price the owner confirmed is held on their wallet while the two openings are made
// (runPaidGeneration, flat): taken when they are ready, given back in full when they are not, so each try has its own
// hold (showcase-custom:<id>:<try>) and a try starts only once the one before is settled at nothing. A hold counts the
// ledger's rupees, whatever the price's currency (showcase/wallet-price.ts). Once paid the design is never charged again:
// the rest, the look check and the changes round run platform-funded. One budget of our provider cost in rupees, never
// shown, holds all its AI (SHOWCASE_CUSTOM_BUDGET_INR): what is spent goes on the row as it grows (spent_inr) and every
// phase runs metered on what is left, so each AI call is checked first. A design that can't be made after it was paid is
// paid back once, exactly what was paid in the currency paid: the credit's ledger ref (refund:<hold ref>) is unique.

const round4 = (n: number) => Math.round(n * 10_000) / 10_000

/** The hold of one try: runPaidGeneration's ref (≤ 58 characters). */
export const holdRef = (id: string, attempt: number) => `showcase-custom:${id}:${attempt}`
export const walletRefOf = (ref: string) => `aigen:${ref}`
/** The refund's ledger ref, one per payment: refund:<hold ref> (≤ 64 characters). */
export const refundRef = (chargeRef: string) => `refund:${chargeRef}`

/** What is left of the design's budget. */
export function budgetLeft(spentInr: number): number {
  return Math.max(0, round4(customBudgetInr() - (Number.isFinite(spentInr) ? spentInr : 0)))
}

// The provider cost of one phase onto spent_inr as it grows: the increase since the last write, one write at a time.
function spendRecorder(id: string) {
  let sent = 0
  let latest = 0
  let chain: Promise<void> = Promise.resolve()
  const push = () => {
    chain = chain.then(async () => {
      const delta = round4(latest - sent)
      if (delta <= 0) return
      sent += delta
      await addCustomSpend(id, delta).catch(err => {
        sent -= delta
        console.warn('[showcase-custom] spend not recorded:', (err as Error)?.message)
      })
    })
  }
  return {
    onCost: (total: number) => {
      if (Number.isFinite(total) && total > latest) latest = total
      push()
    },
    flush: async () => {
      push()
      await chain
    },
  }
}

/** The wallet can't be charged in the price's currency just now: nothing ran and nothing was taken. */
export class NotCharged extends Error {}

/**
 * Runs `fn` (the openings) as the paid part: the price held while it runs, taken when it returns, given back when it
 * throws; the AI stops at what is left of the budget. Throws PaidGenerationError (wallet_low, duplicate) or NotCharged
 * before anything runs.
 */
export async function payForOpenings<T>(d: Pick<CustomDesign, 'id' | 'tenantId' | 'spentInr' | 'chargeRef'>, price: Price, fn: () => Promise<T>): Promise<{ charged: Price; result: T }> {
  if (!d.tenantId || !d.chargeRef) throw new Error('the design has no wallet or payment ref')
  const charge = await walletCharge(d.tenantId, price)
  if (!charge.ok || !(await holdCharge(d.tenantId, charge))) throw new NotCharged(charge.ok ? 'wallet_unavailable' : charge.code)
  const rec = spendRecorder(d.id)
  try {
    const r = await runPaidGeneration(
      {
        tenantId: d.tenantId,
        capInr: charge.inr,
        flat: { budgetInr: Math.max(0.01, budgetLeft(d.spentInr)) },
        ref: d.chargeRef,
        label: 'Custom design of your site',
        feature: 'showcase_custom',
        onCost: rec.onCost,
      },
      fn
    )
    return { charged: takenAs(price, r.chargedInr), result: r.result }
  } finally {
    await rec.flush()
  }
}

/** Runs `fn` after the payment: platform-funded, logged under the payment's ref, on what is left of the budget less `keepInr`. */
export async function runOnBudget<T>(d: Pick<CustomDesign, 'id' | 'spentInr' | 'chargeRef'>, fn: () => Promise<T>, keepInr = 0): Promise<T> {
  const rec = spendRecorder(d.id)
  try {
    return await runMetered(
      Math.max(0, budgetLeft(d.spentInr) - keepInr),
      () => runPlatformFunded(`showcase-custom:${d.id}`, Infinity, fn, d.chargeRef ? walletRefOf(d.chargeRef) : undefined),
      rec.onCost
    )
  } finally {
    await rec.flush()
  }
}

/**
 * Before an AI call made outside the studio's chat() (which checks for itself): holds `estimateInr` of what is left,
 * or null when that is not there; call the release once the call has answered.
 */
export function holdBudget(estimateInr: number): (() => void) | null {
  const m = metered()
  if (m && m.remainingInr < estimateInr) return null
  return holdMeter(estimateInr)
}

type UsageDb = 'store' | 'platform'
export type HoldState = { state: 'none' } | { state: 'open'; usageDb: UsageDb } | { state: 'settled'; amount: number; usageDb: UsageDb }

/** Where the payment of one try stands on the wallet; `amount` is the ledger's rupees. */
export async function holdState(tenantId: string, ref: string): Promise<HoldState> {
  const r = await controlPlanePool().query(`SELECT settled_by, charged_inr, usage_db FROM ai_wallet_holds WHERE tenant_id = $1 AND external_ref = $2`, [tenantId, walletRefOf(ref)])
  const h = r.rows[0]
  if (!h) return { state: 'none' }
  const usageDb: UsageDb = h.usage_db === 'store' ? 'store' : 'platform'
  return h.settled_by ? { state: 'settled', amount: Number(h.charged_inr) || 0, usageDb } : { state: 'open', usageDb }
}

const CHARGE_SQL = `INSERT INTO ai_usage (feature, capability, provider, model, cost_inr, price_inr, wallet_ref, status, ref)
                    VALUES ('showcase_custom', 'text', 'platform', 'generation', 0, $1, $2, 'ok', $3)`

// The price's row in the usage log, where the run logged its calls (as runPaidGeneration's own charge row).
async function usageRow(usageDb: UsageDb, amount: number, walletRef: string, ref: string): Promise<void> {
  const params = [amount, walletRef, ref.slice(0, 128)]
  await (usageDb === 'store' ? query(CHARGE_SQL, params) : controlPlanePool().query(CHARGE_SQL, params)).catch(err =>
    console.warn('[showcase-custom] usage row failed:', (err as Error)?.message)
  )
}

/**
 * Settles a try's hold whose run died: the price taken when its openings were saved (`made`), else given back. The
 * rupees the ledger gave; 0 when there was no hold.
 */
export async function settleDeadTry(tenantId: string, ref: string, made: boolean): Promise<number> {
  const h = await holdState(tenantId, ref)
  if (h.state === 'none') return 0
  const s = await settleHold(tenantId, walletRefOf(ref), made ? 'run' : 'sweep', t => (made ? t.capInr : 0))
  if (!s) return 0
  if (s.now && s.chargedInr > 0) await usageRow(h.usageDb, s.chargedInr, walletRefOf(ref), ref)
  return s.chargedInr
}

export type Refund = 'refunded' | 'already' | 'nothing' | 'failed'

/** Pays back exactly what was paid, once, whoever asks and however often; the row records it. */
export async function refundOnce(d: Pick<CustomDesign, 'id' | 'tenantId' | 'charged' | 'chargeRef'>): Promise<Refund> {
  const paid = d.charged
  if (!d.tenantId || !paid || !(paid.amount > 0)) return 'nothing'
  // Rupees into the rupee ledger, another currency into a wallet shown in it: anything else waits for a person.
  const own = paid.currency !== RUPEE
  const w = await getWalletBalance(d.tenantId).catch(() => null)
  const ledger = w?.currency?.trim().toUpperCase()
  const holds = own && ledger === RUPEE ? (w?.shown?.currency ?? ledger) : ledger
  if (!w || ledger !== RUPEE || holds !== paid.currency) {
    console.error(`[showcase-custom] refund of ${d.id} waits: paid in ${paid.currency}, the wallet holds ${holds ?? 'nothing readable'}`)
    return 'failed'
  }
  const minor = minorUnits(paid)
  const amountInr = own && w.shown ? inrOfMinor(minor, w.shown) : paid.amount
  const ref = refundRef(d.chargeRef ?? `showcase-custom:${d.id}`)
  const r = await creditWallet({
    tenantId: d.tenantId, amountInr, category: 'ai', externalRef: ref, note: 'Custom design of your site could not be made: paid back',
    ...(own ? { own: { currency: paid.currency, minor } } : {}),
  })
  if (!r.ok) {
    console.error(`[showcase-custom] refund of ${d.id} failed:`, r.error)
    return 'failed'
  }
  await markRefunded(d.id)
  if (r.credited) {
    const h = d.chargeRef ? await holdState(d.tenantId, d.chargeRef).catch(() => null) : null
    await usageRow(h && h.state !== 'none' ? h.usageDb : 'platform', -(own && h?.state === 'settled' ? h.amount : amountInr), ref, d.chargeRef ?? d.id)
  }
  return r.credited ? 'refunded' : 'already'
}
