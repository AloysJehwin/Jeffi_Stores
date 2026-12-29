import 'server-only'
import { RUPEE, fromMinor, minorUnits, priceChanged, toMoney, type Money, type WalletRate } from '@jeffi/pricing'
import { controlPlanePool } from '@/lib/tenant-registry'
import { walletCanPay } from '@/lib/payments/wallet'
import { runPaidGeneration } from '@/lib/ai/paid-generation'
import { ensureShowcaseWorkspace } from '@/lib/showcase/workspace'
import { itemPriceFor } from '@controller/lib/region/item-price'
import { chargedFields, inOwnCurrency, priceFields, priceView, priceWords, seenPrice, walletFields, walletMoney, type Charged } from '@controller/lib/showcase/price-view'
import { requestLocale } from '@controller/lib/showcase/request-locale'
import { holdCharge, walletCharge } from '@controller/lib/showcase/wallet-price'
import { sessionShowcase } from '@controller/lib/showcase-builder/site'
import { WALLET_URL } from '@controller/lib/showcase-builder/build'
import { CORRECTIONS_FREE_PER_WEEK, CORRECTIONS_WEEK_SQL } from './allowance'
import { funded } from './funded'
import { priceWhere } from './prices'
import type { StudioSession } from './sessions'

// AI corrections after the studio site is built (a section changed, a page designed again): CORRECTIONS_FREE_PER_WEEK
// free per owner per IST week across their studios (site_studio_corrections), platform-funded; past them each costs the
// price list's studio_change, held on the AI wallet and kept only when the change is saved (runPaidGeneration, flat).
// The client sends the per-correction price it showed; a charge it didn't expect is refused with price_changed.

export interface Correction {
  sessionId: string
  ownerId: string
  /** Free corrections taken from this week's allowance (given back when the work fails). */
  free: number
  /** What the wallet's ledger is charged when the work succeeds (₹); 0 = free. */
  chargeInr: number
  tenantId: string | null
  /** The charge as the owner saw it, when it is not in rupees. */
  own?: { charge: Money; rate: WalletRate; locale?: string }
}

export type CorrectionClaim = { ok: true; correction: Correction } | { ok: false; status: number; error: string; extra: Record<string, unknown> }

/** The runner's result: what fn returned and what the wallet was charged. */
export type CorrectionRun<T> = { result: T } & Charged

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Takes up to `units` of the owner's free corrections this week; returns how many it took. */
async function takeFree(ownerId: string, units: number): Promise<number> {
  const client = await controlPlanePool().connect()
  try {
    await client.query('BEGIN')
    await client.query(`INSERT INTO site_studio_corrections (owner_id, day) VALUES ($1, ${CORRECTIONS_WEEK_SQL}) ON CONFLICT DO NOTHING`, [ownerId])
    const r = await client.query<{ used: number }>(`SELECT used FROM site_studio_corrections WHERE owner_id = $1 AND day = ${CORRECTIONS_WEEK_SQL} FOR UPDATE`, [ownerId])
    const free = Math.min(units, Math.max(0, CORRECTIONS_FREE_PER_WEEK - Number(r.rows[0]?.used ?? 0)))
    if (free) await client.query(`UPDATE site_studio_corrections SET used = used + $2, updated_at = now() WHERE owner_id = $1 AND day = ${CORRECTIONS_WEEK_SQL}`, [ownerId, free])
    await client.query('COMMIT')
    return free
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

async function giveBack(ownerId: string, free: number): Promise<void> {
  if (!free) return
  await controlPlanePool()
    .query(`UPDATE site_studio_corrections SET used = GREATEST(0, used - $2), updated_at = now() WHERE owner_id = $1 AND day = ${CORRECTIONS_WEEK_SQL}`, [ownerId, free])
    .catch(err => console.warn('[studio] free correction not given back:', (err as Error).message))
}

/** A Showcase whose business has no workspace yet gets one on the first paid change, as on a redesign. */
async function madeWorkspace(s: StudioSession): Promise<string | null> {
  const site = s.product === 'showcase' ? await sessionShowcase(s) : null
  return site && (await ensureShowcaseWorkspace(site).catch(() => null))
}

const UNCHECKED = 'Your wallet could not be checked just now. Try again in a moment.'

/**
 * Claims a correction of `units` (COST): this week's free ones first, the rest at the price of one AI change each. A paid
 * one needs `seen` (the per-correction price the owner saw: { amount, currency }, or rupees as a number) and a wallet
 * that covers it; otherwise nothing is taken and the refusal says why.
 */
export async function claimCorrection(s: StudioSession, units: number, seen: unknown): Promise<CorrectionClaim> {
  const free = await takeFree(s.owner_id, units)
  const paid = units - free
  if (!paid) return { ok: true, correction: { sessionId: s.id, ownerId: s.owner_id, free, chargeInr: 0, tenantId: null } }
  let priced: Record<string, unknown> = {}
  const refuse = async (status: number, error: string, extra: Record<string, unknown>): Promise<CorrectionClaim> => {
    await giveBack(s.owner_id, free)
    return { ok: false, status, error, extra: { ...priced, ...extra } }
  }
  const [locale, where] = await Promise.all([requestLocale(), priceWhere(s).catch(() => null)])
  const each = where && (await itemPriceFor('studio_change', where).catch(() => null))
  if (!where || !each) return refuse(503, UNCHECKED, { code: 'wallet_unavailable' })
  const charge = fromMinor(minorUnits(each) * paid, each.currency)
  priced = { ...priceFields(each, locale), ...(charge.currency === RUPEE ? { chargeInr: charge.amount } : {}), charge: priceView(charge, locale) }
  const usedUp = free
    ? `Your free AI changes this week cover ${free} of the ${units} this counts as.`
    : `You have used this week's free AI change${CORRECTIONS_FREE_PER_WEEK === 1 ? '' : 's'}.`
  const costs = `This change costs ${priceWords(charge)} from your AI wallet${paid > 1 ? ` (${paid} × ${priceWords(each)})` : ''}.`
  if (priceChanged(seenPrice(seen), each)) return refuse(409, `${usedUp} ${costs}`, { code: 'price_changed' })
  const tenantId = where.tenantId ?? (await madeWorkspace(s))
  if (!tenantId)
    return refuse(402, `${usedUp} More changes cost ${priceWords(each)} each from an AI wallet, which you get once your store is approved. Come back on Monday for ${plural(CORRECTIONS_FREE_PER_WEEK, 'more free change')}.`, { code: 'wallet_low', topUpUrl: null })
  const taken = await walletCharge(tenantId, charge)
  const w = taken.ok ? await walletCanPay(tenantId, taken.inr).catch(() => null) : null
  if (!taken.ok || !w) return refuse(503, `${costs} ${UNCHECKED}`, { code: 'wallet_unavailable' })
  if (!w.ok) {
    const short = walletFields(w, taken.rate, locale)
    return refuse(402, `${usedUp} ${costs} Add ${priceWords(short.needed)} to your wallet to make it, or come back on Monday.`, {
      code: 'wallet_low',
      ...short,
      ...(taken.rate ? {} : { minBalanceInr: w.floor }),
      minBalance: priceView(walletMoney(w.floor, taken.rate), locale),
      topUpUrl: WALLET_URL,
    })
  }
  if (!(await holdCharge(tenantId, taken))) return refuse(503, `${costs} ${UNCHECKED}`, { code: 'wallet_unavailable' })
  return { ok: true, correction: { sessionId: s.id, ownerId: s.owner_id, free, chargeInr: taken.inr, tenantId, ...(taken.rate ? { own: { charge, rate: taken.rate, locale } } : {}) } }
}

/** Gives back a claim whose work never started. */
export const releaseCorrection = (c: Correction) => giveBack(c.ownerId, c.free)

/**
 * Runs the correction's AI work (and its save): platform-funded when free, else charged flat to the wallet and
 * refunded if fn throws. Free corrections come back when it fails. A wallet that can no longer hold the charge throws
 * PaidGenerationError before fn runs.
 */
export async function runCorrection<T>(c: Correction, budgetInr: number, label: string, fn: () => Promise<T>): Promise<CorrectionRun<T>> {
  try {
    if (!c.chargeInr || !c.tenantId) return { result: await funded(c.sessionId, budgetInr, fn), chargedInr: 0 }
    const r = await runPaidGeneration(
      { tenantId: c.tenantId, capInr: c.chargeInr, flat: { budgetInr }, ref: `studiofix:${c.sessionId}:${Date.now().toString(36)}`, label, feature: 'site_studio_correction' },
      fn
    )
    return { result: r.result, ...chargedFields(c.own?.charge ?? toMoney(c.chargeInr, RUPEE), r.chargedInr, c.own?.locale) }
  } catch (err) {
    await giveBack(c.ownerId, c.free)
    throw c.own ? inOwnCurrency(err, c.own.charge, c.own.rate, c.own.locale) : err
  }
}
