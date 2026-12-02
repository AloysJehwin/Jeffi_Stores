// AI billing: wallet pre-authorise and true-up, ai_usage write. A call is charged our cost × the AI margin (controller ›
// Pricing, lib/billing/margins.ts; 200% = 3× by default): the gateway's reported cost when it has one, else the price
// list's cost_inr for the units (estimates before a call, cache hits). price_inr on the list follows cost × margin.
// Contract: docs/plans/AI_MEDIA_PLATFORM_PLAN.md ("App billing"). The payer is billingTenantId() (or the
// runBilledTo tenant): every tenant, Jeffi Stores included, is debited on preauthorize and trued-up on
// settle, keyed idempotently by external_ref = 'ai:' || usage.id; an unlimited wallet never blocks but
// still records. Insufficient balance throws AiWalletError before any provider call (ensureWalletCanPay
// for text, vision, embeddings and speech, which are charged after the call).

import { AsyncLocalStorage } from 'async_hooks'
import { query, queryOne } from '@/lib/shared/db'
import { controlPlanePool } from '@/lib/tenant-registry'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { debit, trueUp } from '@jeffi/wallet'
import { walletCanPay } from '@/lib/payments/wallet'
import { aiFeatureLabel } from './feature-labels'
import { meterAiCost } from './cost-meter'
import { loadMargins, marginFactor } from '@/lib/billing/margins'

export type Capability = 'text' | 'embed' | 'vision' | 'image' | 'video' | 'audio'
export type UnitType = 'token_1k_in' | 'token_1k_out' | 'image' | 'video_second' | 'call' | 'audio_minute' | 'tts_1k_chars'

export interface UsageUnits {
  type: UnitType
  qty: number
  /** Price this unit from another provider/model's row (a post-step such as background removal). */
  provider?: string
  model?: string
}

export interface UsageInput {
  feature: string
  capability: Capability
  provider: string
  model: string
  units: UsageUnits[]
  costInr: number
  ref?: string
  actor?: string | null
  latencyMs?: number
  cache?: string | null
}

export class AiWalletError extends Error {
  status = 402 as const
  constructor(
    message: string,
    public balanceInr: number,
    public neededInr: number
  ) {
    super(message)
    this.name = 'AiWalletError'
  }
}

// Platform-funded AI (a new store's onboarding site build): usage is priced and logged as usual, marked
// wallet_ref 'platform:<label>', and never touches the store's wallet. The caller stops at the budget.
// A paid generation (ai/paid-generation.ts) passes its own walletRef: each call is logged under it at price 0,
// since the owner pays once, for the whole generation.
interface Funded {
  label: string
  budgetInr: number
  spentInr: number
  walletRef?: string
}
const funded = new AsyncLocalStorage<Funded>()

export function runPlatformFunded<T>(label: string, budgetInr: number, fn: () => Promise<T>, walletRef?: string): Promise<T> {
  return funded.run({ label, budgetInr, spentInr: 0, walletRef }, fn)
}

/** Inside runPlatformFunded: what is left of the budget and what was spent; else null. */
export function platformFunding(): { remainingInr: number; spentInr: number } | null {
  const f = funded.getStore()
  return f ? { remainingInr: Math.max(0, f.budgetInr - f.spentInr), spentInr: round4(f.spentInr) } : null
}

// Store work run outside the store's own request scope (the ecom console on the controller): usage is priced
// and charged to that store's wallet, and ai-client routes it with the store's provider order and cache partition.
const billedTo = new AsyncLocalStorage<string>()

export function runBilledTo<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
  return billedTo.run(tenantId, fn)
}

/** Inside runBilledTo: the store being billed; else null. */
export function billedTenantId(): string | null {
  return billedTo.getStore() ?? null
}

// Fails closed: a store whose tenant can't be resolved is never billed to the flagship.
const billingOwner = async () => billedTo.getStore() ?? (await billingTenantId())
const billedRef = (ref: string | null | undefined) => ref ?? (billedTo.getStore() ? `tenant:${billedTo.getStore()}` : null)

type PriceRow = { cost_inr: number; model: string }

// 5-min in-process price cache. Keyed by capability+unit_type (the lookup granularity below). A failed read is
// never cached: the last good list keeps serving, and with none the call fails.
const priceCache = new Map<string, { at: number; rows: Array<{ provider: string; model: string; cost_inr: number }> }>()
const PRICE_TTL_MS = 5 * 60_000

async function loadPrices(capability: Capability, unitType: UnitType): Promise<{ provider: string; model: string; cost_inr: number }[]> {
  const key = `${capability}:${unitType}`
  const cached = priceCache.get(key)
  if (cached && Date.now() - cached.at < PRICE_TTL_MS) return cached.rows
  const res = await controlPlanePool()
    .query<{ provider: string; model: string; cost_inr: string }>(
      `SELECT provider, model, cost_inr FROM ai_price_list
        WHERE active = true AND capability = $1 AND unit_type = $2
        ORDER BY provider, model`,
      [capability, unitType]
    )
    .catch(() => null)
  if (!res) {
    if (cached) return cached.rows
    throw new Error(`[ai-billing] ai_price_list unreadable for ${capability}/${unitType}`)
  }
  const rows = res.rows.map(r => ({ provider: r.provider, model: r.model, cost_inr: Number(r.cost_inr) }))
  priceCache.set(key, { at: Date.now(), rows })
  return rows
}

/** Test hook. */
export function __resetAiBillingCache(): void {
  priceCache.clear()
}

/** Our cost for one unit of {capability, provider, model, unit_type}. Falls back to the provider's '*' row, then to
 *  the dearest row for (capability, unit_type) (also used for provider 'auto', an estimate before routing), warning
 *  rather than failing the call. */
async function unitPrice(capability: Capability, provider: string, model: string, unitType: UnitType): Promise<PriceRow> {
  const rows = await loadPrices(capability, unitType)
  const exact = rows.find(r => r.provider === provider && r.model === model)
  if (exact) return { cost_inr: exact.cost_inr, model: exact.model }
  const providerAny = rows.find(r => r.provider === provider && r.model === '*')
  if (providerAny) return { cost_inr: providerAny.cost_inr, model: providerAny.model }
  const dearest = rows.reduce<(typeof rows)[number] | null>((m, r) => (!m || r.cost_inr > m.cost_inr ? r : m), null)
  if (dearest) {
    if (provider !== 'auto') console.warn(`[ai-billing] no price row for ${capability}/${provider}/${model}/${unitType}; using ${dearest.provider}/${dearest.model}`)
    return { cost_inr: dearest.cost_inr, model: dearest.model }
  }
  console.warn(`[ai-billing] no price row for ${capability}/${provider}/${model}/${unitType}; charging 0`)
  return { cost_inr: 0, model: '*' }
}

/** Our cost for units from the price list's cost_inr (estimates, cache hits, voice calls outside the gateway). */
export async function costOfUnits(capability: Capability, provider: string, model: string, units: UsageUnits[]): Promise<number> {
  let total = 0
  for (const u of units) {
    const p = await unitPrice(capability, u.provider ?? provider, u.model ?? model, u.type)
    total += (p.cost_inr || 0) * (u.qty || 0)
  }
  return total
}

const round4 = (n: number) => Math.round(n * 10000) / 10000

/** What a call is charged: costInr (the gateway's figure) × the AI margin, or, with no cost (an estimate, a cache hit),
 *  the price list's cost for the units × the margin. */
async function priceUnits(capability: Capability, provider: string, model: string, units: UsageUnits[], costInr = 0): Promise<number> {
  await loadMargins()
  const cost = costInr > 0 ? costInr : await costOfUnits(capability, provider, model, units)
  return round4(cost * marginFactor('ai'))
}

/** What recordUsage charges the wallet for a call (0 inside a paid generation); writes nothing. */
export async function aiChargeInr(capability: Capability, provider: string, model: string, units: UsageUnits[], costInr = 0): Promise<number> {
  return funded.getStore()?.walletRef ? 0 : priceUnits(capability, provider, model, units, costInr)
}

/** Pre-authorise an AI call: insert ai_usage(pending), estimate price, debit the wallet keyed to
 *  'ai:' || id. */
export async function preauthorize(
  input: Omit<UsageInput, 'costInr' | 'units'> & { estimateUnits: UsageUnits[] }
): Promise<{ usageId: string; priceInr: number }> {
  const f = funded.getStore()
  const ownerId = f ? '' : await billingOwner()
  const estimated = f?.walletRef ? 0 : await priceUnits(input.capability, input.provider, input.model, input.estimateUnits)

  const row = await queryOne<{ id: string }>(
    `INSERT INTO ai_usage (feature, capability, provider, model, units, cost_inr, price_inr, wallet_ref, status, ref, actor)
     VALUES ($1,$2,$3,$4,$5::jsonb, 0, $6, NULL, 'pending', $7, $8)
     RETURNING id`,
    [input.feature, input.capability, input.provider, input.model, JSON.stringify(input.estimateUnits), estimated, billedRef(input.ref), input.actor ?? null]
  )
  const usageId = row!.id
  const walletRef = `ai:${usageId}`

  if (f) {
    await query(`UPDATE ai_usage SET wallet_ref = $2 WHERE id = $1`, [usageId, f.walletRef ?? `platform:${f.label}`]).catch(() => {})
    return { usageId, priceInr: estimated }
  }

  const result = await debit({
    tenantId: ownerId,
    amountInr: estimated,
    category: 'ai',
    externalRef: walletRef,
    note: `AI: ${aiFeatureLabel(input.feature)}`,
  })
  if (!result.ok) {
    // Mark the row failed so Finance shows the attempt, then throw a 402.
    await query(`UPDATE ai_usage SET status = 'failed', error = $2 WHERE id = $1`, [usageId, 'insufficient_balance']).catch(() => {})
    const balance = result.balance
    const needed = (result as { needed?: number }).needed ?? Math.max(0, estimated - balance)
    throw new AiWalletError('Insufficient wallet balance for AI call', balance, needed)
  }
  if (result.charged) {
    await query(`UPDATE ai_usage SET wallet_ref = $2 WHERE id = $1`, [usageId, walletRef]).catch(() => {})
  }
  return { usageId, priceInr: estimated }
}

/** Final units + cost from the provider. Trues the wallet up to the exact price (positive or
 *  negative delta), updates ai_usage status, latency, cache and error. */
export async function settle(
  usageId: string,
  input: Pick<UsageInput, 'units' | 'costInr' | 'latencyMs' | 'cache'> & { status: 'ok' | 'failed'; error?: string }
): Promise<void> {
  meterAiCost(input.costInr)
  if (!usageId) return
  const current = await queryOne<{ feature: string; capability: Capability; provider: string; model: string; wallet_ref: string | null }>(
    `SELECT feature, capability, provider, model, wallet_ref FROM ai_usage WHERE id = $1`,
    [usageId]
  )
  if (!current) return

  const isFailed = input.status === 'failed'
  const finalPrice = isFailed ? 0 : await priceUnits(current.capability, current.provider, current.model, input.units, input.costInr)
  const walletRef = current.wallet_ref ?? `ai:${usageId}`
  const f = funded.getStore()

  await query(
    `UPDATE ai_usage SET units = $2::jsonb, cost_inr = $3, price_inr = $4, latency_ms = $5, cache = $6,
       status = $7, error = $8 WHERE id = $1`,
    [usageId, JSON.stringify(input.units), round4(input.costInr || 0), round4(f?.walletRef ? 0 : finalPrice), input.latencyMs ?? null, input.cache ?? null, input.status, input.error ?? null]
  ).catch(() => {})

  if (f) {
    f.spentInr += finalPrice
    return
  }
  const ownerId = await billingOwner()
  const note = `AI: ${aiFeatureLabel(current.feature)}`
  // A zero estimate wrote no ledger row, so there is nothing to true up: charge the real price now.
  if (!current.wallet_ref && finalPrice > 0) {
    try {
      const result = await debit({ tenantId: ownerId, amountInr: finalPrice, category: 'ai', externalRef: walletRef, note })
      if (!result.ok) await query(`UPDATE ai_usage SET status = 'unpaid', error = $2 WHERE id = $1`, [usageId, 'insufficient_balance']).catch(() => {})
      else if (result.charged) await query(`UPDATE ai_usage SET wallet_ref = $2 WHERE id = $1`, [usageId, walletRef]).catch(() => {})
    } catch (err) {
      console.warn('[ai-billing] settle debit failed', (err as Error).message)
    }
    return
  }
  await trueUp({ tenantId: ownerId, amountInr: finalPrice, externalRef: walletRef, note }).catch(err => {
    console.warn('[ai-billing] trueUp failed', (err as Error).message)
  })
}

/** One-shot write for callers that know units up front and charge AFTER the call (text).
 *  Inserts the ai_usage row, debits the wallet keyed to 'ai:' || id. If the wallet can't pay,
 *  marks the row 'unpaid' and throws AiWalletError (the caller already has the result and
 *  decides what to do). */
export async function recordUsage(input: UsageInput): Promise<{ usageId: string; priceInr: number }> {
  const f = funded.getStore()
  const ownerId = f ? '' : await billingOwner()
  const price = f?.walletRef ? 0 : await priceUnits(input.capability, input.provider, input.model, input.units, input.costInr)
  const row = await queryOne<{ id: string }>(
    `INSERT INTO ai_usage (feature, capability, provider, model, units, cost_inr, price_inr, wallet_ref, status, ref, actor, latency_ms, cache)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,NULL,'pending',$8,$9,$10,$11)
     RETURNING id`,
    [
      input.feature,
      input.capability,
      input.provider,
      input.model,
      JSON.stringify(input.units),
      round4(input.costInr || 0),
      round4(price),
      billedRef(input.ref),
      input.actor ?? null,
      input.latencyMs ?? null,
      input.cache ?? null,
    ]
  )
  const usageId = row!.id
  const walletRef = `ai:${usageId}`

  if (f?.walletRef) {
    await query(`UPDATE ai_usage SET status = 'ok', wallet_ref = $2 WHERE id = $1`, [usageId, f.walletRef]).catch(() => {})
    return { usageId, priceInr: 0 }
  }
  if (price <= 0) {
    await query(`UPDATE ai_usage SET status = 'ok' WHERE id = $1`, [usageId]).catch(() => {})
    return { usageId, priceInr: 0 }
  }
  if (f) {
    f.spentInr += price
    await query(`UPDATE ai_usage SET status = 'ok', wallet_ref = $2 WHERE id = $1`, [usageId, `platform:${f.label}`]).catch(() => {})
    return { usageId, priceInr: price }
  }

  const result = await debit({
    tenantId: ownerId,
    amountInr: price,
    category: 'ai',
    externalRef: walletRef,
    note: `AI: ${aiFeatureLabel(input.feature)}`,
  })
  if (!result.ok) {
    await query(`UPDATE ai_usage SET status = 'unpaid', error = $2 WHERE id = $1`, [usageId, 'insufficient_balance']).catch(() => {})
    const balance = result.balance
    const needed = (result as { needed?: number }).needed ?? Math.max(0, price - balance)
    throw new AiWalletError('Insufficient wallet balance for AI call', balance, needed)
  }
  await query(`UPDATE ai_usage SET status = 'ok', wallet_ref = $2 WHERE id = $1`, [usageId, walletRef]).catch(() => {})
  return { usageId, priceInr: price }
}

const maxUnitCost = async (capability: Capability, unitType: UnitType) =>
  Math.max(0, ...(await loadPrices(capability, unitType)).map(r => r.cost_inr))

/** Before a call that is charged after it (text, vision, embeddings, speech): refuses with AiWalletError when the
 *  payer's wallet can't cover the estimate (the dearest price row of each unit, the call's likely size). An unlimited
 *  wallet always passes; platform-funded runs don't touch the wallet. Throws when the wallet or price list is unreadable. */
export async function ensureWalletCanPay(capability: Capability, estimateUnits: UsageUnits[]): Promise<void> {
  if (funded.getStore()) return
  const ownerId = await billingOwner()
  await loadMargins()
  let cost = 0
  for (const u of estimateUnits) cost += (await maxUnitCost(capability, u.type)) * (u.qty || 0)
  const price = round4(cost * marginFactor('ai'))
  const w = await walletCanPay(ownerId, price)
  if (!w.ok) throw new AiWalletError('Insufficient wallet balance for AI call', w.balance, w.shortInr)
}
