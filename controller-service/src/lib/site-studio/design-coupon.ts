import 'server-only'
import type { PoolClient } from 'pg'
import { controlPlanePool } from '@/lib/tenant-registry'
import { holdBenefit, markBenefitsUsed, ownerCoupons, type FittingBenefit } from '@controller/lib/platform-coupons/claims'
import { designPaid } from './allowance'
import { addDesignOrder, lockDesignPayments, markDesignPaid, type DesignPayment, type StudioSession } from './sessions'

// A coupon on a store's site design (./design-payment.ts): the newest order that wants its benefit holds it, the one that
// is paid uses it. An owner has one store studio, so every hold on a design's benefit is one of its orders'; the
// studio's row is locked while a hold moves, so two tabs take turns.

type Q = Pick<PoolClient, 'query'>

/** An order is handed out again for a day. */
export const OPEN_MS = 24 * 3600_000

const sameCoupon = (a: DesignPayment['coupon'], b: DesignPayment['coupon']) => a?.claimId === b?.claimId && a?.index === b?.index

/** The newest order still open for this design at this price with this coupon (the last day's). */
export const openOrder = (payments: DesignPayment[] | null | undefined, want: Pick<DesignPayment, 'kind' | 'inr' | 'coupon'>) =>
  [...(payments ?? [])]
    .reverse()
    .find(p => !p.payment && p.kind === want.kind && p.inr === want.inr && sameCoupon(p.coupon, want.coupon) && Date.now() - Date.parse(p.at) < OPEN_MS)

/** Null when a statement found the claim gone: the owner gave the coupon back in another tab. */
async function inTurn<T>(run: (q: Q) => Promise<T | null>): Promise<T | null> {
  const client = await controlPlanePool().connect()
  try {
    await client.query('BEGIN')
    const out = await run(client)
    await client.query(out === null ? 'ROLLBACK' : 'COMMIT')
    return out
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    if ((e as { code?: string }).code === '23503') return null
    throw e
  } finally {
    client.release()
  }
}

/** Holds a benefit for a payment of this studio, from the unpaid order that has it now, if one has. */
async function hold(payments: DesignPayment[], ref: string, fit: Pick<FittingBenefit, 'claimId' | 'index' | 'benefit'>, inr: { paid: number; off: number }, q: Q): Promise<string | null> {
  const has = (await q.query<{ ref: string }>(`SELECT ref FROM platform_coupon_uses WHERE claim_id = $1 AND benefit = $2 AND state = 'held'`, [fit.claimId, fit.index])).rows[0]?.ref
  const from = payments.some(p => !p.payment && p.order === has) ? has : undefined
  return holdBenefit({ claimId: fit.claimId, index: fit.index, benefit: fit.benefit, ref, from, listInr: inr.paid + inr.off, offInr: inr.off }, q)
}

/**
 * Holds the coupon for an order before its checkout opens, and records the order. Answers the order to pay: this one, or
 * the one another tab opened meanwhile for the same design. Null when the coupon went elsewhere or the design is paid for
 * by now: the price has changed.
 */
export function holdForOrder(sessionId: string, order: DesignPayment, fit: FittingBenefit): Promise<string | null> {
  return inTurn(async q => {
    const s = await lockDesignPayments(sessionId, q)
    const paid = designPaid(s)
    if (!s || paid === 'ai' || paid === order.kind) return null
    const known = s.design_payments.find(p => p.order === order.order) ?? openOrder(s.design_payments, order)
    if (known?.payment) return null
    const ref = (known ?? order).order
    if (!(await hold(s.design_payments, ref, fit, { paid: order.inr, off: fit.offInr }, q))) return null
    if (!known) await addDesignOrder(sessionId, order, q)
    return ref
  })
}

/** The order and the payment of a design that was free with a coupon. */
export const couponPayment = (f: Pick<FittingBenefit, 'claimId' | 'index'>) => `coupon:${f.claimId}:${f.index}`

/**
 * The coupon covers all that is due: in one step its benefit is used and the design is paid for, with an entry of ₹0
 * (`order`: couponPayment). Null when the coupon went elsewhere or the design is paid for by now.
 */
export function payByCoupon(sessionId: string, entry: DesignPayment, fit: FittingBenefit): Promise<StudioSession | null> {
  return inTurn(async q => {
    const s = await lockDesignPayments(sessionId, q)
    const paid = designPaid(s)
    if (!s || paid === 'ai' || paid === entry.kind) return null
    if (!(await hold(s.design_payments, entry.order, fit, { paid: 0, off: fit.offInr }, q)) || !(await markBenefitsUsed(entry.order, q))) return null
    await addDesignOrder(sessionId, entry, q)
    return markDesignPaid(sessionId, entry.order, entry.order, q)
  })
}

/**
 * The order is paid: the benefit it was priced with is used. A hold that moved on to a newer order, or was released,
 * comes back to it first; one another payment used by now stays there.
 */
export async function markCouponUsed(s: Pick<StudioSession, 'id' | 'owner_id' | 'design_payments'>, order: string): Promise<void> {
  const p = (s.design_payments ?? []).find(x => x.order === order)
  if (!p?.coupon || (await markBenefitsUsed(order))) return
  const { claimId, index, inr } = p.coupon
  const b = (await ownerCoupons(s.owner_id)).find(c => c.claimId === claimId)?.benefits[index]
  if (!b || b.state === 'used') return
  await inTurn(async q => {
    const row = await lockDesignPayments(s.id, q)
    if (!row || !(await hold(row.design_payments, order, { claimId, index, benefit: b.benefit }, { paid: p.inr, off: inr }, q))) return null
    return markBenefitsUsed(order, q)
  })
}

export interface DesignHold {
  order: string
  /** The studio the order is on; null when it is gone. */
  sessionId: string | null
  paid: boolean
}

/** Holds for the daily sweep: of an order paid for by now, or held for a week without a payment. */
export async function restingHolds(): Promise<DesignHold[]> {
  const r = await controlPlanePool().query<DesignHold>(
    `SELECT u.ref AS "order", s.id AS "sessionId", p.e->>'payment' IS NOT NULL AS paid
       FROM platform_coupon_uses u
       JOIN platform_coupon_claims c ON c.id = u.claim_id
       LEFT JOIN site_studio_sessions s ON s.owner_id = c.owner_id AND s.product = 'store'
       LEFT JOIN LATERAL jsonb_array_elements(s.design_payments) AS p(e) ON p.e->>'order' = u.ref
      WHERE u.kind = 'design' AND u.state = 'held' AND (p.e->>'payment' IS NOT NULL OR u.held_at < now() - interval '7 days')
      ORDER BY u.held_at LIMIT 200`
  )
  return r.rows
}
