import type { PoolClient } from 'pg'
import { controlPlanePool } from '@/lib/tenant-registry'
import { loadMargins, withPlatformMargin } from '@/lib/billing/margins'
import { DEFAULT_CURRENCY, formatMoney } from '@jeffi/i18n'
import { MixedCurrency, creditInrFor, debitInrFor, ledgerFineEnough, minorDigits, moveInrFor, shownMinor, type WalletRate } from '@jeffi/pricing'

// Prepaid shipping wallet for tenants on the PLATFORM Delhivery account.
//
// Model: every AWB's wallet effect is the SUM of its 'debit' + 'adjustment' rows (its "net"). A
// shipment is charged an estimate when the AWB is created (one 'debit' row, unique per tenant+awb),
// then netted to Delhivery's real figure (delivery/RTO invoice, admin correction, billing CSV) with
// 'adjustment' rows. Netting is naturally idempotent: re-applying the same target posts nothing.
// Every mutation locks the tenant_wallets row (FOR UPDATE) so concurrent syncs/retries serialise.
//
// Who pays: every tenant, Jeffi Stores (FLAGSHIP_TENANT_ID) included; an unlimited wallet never blocks but still
// records. An AWB that already has ledger rows was shipped on the platform account and stays wallet-billed even
// if the tenant later switched to its own account; an AWB with no rows follows the tenant's own_delhivery flag.
//
// What is charged: Delhivery's cost × the shipping margin (billing/margins.ts, 40% by default). The wallet functions
// below take Delhivery's cost (or the estimate) and apply the margin once; callers never do.
//
// Abroad: the ledger stays rupees. A store paying the platform in its own currency sees the wallet in it at its price
// version's rate (tenant_wallets.shown_currency/per_inr); an `own` amount moves the shown balance by exactly that many
// of its smallest unit, and each row records its change of the shown balance. Rupee wallets write as before.

export { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'
export const WALLET_PICKUP_MIN_FLOOR_INR = 500 // balance must stay at/above this after a shipment charge

function needTenant(tenantId: string | null | undefined): asserts tenantId is string {
  if (!tenantId) throw new Error('wallet: a tenant id is required')
}

export interface WalletLedgerEntry {
  entry_type: 'recharge' | 'debit' | 'adjustment'
  category: string | null
  amount: string
  /** The row's change of the balance shown in the wallet's own currency, when it had one. */
  currency?: string | null
  amount_minor?: string | null
  order_ref: string | null
  awb: string | null
  note: string | null
  occurred_at: string
}

/** What a wallet movement was (independent of entry_type's +/- direction). */
export type WalletCategory =
  | 'shipping_forward'
  | 'shipping_rvp'
  | 'shipping_correction'
  | 'shipping_cancel_credit'
  | 'recharge'
  | 'goodwill_credit'
  | 'campaign'
  | 'ai'
  | 'sms'
  | 'whatsapp'
  | 'email'
  | 'media'
  | 'ad_free'
  | 'messaging_addon'
  | 'domain'
  | 'infra'
  | 'showcase'
  | 'adjustment'

export interface TenantWallet {
  balance: number
  minBalance: number
  currency: string
  unlimited: boolean
  ledger: WalletLedgerEntry[]
  /** The store's own currency and its rate, when it pays the platform in it; balance and ledger stay rupees. */
  shown?: WalletRate
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** An amount in the store's own currency, in its smallest unit. */
export interface OwnAmount {
  currency: string
  minor: number
}

const rateOf = (row: Record<string, any> | undefined): WalletRate | null =>
  row?.shown_currency && Number(row.per_inr) > 0 ? { currency: String(row.shown_currency).trim(), perInr: Number(row.per_inr) } : null

/** The rupees that move the shown balance by exactly `own`; an amount in another currency than the wallet's is refused. */
function ownInr(rate: WalletRate | null, own: OwnAmount, balance: number, sign: 1 | -1): number {
  const want = rate?.currency ?? DEFAULT_CURRENCY
  if (!rate || own.currency.trim().toUpperCase() !== want) throw new MixedCurrency(want, own.currency, 'wallet')
  return sign > 0 ? creditInrFor(balance, Math.round(own.minor), rate) : debitInrFor(balance, Math.round(own.minor), rate)
}

/** A row's own-currency columns, after its others: none in a rupee wallet, so its SQL stays as it was. */
function ownCols(rate: WalletRate | null, before: number, after: number, n: number) {
  if (!rate) return { cols: '', vals: '', params: [] as unknown[] }
  return { cols: ', currency, amount_minor', vals: `, $${n + 1}, $${n + 2}`, params: [rate.currency, shownMinor(after, rate) - shownMinor(before, rate)] }
}

/** A refusal for an amount in another currency is logged; every failure returns as before. */
function failed(tenantId: string, e: any, fallback: string) {
  if (e?.name === 'MixedCurrency') console.error(`[wallet] ${tenantId}: ${e.message}`)
  return { ok: false as const, error: e?.message || fallback }
}

export async function getTenantWallet(tenantId: string, ledgerLimit = 50): Promise<TenantWallet> {
  const pool = controlPlanePool()
  const w = await pool.query(`SELECT balance, min_balance, currency, unlimited, shown_currency, per_inr FROM tenant_wallets WHERE tenant_id = $1`, [
    tenantId,
  ])
  const row = w.rows[0]
  const rate = rateOf(row)
  const ledger = await pool.query(
    `SELECT entry_type, category, amount, order_ref, awb, note, occurred_at, currency, amount_minor
       FROM wallet_ledger WHERE tenant_id = $1
      ORDER BY occurred_at DESC LIMIT $2`,
    [tenantId, ledgerLimit]
  )
  return {
    balance: row ? Number(row.balance) : 0,
    minBalance: row ? Number(row.min_balance) : 0,
    currency: row ? row.currency.trim() : DEFAULT_CURRENCY,
    unlimited: row?.unlimited === true,
    ledger: ledger.rows,
    ...(rate ? { shown: rate } : {}),
  }
}

/** A coded carrier or a provider-registry courier's slug. */
export type WalletCarrier = string

// A store can be on its own Delhivery and the platform Shiprocket (or the reverse): exemption is per carrier. A
// registry courier has no tenants flag: create-shipment decides its mode from the keys and charges only in platform mode.
export const ownsCarrier = (row: any, carrier: WalletCarrier = 'delhivery') =>
  !!(carrier === 'shiprocket' ? row?.own_shiprocket : carrier === 'delhivery' ? row?.own_delhivery : false)

/** 'own' | 'platform', or null when the control plane can't be read (callers must fail closed). */
async function tenantMode(tenantId: string, carrier?: WalletCarrier): Promise<'own' | 'platform' | null> {
  const res = await controlPlanePool()
    .query(`SELECT own_delhivery, own_shiprocket FROM tenants WHERE id = $1`, [tenantId])
    .catch(() => null)
  if (!res) return null
  return ownsCarrier(res.rows[0], carrier) ? 'own' : 'platform'
}

/** True when this tenant's new shipments are paid from the wallet; null when unreadable. */
export async function tenantShipsOnPlatform(tenantId: string, carrier?: WalletCarrier): Promise<boolean | null> {
  needTenant(tenantId)
  const mode = await tenantMode(tenantId, carrier)
  return mode === null ? null : mode === 'platform'
}

/**
 * What the wallet charges per rupee of Delhivery's cost (1.4 by default), for showing the store its spend. Null when
 * the tenant ships on its own Delhivery account (nothing is charged) or the mode is unreadable.
 */
export async function shippingChargeFactor(tenantId: string): Promise<number | null> {
  needTenant(tenantId)
  if (!(await tenantShipsOnPlatform(tenantId))) return null
  await loadMargins()
  return withPlatformMargin('shipping', 1)
}

async function lockWallet(
  client: PoolClient,
  tenantId: string,
  floorInr: number = WALLET_PICKUP_MIN_FLOOR_INR
): Promise<{ balance: number; floor: number; rate: WalletRate | null; setId: string | null }> {
  needTenant(tenantId)
  await client.query(`INSERT INTO tenant_wallets (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`, [
    tenantId,
  ])
  const r = await client.query(
    `SELECT balance, min_balance, unlimited, shown_currency, per_inr, price_set_id FROM tenant_wallets WHERE tenant_id = $1 FOR UPDATE`,
    [tenantId]
  )
  const balance = Number(r.rows[0]?.balance ?? 0)
  const floor = r.rows[0]?.unlimited === true ? -Infinity : Math.max(floorInr, Number(r.rows[0]?.min_balance ?? 0))
  return { balance, floor, rate: rateOf(r.rows[0]), setId: r.rows[0]?.price_set_id ? String(r.rows[0].price_set_id) : null }
}

async function awbNet(client: PoolClient, tenantId: string, awb: string): Promise<{ net: number; rows: number }> {
  const r = await client.query(
    `SELECT COALESCE(SUM(amount), 0) AS net, COUNT(*)::int AS n FROM wallet_ledger
      WHERE tenant_id = $1 AND awb = $2 AND entry_type IN ('debit', 'adjustment')`,
    [tenantId, awb]
  )
  return { net: Number(r.rows[0]?.net ?? 0), rows: Number(r.rows[0]?.n ?? 0) }
}

async function moveBalance(client: PoolClient, tenantId: string, delta: number): Promise<number> {
  const r = await client.query(
    `UPDATE tenant_wallets SET balance = balance + $2, updated_at = now() WHERE tenant_id = $1 RETURNING balance`,
    [tenantId, delta]
  )
  return Number(r.rows[0]?.balance ?? 0)
}

async function withWalletTx<T>(tenantId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await controlPlanePool().connect()
  try {
    await client.query('BEGIN')
    const out = await fn(client)
    await client.query('COMMIT')
    return out
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

function shortfallMessage(what: string, needed: number, balance: number, floor: number, rate: WalletRate | null = null): string {
  const short = round2(needed + floor - balance)
  // A wallet shown in the store's own currency says it in that currency.
  const amt = (inr: number) => (rate ? formatMoney(shownMinor(inr, rate) / 10 ** minorDigits(rate.currency), { currency: rate.currency, locale: 'en' }) : `Rs ${inr.toFixed(2)}`)
  return `Insufficient wallet balance: ${what} needs ${amt(needed)} and the wallet must keep ${amt(floor)} after it (${amt(needed + floor)} in total), but the balance is ${amt(balance)}. Recharge at least ${amt(short)} to continue.`
}

/**
 * Pickup-time gate: block when the balance is below the tenant's configured minimum. Charges were
 * already taken at AWB creation, so this is only a floor check. Own-account and unlimited wallets are never blocked.
 */
export async function walletBlocksShipment(tenantId: string, carrier?: WalletCarrier): Promise<boolean> {
  needTenant(tenantId)
  const res = await controlPlanePool()
    .query(
      `SELECT t.own_delhivery, t.own_shiprocket,
            COALESCE(w.balance, 0) < COALESCE(w.min_balance, 0) AND NOT COALESCE(w.unlimited, false) AS below
       FROM tenants t
       LEFT JOIN tenant_wallets w ON w.tenant_id = t.id
      WHERE t.id = $1`,
      [tenantId]
    )
    .catch(() => null)
  const row = res?.rows[0]
  if (!row) return true // unreadable or unknown tenant: hold the pickup
  if (ownsCarrier(row, carrier)) return false
  return !!row.below
}

export type WalletCheck =
  | { ok: true; exempt: boolean; balance: number; floor: number }
  | { ok: false; error: string; neededInr: number; balanceInr: number; floorInr: number }

/**
 * Pre-flight before minting an AWB on the platform account: can the wallet pay `estimateInr` and
 * still hold max(Rs 500, min_balance)? Read-only — the actual charge happens once the AWB exists.
 * Fails closed when the control plane is unreachable (never ship unpaid).
 */
export async function checkWalletForShipment(opts: {
  tenantId: string
  estimateInr: number
  what?: string
  carrier?: WalletCarrier
}): Promise<WalletCheck> {
  needTenant(opts.tenantId)
  const res = await controlPlanePool()
    .query(
      `SELECT t.own_delhivery, t.own_shiprocket, COALESCE(w.balance, 0) AS balance, COALESCE(w.min_balance, 0) AS min_balance,
              COALESCE(w.unlimited, false) AS unlimited
       FROM tenants t LEFT JOIN tenant_wallets w ON w.tenant_id = t.id
      WHERE t.id = $1`,
      [opts.tenantId]
    )
    .catch(() => null)
  const row = res?.rows[0]
  if (!row) {
    return {
      ok: false,
      error: 'Could not read the shipping wallet. Try again shortly.',
      neededInr: 0,
      balanceInr: 0,
      floorInr: 0,
    }
  }
  if (ownsCarrier(row, opts.carrier)) return { ok: true, exempt: true, balance: 0, floor: 0 }
  const balance = Number(row.balance) || 0
  if (row.unlimited) return { ok: true, exempt: false, balance, floor: -Infinity }
  const floor = Math.max(WALLET_PICKUP_MIN_FLOOR_INR, Number(row.min_balance) || 0)
  await loadMargins()
  const needed = round2(withPlatformMargin('shipping', Math.max(0, opts.estimateInr)))
  if (balance - needed < floor) {
    return {
      ok: false,
      error: shortfallMessage(opts.what ?? 'this shipment', needed, balance, floor),
      neededInr: needed,
      balanceInr: balance,
      floorInr: floor,
    }
  }
  return { ok: true, exempt: false, balance, floor }
}

/**
 * Record a wallet recharge. Ledger row + balance bump happen in one control-plane transaction.
 * `externalRef` (e.g. a Razorpay payment id) makes the credit idempotent via
 * uq_wallet_ledger_tenant_external_ref; omit it for manual platform-admin credits.
 */
export async function rechargeWallet(opts: {
  tenantId: string
  amountInr: number
  note?: string
  externalRef?: string
  /** Paid in the store's own currency: credited so the shown balance goes up by exactly this. */
  own?: OwnAmount
}): Promise<{ ok: true; balance: number; alreadyCredited?: boolean } | { ok: false; error: string }> {
  if (!opts.tenantId) return { ok: false, error: 'tenantId is required.' }
  if (!((opts.own ? opts.own.minor : opts.amountInr) > 0)) return { ok: false, error: 'Recharge amount must be positive.' }

  try {
    return await withWalletTx(opts.tenantId, async client => {
      const { balance, rate } = await lockWallet(client, opts.tenantId)
      const amount = opts.own ? ownInr(rate, opts.own, balance, 1) : opts.amountInr
      const o = ownCols(rate, balance, round2(balance + amount), 4)
      const ins = await client.query(
        `INSERT INTO wallet_ledger (tenant_id, entry_type, category, amount, external_ref, note${o.cols})
         VALUES ($1, 'recharge', 'recharge', $2, $3, $4${o.vals})
         ON CONFLICT (tenant_id, external_ref) WHERE external_ref IS NOT NULL DO NOTHING`,
        [opts.tenantId, amount, opts.externalRef ?? null, opts.note ?? 'Wallet recharge', ...o.params]
      )
      if (!ins.rowCount) return { ok: true as const, balance, alreadyCredited: true }
      return { ok: true as const, balance: await moveBalance(client, opts.tenantId, amount) }
    })
  } catch (e: any) {
    return failed(opts.tenantId, e, 'Failed to recharge wallet.')
  }
}

export interface PickupEstimateItem {
  awb: string
  orderRef?: string | null
  estimateInr: number
}

/**
 * Charge the estimated Delhivery cost for one or more freshly created AWBs (forward or RVP) as one
 * 'debit' per AWB. AWBs already carrying ledger rows are skipped (retry / label regeneration /
 * re-submit). The balance must stay >= max(Rs 500, min_balance) after the sum, else nothing moves.
 * The hold is the estimate × the shipping margin; settle/correct/reconcile later net the AWB to the real charge.
 */
export async function chargeDeliveryEstimate(opts: {
  tenantId: string
  items: PickupEstimateItem[]
  kind?: 'forward' | 'rvp'
  carrier?: WalletCarrier
}): Promise<{ ok: true; skipped?: boolean; chargedInr: number; balance: number } | { ok: false; error: string }> {
  needTenant(opts.tenantId)
  await loadMargins()
  const items = (opts.items || [])
    .filter(i => i.awb && i.estimateInr > 0)
    .map(i => ({ ...i, estimateInr: withPlatformMargin('shipping', i.estimateInr) }))

  const mode = await tenantMode(opts.tenantId, opts.carrier)
  if (!mode) return { ok: false, error: 'Failed to read tenant delivery mode.' }
  if (mode === 'own') return { ok: true, skipped: true, chargedInr: 0, balance: 0 }

  const label = opts.kind === 'rvp' ? 'Return pickup (RVP) estimate' : 'Shipment estimate'
  try {
    return await withWalletTx(opts.tenantId, async client => {
      const { balance, floor } = await lockWallet(client, opts.tenantId)
      const existing = await client.query(
        `SELECT DISTINCT awb FROM wallet_ledger WHERE tenant_id = $1 AND awb = ANY($2::text[])`,
        [opts.tenantId, items.map(i => i.awb)]
      )
      const already = new Set(existing.rows.map((r: any) => r.awb))
      const toCharge = items.filter(i => !already.has(i.awb))
      const sum = round2(toCharge.reduce((s, i) => s + Math.abs(i.estimateInr), 0))
      if (sum === 0) return { ok: true as const, chargedInr: 0, balance }
      if (balance - sum < floor) {
        return { ok: false as const, error: shortfallMessage('this shipment', sum, balance, floor) }
      }
      let charged = 0
      for (const i of toCharge) {
        const ins = await client.query(
          `INSERT INTO wallet_ledger (tenant_id, entry_type, category, amount, order_ref, awb, note)
           VALUES ($1, 'debit', $6, $2, $3, $4, $5)
           ON CONFLICT (tenant_id, awb) WHERE awb IS NOT NULL AND entry_type = 'debit' DO NOTHING`,
          [
            opts.tenantId,
            -Math.abs(i.estimateInr),
            i.orderRef ?? null,
            i.awb,
            `${label} — AWB ${i.awb}`,
            opts.kind === 'rvp' ? 'shipping_rvp' : 'shipping_forward',
          ]
        )
        if (ins.rowCount) charged += Math.abs(i.estimateInr)
      }
      charged = round2(charged)
      const after = charged > 0 ? await moveBalance(client, opts.tenantId, -charged) : balance
      return { ok: true as const, chargedInr: charged, balance: after }
    })
  } catch {
    return { ok: false, error: 'Wallet charge failed.' }
  }
}

/**
 * Credit back whatever an AWB currently nets to, bringing it to zero — used when the AWB is
 * cancelled before pickup or Delhivery rejects it. Idempotent: an AWB already at zero is skipped.
 */
export async function refundEstimateForAwbs(opts: {
  tenantId: string
  awbs: string[]
  reason?: string
}): Promise<{ ok: boolean; refundedInr: number }> {
  const awbs = [...new Set((opts.awbs || []).filter(Boolean))]
  needTenant(opts.tenantId)
  if (awbs.length === 0) return { ok: true, refundedInr: 0 }
  try {
    return await withWalletTx(opts.tenantId, async client => {
      await lockWallet(client, opts.tenantId)
      let refunded = 0
      for (const awb of awbs) {
        const { net } = await awbNet(client, opts.tenantId, awb)
        if (net >= 0) continue
        const credit = round2(-net)
        await client.query(
          `INSERT INTO wallet_ledger (tenant_id, entry_type, category, amount, awb, note)
           VALUES ($1, 'adjustment', 'shipping_cancel_credit', $2, $3, $4)`,
          [opts.tenantId, credit, awb, `Refund — AWB ${awb} ${opts.reason ?? 'cancelled before pickup'}`]
        )
        refunded += credit
      }
      refunded = round2(refunded)
      if (refunded > 0) await moveBalance(client, opts.tenantId, refunded)
      return { ok: true, refundedInr: refunded }
    })
  } catch {
    return { ok: false, refundedInr: 0 }
  }
}

/**
 * Net one AWB to exactly -newAmountInr with a single 'adjustment' (debit kept as audit trail). Used
 * for invoice settlement, admin re-pricing, RVP charge entry. `newAmountInr` is Delhivery's cost; the AWB
 * is netted to cost × the shipping margin. Exempt only when the AWB has no ledger rows and the tenant ships on
 * its own account (the flagship is charged like any tenant).
 */
export async function correctWalletDebitForAwb(opts: {
  tenantId: string
  awb: string
  orderRef?: string | null
  newAmountInr: number
  note?: string
  carrier?: WalletCarrier
}): Promise<{ ok: true; outcome: 'adjusted' | 'noop' | 'exempt'; delta: number } | { ok: false; error: string }> {
  if (!opts.tenantId || !opts.awb) return { ok: false, error: 'tenantId and awb are required.' }
  if (!(opts.newAmountInr >= 0)) return { ok: false, error: 'Corrected amount must be zero or positive.' }

  const mode = await tenantMode(opts.tenantId, opts.carrier)
  if (!mode) return { ok: false, error: 'Failed to read tenant delivery mode.' }
  await loadMargins()
  const charged = withPlatformMargin('shipping', Math.abs(opts.newAmountInr))

  try {
    return await withWalletTx(opts.tenantId, async client => {
      await lockWallet(client, opts.tenantId)
      const { net, rows } = await awbNet(client, opts.tenantId, opts.awb)
      if (rows === 0 && mode === 'own') return { ok: true as const, outcome: 'exempt' as const, delta: 0 }
      const delta = round2(-charged - net)
      if (Math.abs(delta) < 0.01) return { ok: true as const, outcome: 'noop' as const, delta: 0 }
      // First movement on an AWB is its debit row (keeps the one-debit-per-AWB index meaningful).
      const entryType = rows === 0 ? 'debit' : 'adjustment'
      await client.query(
        `INSERT INTO wallet_ledger (tenant_id, entry_type, category, amount, order_ref, awb, note)
         VALUES ($1, $2, 'shipping_correction', $3, $4, $5, $6)`,
        [
          opts.tenantId,
          entryType,
          delta,
          opts.orderRef ?? null,
          opts.awb,
          opts.note ?? `Delhivery charge correction — AWB ${opts.awb}`,
        ]
      )
      await moveBalance(client, opts.tenantId, delta)
      return { ok: true as const, outcome: 'adjusted' as const, delta }
    })
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Failed to correct wallet debit.' }
  }
}

/**
 * Settle Delhivery's real invoiced cost for an AWB (delivery / RTO). Nets the AWB to that cost × the shipping
 * margin (refunding the estimate hold and debiting the actual in one movement). Returns true when durably
 * settled or exempt, false on a transient failure so the caller retries.
 */
export async function settleDelhiveryCostToWallet(opts: {
  tenantId: string
  awb: string
  orderRef?: string | null
  amountInr: number
  note?: string
  carrier?: WalletCarrier
}): Promise<boolean> {
  if (!opts.tenantId || !opts.awb || !(opts.amountInr > 0)) return false
  const res = await correctWalletDebitForAwb({
    tenantId: opts.tenantId,
    awb: opts.awb,
    orderRef: opts.orderRef,
    newAmountInr: opts.amountInr,
    note: opts.note ?? `Delhivery invoiced charge — AWB ${opts.awb}`,
    carrier: opts.carrier,
  }).catch(() => ({ ok: false as const, error: 'settle failed' }))
  return res.ok
}

export interface BillingReconcileRow {
  awb: string
  billedAmount: number
}

export type ReconcileOutcome = 'adjusted' | 'skipped' | 'unmatched' | 'exempt' | 'error'

export interface ReconcileResult {
  awb: string
  outcome: ReconcileOutcome
  delta?: number
}

/**
 * True up AWBs against Delhivery's billing export (platform admin only). Each row's billed amount is
 * Delhivery's total cost for the AWB: the AWB is netted to it × the shipping margin. Idempotent per (awb, period) via an
 * external_ref key, and per value via netting. An AWB with no ledger rows is 'unmatched' — ledger
 * presence is the only proof it belongs to this tenant, so it is never debited blind.
 */
export async function reconcileDelhiveryBilling(
  rows: BillingReconcileRow[],
  tenantId: string,
  period: string
): Promise<ReconcileResult[]> {
  const results: ReconcileResult[] = []
  if (!tenantId || !period || rows.length === 0) return results
  const mode = await tenantMode(tenantId)
  if (!mode) return rows.map(r => ({ awb: r.awb, outcome: 'error' as const }))
  await loadMargins()

  for (const row of rows) {
    const awb = String(row.awb || '').trim()
    const billed = Number(row.billedAmount)
    if (!awb || !Number.isFinite(billed) || billed < 0) {
      results.push({ awb, outcome: 'error' })
      continue
    }
    const key = `dlvbill:${awb}:${period}`.slice(0, 64)
    try {
      const r = await withWalletTx(tenantId, async client => {
        await lockWallet(client, tenantId)
        const dup = await client.query(
          `SELECT 1 FROM wallet_ledger
            WHERE tenant_id = $1 AND (external_ref = $2 OR (awb = $3 AND note LIKE $4)) LIMIT 1`,
          [tenantId, key, awb, `adj:${awb}:${period}%`]
        )
        if (dup.rowCount) return { awb, outcome: 'skipped' as const }
        const { net, rows: n } = await awbNet(client, tenantId, awb)
        if (n === 0) return { awb, outcome: mode === 'own' ? ('exempt' as const) : ('unmatched' as const) }
        const delta = round2(-withPlatformMargin('shipping', billed) - net)
        if (Math.abs(delta) < 0.01) return { awb, outcome: 'skipped' as const, delta: 0 }
        const ins = await client.query(
          `INSERT INTO wallet_ledger (tenant_id, entry_type, category, amount, awb, external_ref, note)
           VALUES ($1, 'adjustment', 'shipping_correction', $2, $3, $4, $5)
           ON CONFLICT (tenant_id, external_ref) WHERE external_ref IS NOT NULL DO NOTHING`,
          [tenantId, delta, awb, key, `Delhivery billing true-up (${period}) — AWB ${awb}`]
        )
        if (!ins.rowCount) return { awb, outcome: 'skipped' as const }
        await moveBalance(client, tenantId, delta)
        return { awb, outcome: 'adjusted' as const, delta: -delta }
      })
      results.push(r)
    } catch {
      results.push({ awb, outcome: 'error' })
    }
  }
  return results
}

/** Balance + floor only (no ledger) — for the top-nav badge. */
export async function getWalletBalance(
  tenantId: string
): Promise<{ balance: number; minBalance: number; currency: string; unlimited: boolean; shown?: WalletRate }> {
  const pool = controlPlanePool()
  const r = await pool
    .query(`SELECT balance, min_balance, currency, unlimited, shown_currency, per_inr FROM tenant_wallets WHERE tenant_id = $1`, [tenantId])
    .catch(() => null)
  const row = r?.rows[0]
  const rate = rateOf(row)
  return {
    balance: row ? Number(row.balance) : 0,
    minBalance: row ? Number(row.min_balance) : 0,
    currency: row ? String(row.currency).trim() : DEFAULT_CURRENCY,
    unlimited: row?.unlimited === true,
    ...(rate ? { shown: rate } : {}),
  }
}

/**
 * Pre-flight for any charge: can the wallet pay `amountInr` and keep max(floorInr, min_balance)? An unlimited
 * wallet always can. Throws when the wallet can't be read, so callers fail closed.
 */
export async function walletCanPay(
  tenantId: string,
  amountInr: number,
  floorInr = 0
): Promise<{ ok: boolean; balance: number; floor: number; unlimited: boolean; shortInr: number }> {
  needTenant(tenantId)
  const r = await controlPlanePool().query(
    `SELECT balance, min_balance, unlimited FROM tenant_wallets WHERE tenant_id = $1`,
    [tenantId]
  )
  const row = r.rows[0]
  const balance = row ? Number(row.balance) : 0
  const unlimited = row?.unlimited === true
  const floor = Math.max(floorInr, row ? Number(row.min_balance) : 0)
  const shortInr = unlimited ? 0 : Math.max(0, round2(amountInr + floor - balance))
  return { ok: unlimited || shortInr === 0, balance, floor, unlimited, shortInr }
}

export interface MessagingSpendRow {
  channel: string
  month: string
  spent: number
}

// Messaging spend for the Finance → Messaging tab: control-plane wallet_ledger debits (unlike the
// tenant-DB finance readers). Per-channel+month plus totals.
export async function getMessagingSpend(
  tenantId: string
): Promise<{ rows: MessagingSpendRow[]; total: number; thisMonth: number; byChannel: Record<string, number> }> {
  const raw = ((
        await controlPlanePool()
          .query(
            `SELECT category AS channel, to_char(date_trunc('month', occurred_at), 'YYYY-MM') AS month, SUM(-amount) AS spent
             FROM wallet_ledger
             WHERE tenant_id = $1 AND entry_type = 'debit' AND category IN ('sms','whatsapp','email')
             GROUP BY category, 2`,
            [tenantId]
          )
          .catch(() => null)
      )?.rows ?? [])
  const merged = new Map<string, MessagingSpendRow>()
  for (const x of raw) {
    const key = `${x.month}|${x.channel}`
    const row = merged.get(key) ?? { channel: String(x.channel), month: String(x.month), spent: 0 }
    row.spent = Math.round((row.spent + Number(x.spent)) * 100) / 100
    merged.set(key, row)
  }
  const rows = [...merged.values()].sort((a, b) => b.month.localeCompare(a.month) || a.channel.localeCompare(b.channel))
  const nowMonth = new Date().toISOString().slice(0, 7)
  const byChannel: Record<string, number> = {}
  let total = 0
  let thisMonth = 0
  for (const row of rows) {
    total += row.spent
    byChannel[row.channel] = (byChannel[row.channel] ?? 0) + row.spent
    if (row.month === nowMonth) thisMonth += row.spent
  }
  return { rows, total, thisMonth, byChannel }
}

/**
 * Generic categorised debit for future paid features (campaigns, AI, …). Not wired to any caller
 * yet — the one call those features make. Idempotent on externalRef. Blocks when the balance would
 * drop below max(Rs 500, min_balance) unless the wallet is unlimited. Own-Delhivery tenants have no platform
 * wallet, but a non-shipping charge still applies (the exemption is shipping-specific), so this does
 * not gate on delivery mode.
 */
export async function debitWallet(opts: {
  tenantId: string
  amountInr: number
  category: WalletCategory
  externalRef: string
  note: string
  // Minimum balance to leave after the charge. Defaults to the Rs 500 shipping floor; messaging passes 0.
  floorInr?: number
  // Charge even below the floor, into a negative balance: for use already made (servers), not a purchase.
  allowNegative?: boolean
  // Runs in the debit's transaction, only when this call charged; a throw rolls the debit back.
  onCharged?: (client: PoolClient) => Promise<void>
  /** A price of the store's own list: the shown balance goes down by exactly its cents. */
  own?: OwnAmount
}): Promise<{ ok: true; charged: boolean; balance: number } | { ok: false; error: string }> {
  needTenant(opts.tenantId)
  if (!((opts.own ? opts.own.minor : opts.amountInr) > 0)) return { ok: false, error: 'Debit amount must be positive.' }
  try {
    return await withWalletTx(opts.tenantId, async client => {
      const { balance, floor, rate } = await lockWallet(client, opts.tenantId, opts.floorInr)
      const amount = opts.own ? ownInr(rate, opts.own, balance, -1) : round2(opts.amountInr)
      const dup = await client.query(`SELECT 1 FROM wallet_ledger WHERE tenant_id = $1 AND external_ref = $2 LIMIT 1`, [
        opts.tenantId,
        opts.externalRef,
      ])
      if (dup.rowCount) return { ok: true as const, charged: false, balance }
      if (!opts.allowNegative && balance - amount < floor) {
        return { ok: false as const, error: shortfallMessage(opts.note, amount, balance, floor, rate) }
      }
      const o = ownCols(rate, balance, round2(balance - amount), 5)
      await client.query(
        `INSERT INTO wallet_ledger (tenant_id, entry_type, category, amount, external_ref, note${o.cols})
         VALUES ($1, 'debit', $2, $3, $4, $5${o.vals})`,
        [opts.tenantId, opts.category, -amount, opts.externalRef, opts.note, ...o.params]
      )
      const after = await moveBalance(client, opts.tenantId, -amount)
      if (opts.onCharged) await opts.onCharged(client)
      return { ok: true as const, charged: true, balance: after }
    })
  } catch (e: any) {
    return failed(opts.tenantId, e, 'Wallet debit failed.')
  }
}

/**
 * Credit back a charge (a refund for something not delivered). Idempotent on externalRef. With `refundOf` (the whole
 * charge's externalRef) a wallet in its own currency gets back exactly what that row took from the shown balance.
 */
export async function creditWallet(opts: {
  tenantId: string
  amountInr: number
  category: WalletCategory
  externalRef: string
  note: string
  own?: OwnAmount
  refundOf?: string
}): Promise<{ ok: true; credited: boolean; balance: number } | { ok: false; error: string }> {
  needTenant(opts.tenantId)
  if (!((opts.own ? opts.own.minor : opts.amountInr) > 0)) return { ok: false, error: 'Credit amount must be positive.' }
  try {
    return await withWalletTx(opts.tenantId, async client => {
      const { balance, rate } = await lockWallet(client, opts.tenantId, 0)
      const own = opts.own ?? (rate && opts.refundOf ? await paidIn(client, opts.tenantId, opts.refundOf, rate) : null)
      const amount = own ? ownInr(rate, own, balance, 1) : round2(opts.amountInr)
      const o = ownCols(rate, balance, round2(balance + amount), 5)
      const ins = await client.query(
        `INSERT INTO wallet_ledger (tenant_id, entry_type, category, amount, external_ref, note${o.cols})
         VALUES ($1, 'adjustment', $2, $3, $4, $5${o.vals})
         ON CONFLICT (tenant_id, external_ref) WHERE external_ref IS NOT NULL DO NOTHING`,
        [opts.tenantId, opts.category, amount, opts.externalRef, opts.note, ...o.params]
      )
      if (!ins.rowCount) return { ok: true as const, credited: false, balance }
      return { ok: true as const, credited: true, balance: await moveBalance(client, opts.tenantId, amount) }
    })
  } catch (e: any) {
    return failed(opts.tenantId, e, 'Wallet credit failed.')
  }
}

/** What a charge took in the wallet's own currency, when it was taken in it; a rupee charge is refunded in rupees. */
async function paidIn(client: PoolClient, tenantId: string, ref: string, rate: WalletRate): Promise<OwnAmount | null> {
  const r = await client.query(
    `SELECT currency, amount_minor FROM wallet_ledger WHERE tenant_id = $1 AND external_ref = $2 AND amount_minor < 0 LIMIT 1`,
    [tenantId, ref]
  )
  const row = r.rows[0]
  return row && String(row.currency).trim() === rate.currency ? { currency: rate.currency, minor: -Number(row.amount_minor) } : null
}

/**
 * Shows the wallet in the store's own currency at its price version's rate (`first`, its first payment in it), or
 * moves it to another version of that currency: one adjusting entry keeps the balance shown the same. A move leaves a
 * wallet still in rupees alone; another currency, or one the ledger's paise can't show exactly, is refused.
 */
export async function setWalletRate(
  tenantId: string,
  to: WalletRate & { setId: string },
  opts: { first?: boolean; note?: string } = {}
): Promise<{ ok: true; moved: number } | { ok: false; error: string }> {
  needTenant(tenantId)
  try {
    return await withWalletTx(tenantId, async client => {
      const { balance, rate, setId } = await lockWallet(client, tenantId, 0)
      if (setId === to.setId || (!rate && !opts.first)) return { ok: true as const, moved: 0 }
      if (!ledgerFineEnough(to)) throw new Error(`wallet: the rupee ledger can't show ${to.currency} exactly`)
      if (rate && rate.currency !== to.currency) throw new MixedCurrency(rate.currency, to.currency, 'wallet')
      const moved = rate ? moveInrFor(balance, rate, to) : 0
      if (moved) {
        await client.query(
          `INSERT INTO wallet_ledger (tenant_id, entry_type, category, amount, note, currency, amount_minor)
           VALUES ($1, 'adjustment', 'adjustment', $2, $3, $4, $5)`,
          [tenantId, moved, opts.note ?? 'New price version: balance kept', to.currency, shownMinor(round2(balance + moved), to) - shownMinor(balance, rate!)]
        )
        await moveBalance(client, tenantId, moved)
      }
      await client.query(`UPDATE tenant_wallets SET shown_currency = $2, per_inr = $3, price_set_id = $4, updated_at = now() WHERE tenant_id = $1`, [
        tenantId,
        to.currency,
        to.perInr,
        to.setId,
      ])
      return { ok: true as const, moved }
    })
  } catch (e: any) {
    return failed(tenantId, e, 'Wallet rate change failed.')
  }
}

/**
 * Messaging debit with true-up. SMS/WhatsApp debit an estimate at send (status 'estimated') then the
 * provider status callback reconciles to the exact price. Keyed by externalRef = `msg:<sid>`:
 *  - no existing row  → debit `amountInr` (skipped when `trueUp` + `amountInr === 0`, so refund paths
 *    don't invent a post-hoc charge for a message that was never debited at send time).
 *  - existing row + `trueUp` → adjust the wallet by the delta (final − already-debited) and overwrite
 *    the row's amount, so the net charge equals `amountInr` (never double-charges, delta may be ±).
 *    `amountInr === 0` is allowed in trueUp mode: refunds the full estimate on terminal failure.
 *  - existing row, no `trueUp` (duplicate send-time call) → no-op.
 * Floor 0; a true-up never blocks (the message already went out).
 */
export async function debitMessaging(opts: {
  tenantId: string
  category: WalletCategory
  amountInr: number
  externalRef: string
  note: string
  trueUp?: boolean
}): Promise<void> {
  needTenant(opts.tenantId)
  if (opts.amountInr < 0) return
  if (!opts.trueUp && opts.amountInr === 0) return
  const amount = round2(opts.amountInr)
  await withWalletTx(opts.tenantId, async client => {
    await lockWallet(client, opts.tenantId, 0)
    const existing = await client.query(
      `SELECT amount FROM wallet_ledger WHERE tenant_id = $1 AND external_ref = $2 LIMIT 1`,
      [opts.tenantId, opts.externalRef]
    )
    if (!existing.rowCount) {
      if (amount === 0) return
      await client.query(
        `INSERT INTO wallet_ledger (tenant_id, entry_type, category, amount, external_ref, note)
         VALUES ($1, 'debit', $2, $3, $4, $5)`,
        [opts.tenantId, opts.category, -amount, opts.externalRef, opts.note]
      )
      await moveBalance(client, opts.tenantId, -amount)
      return
    }
    if (!opts.trueUp) return
    const prev = Math.abs(Number(existing.rows[0].amount)) // estimate already debited (positive)
    const delta = round2(amount - prev) // + = charge more, − = refund
    if (delta === 0) return
    await client.query(
      `UPDATE wallet_ledger SET amount = $3, note = $4 WHERE tenant_id = $1 AND external_ref = $2`,
      [opts.tenantId, opts.externalRef, -amount, opts.note]
    )
    await moveBalance(client, opts.tenantId, -delta)
  }).catch(e => {
    console.error(`[wallet] messaging debit failed tenant=${opts.tenantId} ref=${opts.externalRef}`, e)
  })
}
