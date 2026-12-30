import type { Pool } from 'pg'
import { bucketFor, delta, previousPeriod, type Bucket, type Period } from '@/lib/overview/period'
import { aiFeatureLabel } from '@/lib/ai/feature-labels'
import { VIA_MESSAGING_SERVICE } from '@/lib/shared/log-columns'
import { USD_INR_RATE } from '@jeffi/pricing'
import { PLATFORM_TENANT_ID, bucketSeries, inIst, istBucket, num, periodParams, planMarginSql, round2 } from './ecom-platform'
import { CHANNEL_LABEL, DEFAULT_MESSAGING, SELF_HOSTED, billerLabel, providerLabel, type Basis, type SpendOptions } from './profitability'
import { EMPTY_STORE_SPEND, aiRowsSql, type StoreSpendResult } from './tenant-spend-stores'
import { SPEND_CATEGORIES, type AiFeatureRow, type SelfHostedRow, type SpendCategory, type SpendHint, type SpendItem, type TenantSpendRow } from './tenant-spend-types'

export * from './tenant-spend-types'

// Billing & pricing → Spend: what the platform pays out per store (Jeffi Stores included, not overhead), by category
// and service. Profitability's records and rules, attributed per store; sources and gaps in infra/docs/CONTROLLER_SPEND.md.

const MESSAGE_CATEGORY: Record<string, SpendCategory> = { sms: 'sms', whatsapp: 'whatsapp', media: 'whatsapp', email: 'email', rcs: 'other', voice: 'other', campaign: 'other' }
const SHIPPING_CATS = ['shipping_forward', 'shipping_rvp', 'shipping_correction', 'shipping_cancel_credit']
const GOOGLE_API = /Maps|Places|Geocod|Directions|Routes|Translat|Vision API|Speech|Address Validation/i
const sqlList = (xs: readonly string[]) => xs.map(x => `'${x}'`).join(', ')
const CAT = `COALESCE(wl.category, wl.entry_type)`

export interface TenantSpendOptions extends Pick<SpendOptions, 'margin' | 'messaging' | 'usdInr'> {
  /** The shipping margin (%) the courier debits carry. */
  shippingPct?: number
  /** Own-database stores' AI calls (readStoreSpend). */
  stores?: StoreSpendResult
}

interface Acc {
  key: string
  tenant_id: string | null
  category: SpendCategory
  service: string
  label: string
  detail: string | null
  basis: Basis
  units: number
  cur: number
  prev: number
  buckets: Map<string, number>
  hint?: SpendHint
  replaced?: boolean
  /** A bill that names no store may be spread over it. */
  spread?: 'ai' | 'domains'
}

const change = (cur: number, prev: number) => {
  const c = round2(cur)
  const p = round2(prev)
  return { cur: c, prev: p, delta: delta(c, p) }
}

const curBucket = (expr: string, bucket: Bucket) => `${inIst(expr, 1, 2)} AS cur, CASE WHEN ${inIst(expr, 1, 2)} THEN ${istBucket(expr, bucket)}::text END AS bucket`
const either = (expr: string) => `(${inIst(expr, 1, 2)} OR ${inIst(expr, 3, 4)})`

export async function loadTenantSpend(pool: Pool, cur: Period, opts: TenantSpendOptions = {}) {
  const prev = previousPeriod(cur)
  const bucket = bucketFor(cur)
  const params = periodParams(cur, prev)
  const margin = Number.isFinite(opts.margin) ? Number(opts.margin) : 0.25
  const msg = opts.messaging ?? DEFAULT_MESSAGING
  const msgFactor = 1 / (1 + Math.max(0, msg.marginPct) / 100)
  const shippingPct = Number.isFinite(opts.shippingPct) ? Math.max(0, Number(opts.shippingPct)) : 40
  const stores = opts.stores ?? EMPTY_STORE_SPEND

  const [buckets, tenants, ai, wallet, unbilled, domains, bills, calls] = await Promise.all([
    pool.query(`SELECT s.b::text AS bucket FROM (${bucketSeries(bucket, 1, 2)}) s ORDER BY 1`, [cur.from, cur.to]),
    pool.query(`SELECT t.id::text AS id, COALESCE(t.display_name, t.slug) AS name, t.slug, t.status FROM tenants t`),
    pool.query(aiRowsSql(bucket, true), params),
    pool.query(
      `SELECT wl.tenant_id::text AS tenant_id, ${CAT} AS cat, ${curBucket('wl.occurred_at', bucket)},
              count(DISTINCT COALESCE(wl.awb, wl.external_ref, wl.id::text)) FILTER (WHERE wl.amount < 0)::int AS n,
              COALESCE(-SUM(wl.amount), 0)::numeric AS billed,
              COALESCE(-SUM(wl.amount / (1 + ${planMarginSql(String(margin))})), 0)::numeric AS at_plan_margin
       FROM wallet_ledger wl LEFT JOIN tenants t ON t.id = wl.tenant_id LEFT JOIN plans p ON p.id = t.plan_id
       WHERE wl.entry_type <> 'recharge' AND ${CAT} IN ('infra', ${sqlList(Object.keys(MESSAGE_CATEGORY))}, ${sqlList(SHIPPING_CATS)})
         AND ${either('wl.occurred_at')}
       GROUP BY 1, 2, 3, 4`,
      params
    ),
    // Sends in the flagship database that no wallet paid for: Jeffi Stores' own, before it was billed like a store.
    // messaging-service's sends are its wallet's pub:<id> debits, counted above.
    pool.query(
      `WITH paid AS (SELECT wl.external_ref FROM wallet_ledger wl WHERE wl.external_ref LIKE 'msg:%' OR wl.external_ref LIKE 'mail:%')
       SELECT ml.channel, ${curBucket('ml.sent_at', bucket)}, count(*)::int AS sends,
              count(*) FILTER (WHERE ml.price IS NOT NULL)::int AS priced,
              COALESCE(SUM(CASE WHEN ml.price IS NOT NULL THEN ABS(ml.price) * $8::numeric
                                WHEN ml.delivery_status IN ('failed', 'undelivered') THEN 0
                                WHEN ml.channel = 'sms' THEN $5::numeric ELSE $6::numeric END), 0)::numeric AS cost
       FROM message_logs ml
       WHERE (ml.direction IS NULL OR ml.direction = 'outbound') AND ml.channel IN ('sms', 'whatsapp') AND ${either('ml.sent_at')}
         AND NOT EXISTS (SELECT 1 FROM paid WHERE paid.external_ref = 'msg:' || ml.provider_sid)
         AND ml.provider IS DISTINCT FROM '${VIA_MESSAGING_SERVICE}'
       GROUP BY 1, 2, 3
       UNION ALL
       SELECT 'email', ${curBucket('e.sent_at', bucket)}, count(*)::int, 0, (count(*) * $7::numeric)::numeric
       FROM email_logs e
       WHERE e.status = 'sent' AND ${either('e.sent_at')}
         AND NOT EXISTS (SELECT 1 FROM paid WHERE paid.external_ref = 'mail:' || e.message_id)
         AND (e.metadata->>'via') IS DISTINCT FROM 'messaging-service'
       GROUP BY 1, 2, 3`,
      [...params, msg.sms, msg.whatsapp, msg.email, msgFactor]
    ),
    pool.query(
      `SELECT d.tenant_id::text AS tenant_id, ${curBucket('d.at', bucket)}, count(*)::int AS n, COALESCE(SUM(d.cost), 0)::numeric AS cost
       FROM (
         SELECT o.tenant_id, o.registered_at AS at, o.cost_usd * COALESCE(o.usd_inr, $5::numeric) AS cost
         FROM tenant_domain_orders o WHERE o.registered_at IS NOT NULL AND o.cost_usd IS NOT NULL
         UNION ALL
         SELECT r.tenant_id, r.updated_at, r.cost_usd * COALESCE(r.usd_inr, $5::numeric)
         FROM tenant_domain_renewals r WHERE r.status = 'done' AND r.cost_usd IS NOT NULL
       ) d
       WHERE ${either('d.at')}
       GROUP BY 1, 2, 3`,
      [...params, opts.usdInr ?? USD_INR_RATE]
    ),
    // Bills by UTC day; a hand-entered bill spread evenly over its days. Credits are not spend.
    pool.query(
      `WITH d AS (
         SELECT c.provider, c.service, c.category, c.tenant_id, g.d::date AS day,
                c.amount_inr / ((COALESCE(c.period_end, c.day) - c.day) + 1) AS amount
         FROM platform_costs c
         CROSS JOIN LATERAL generate_series(c.day, COALESCE(c.period_end, c.day), interval '1 day') AS g(d)
         WHERE c.category <> 'credits' AND c.day <= $2::date AND COALESCE(c.period_end, c.day) >= $3::date)
       SELECT provider, service, category, tenant_id::text AS tenant_id, (day BETWEEN $1::date AND $2::date) AS cur,
              CASE WHEN day BETWEEN $1::date AND $2::date THEN date_trunc('${bucket}', day)::date::text END AS bucket,
              COALESCE(SUM(amount), 0)::numeric AS amount
       FROM d WHERE day BETWEEN $3::date AND $2::date AND (day BETWEEN $1::date AND $2::date OR day <= $4::date)
       GROUP BY 1, 2, 3, 4, 5, 6`,
      params
    ),
    // Outreach calls are Jeffi Stores' own sales program.
    pool.query(
      `SELECT c.provider, ${curBucket('c.ended_at', bucket)}, count(*)::int AS n, (COALESCE(SUM(c.cost_paise), 0) / 100.0)::numeric AS cost
       FROM outreach_calls c
       WHERE c.cost_paise IS NOT NULL AND ${either('c.ended_at')}
       GROUP BY 1, 2, 3`,
      params
    ),
  ])

  const bucketKeys = buckets.rows.map(r => String(r.bucket))
  const accs = new Map<string, Acc>()
  const item = (tenantId: string | null, key: string, init: Omit<Acc, 'key' | 'tenant_id' | 'units' | 'cur' | 'prev' | 'buckets'>) => {
    const id = `${tenantId ?? ''}|${key}`
    let a = accs.get(id)
    if (!a) accs.set(id, (a = { key, tenant_id: tenantId, ...init, units: 0, cur: 0, prev: 0, buckets: new Map() }))
    return a
  }
  const put = (a: Acc, isCur: boolean, bucketKey: unknown, v: number, units = 0) => {
    if (!isCur) {
      a.prev += v
      return
    }
    a.cur += v
    a.units += units
    if (bucketKey != null) a.buckets.set(String(bucketKey), (a.buckets.get(String(bucketKey)) ?? 0) + v)
  }

  // AI: the flagship database's calls (by wallet), then each own-database store's.
  const features = new Map<string, { tenant_id: string; feature: string; calls: number; cost: number; providers: Set<string> }>()
  const selfHosted = new Map<string, SelfHostedRow>()
  const aiRows = [
    ...ai.rows.map(r => ({ ...r, tenant_id: String(r.tenant_id) })),
    ...stores.rows.map(r => ({ ...r })),
  ]
  for (const r of aiRows) {
    const tid = String(r.tenant_id)
    const provider = String(r.provider)
    const capability = String(r.capability || 'text')
    const isCur = r.cur === true
    const calls = num(r.calls)
    const cost = num(r.cost)
    if (SELF_HOSTED.has(provider)) {
      if (!isCur) continue
      const k = `${tid}|${provider}`
      const s = selfHosted.get(k) ?? { tenant_id: tid, provider, label: providerLabel(provider), calls: 0, cost: 0 }
      selfHosted.set(k, s)
      s.calls += calls
      s.cost += cost
      continue
    }
    const a = item(tid, `ai:${provider}:${capability}`, { category: 'ai', service: provider, label: providerLabel(provider), detail: capability, basis: 'recorded', spread: 'ai' })
    put(a, isCur, r.bucket, cost, calls)
    if (!isCur) continue
    const feature = String(r.feature ?? '')
    const fk = `${tid}|${feature}`
    const f = features.get(fk) ?? { tenant_id: tid, feature, calls: 0, cost: 0, providers: new Set<string>() }
    features.set(fk, f)
    f.calls += calls
    f.cost += cost
    if (cost > 0) f.providers.add(provider)
  }

  // Servers, messages and couriers from the wallets (every store's, the flagship's too).
  const shipFactor = 1 / (1 + shippingPct / 100)
  for (const r of wallet.rows) {
    const tid = String(r.tenant_id)
    const kind = String(r.cat)
    const isCur = r.cur === true
    if (kind === 'infra') {
      put(item(tid, 'servers', { category: 'cloud', service: 'aws', label: 'Store servers (AWS)', detail: null, basis: 'estimated', hint: 'servers' }), isCur, r.bucket, num(r.at_plan_margin), num(r.n))
    } else if (SHIPPING_CATS.includes(kind)) {
      put(item(tid, 'courier', { category: 'delivery', service: 'courier', label: 'Courier (platform account)', detail: null, basis: 'estimated', hint: 'courier' }), isCur, r.bucket, num(r.billed) * shipFactor, num(r.n))
    } else {
      const category = MESSAGE_CATEGORY[kind] ?? 'other'
      const a = item(tid, `messages:${kind}`, {
        category,
        service: kind,
        label: CHANNEL_LABEL[kind] ?? kind,
        detail: kind,
        basis: 'estimated',
        hint: 'messages',
      })
      put(a, isCur, r.bucket, num(r.billed) * msgFactor, num(r.n))
    }
  }

  const unpriced = new Map<string, number>()
  for (const r of unbilled.rows) {
    const ch = String(r.channel)
    const a = item(PLATFORM_TENANT_ID, `sends:${ch}`, {
      category: MESSAGE_CATEGORY[ch] ?? 'other',
      service: ch,
      label: `${CHANNEL_LABEL[ch] ?? ch} sends`,
      detail: ch,
      basis: 'recorded',
      hint: 'sends',
    })
    put(a, r.cur === true, r.bucket, num(r.cost), num(r.sends))
    if (r.cur === true) unpriced.set(a.key, (unpriced.get(a.key) ?? 0) + num(r.sends) - num(r.priced))
  }
  for (const [key, n] of unpriced) if (n > 0) accs.get(`${PLATFORM_TENANT_ID}|${key}`)!.basis = 'estimated'

  for (const r of domains.rows) {
    if (!r.tenant_id) continue
    put(item(String(r.tenant_id), 'domains', { category: 'other', service: 'domains', label: 'Domain registrations', detail: null, basis: 'recorded', spread: 'domains' }), r.cur === true, r.bucket, num(r.cost), num(r.n))
  }

  for (const r of calls.rows) {
    const provider = String(r.provider) === 'twilio_test' ? 'twilio' : String(r.provider)
    put(
      item(PLATFORM_TENANT_ID, `calls:${provider}`, {
        category: 'other',
        service: provider,
        label: `Outreach calls (${billerLabel(provider)})`,
        detail: null,
        basis: 'recorded',
        hint: 'calls',
      }),
      r.cur === true,
      r.bucket,
      num(r.cost),
      num(r.n)
    )
  }

  // Bills. One that names a store is that store's, and replaces its estimate in the same category; an AI or domains
  // bill that names none is spread over the calls or registrations it pays for; any other is not tied to a store.
  type Bill = { tenant_id: string | null; category: string; provider: string; service: string; cur: number; prev: number; buckets: Map<string, number> }
  const billMap = new Map<string, Bill>()
  for (const r of bills.rows) {
    const tid = r.tenant_id ? String(r.tenant_id) : null
    const k = `${tid ?? ''}|${r.category}|${r.provider}|${r.service ?? ''}`
    const b = billMap.get(k) ?? { tenant_id: tid, category: String(r.category), provider: String(r.provider), service: String(r.service || ''), cur: 0, prev: 0, buckets: new Map() }
    billMap.set(k, b)
    const v = num(r.amount)
    if (r.cur === true) {
      b.cur += v
      if (r.bucket != null) b.buckets.set(String(r.bucket), (b.buckets.get(String(r.bucket)) ?? 0) + v)
    } else b.prev += v
  }

  const billCategory = (b: Bill): SpendCategory => {
    if (b.category === 'ai') return 'ai'
    if (/google|gcp/.test(b.provider) && GOOGLE_API.test(b.service)) return 'apis'
    if (b.category === 'cloud') return 'cloud'
    return 'other'
  }
  const billItem = (b: Bill, tid: string | null) => {
    const category = b.category === 'messaging' ? messagingBillCategory(b.service) : billCategory(b)
    const a = item(tid, `bill:${b.category}:${b.provider}:${b.service || '*'}`, {
      category,
      service: b.provider,
      label: b.category === 'ai' ? providerLabel(b.provider) : `${billerLabel(b.provider)} · ${b.service || 'Other'}`,
      detail: b.service || null,
      basis: 'billed',
      hint: b.category === 'fees' ? 'fees' : undefined,
    })
    a.cur += b.cur
    a.prev += b.prev
    for (const [k, v] of b.buckets) a.buckets.set(k, (a.buckets.get(k) ?? 0) + v)
    return a
  }

  // Named bills first: a store's AWS line replaces its server estimate, its messaging bill its message estimates.
  const replaced = new Set<string>()
  for (const b of billMap.values()) {
    if (!b.tenant_id) continue
    billItem(b, b.tenant_id)
    const giveWay = (pred: (a: Acc) => boolean) => {
      for (const a of accs.values()) {
        if (a.tenant_id !== b.tenant_id || a.basis === 'billed' || !pred(a)) continue
        const tag = `${a.tenant_id}|${a.key}`
        if (b.cur !== 0) {
          a.cur = 0
          a.buckets = new Map()
          a.replaced = true
        }
        if (b.prev !== 0) a.prev = 0
        replaced.add(tag)
      }
    }
    if (b.category === 'cloud' && b.provider === 'aws') giveWay(a => a.key === 'servers')
    if (b.category === 'messaging') giveWay(a => /^(messages|sends):/.test(a.key) && !a.key.endsWith(':email'))
    if (b.category === 'domains') giveWay(a => a.key === 'domains')
    if (b.category === 'ai') giveWay(a => a.category === 'ai' && a.service === b.provider)
  }

  // Unnamed bills: spread, or shared.
  const spreadOver = (pool: Acc[], b: { cur: number; prev: number; buckets: Map<string, number> }, hint: SpendHint) => {
    const curSum = pool.reduce((n, a) => n + a.cur, 0)
    const prevSum = pool.reduce((n, a) => n + a.prev, 0)
    const fc = b.cur !== 0 && curSum > 0 ? b.cur / curSum : null
    const fp = b.prev !== 0 && prevSum > 0 ? b.prev / prevSum : null
    for (const a of pool) {
      if (fc != null) {
        a.cur *= fc
        for (const [k, v] of a.buckets) a.buckets.set(k, v * fc)
        a.basis = 'billed'
        a.hint = hint
      }
      if (fp != null) a.prev *= fp
    }
    return { cur: fc == null ? b.cur : 0, prev: fp == null ? b.prev : 0 }
  }
  const unnamed = [...billMap.values()].filter(b => !b.tenant_id)
  const sumBills = (bs: Bill[]) => {
    const out = { cur: 0, prev: 0, buckets: new Map<string, number>() }
    for (const b of bs) {
      out.cur += b.cur
      out.prev += b.prev
      for (const [k, v] of b.buckets) out.buckets.set(k, (out.buckets.get(k) ?? 0) + v)
    }
    return out
  }
  const left = (bs: Bill[], rest: { cur: number; prev: number }) => {
    // What no usage explains stays shared, line by line in proportion.
    const total = sumBills(bs)
    for (const b of bs) {
      const sc = total.cur ? rest.cur / total.cur : 0
      const sp = total.prev ? rest.prev / total.prev : 0
      if (!sc && !sp) continue
      billItem({ ...b, cur: b.cur * sc, prev: b.prev * sp, buckets: new Map([...b.buckets].map(([k, v]) => [k, v * sc])) }, null)
    }
  }
  for (const provider of new Set(unnamed.filter(b => b.category === 'ai').map(b => b.provider))) {
    const bs = unnamed.filter(b => b.category === 'ai' && b.provider === provider)
    const pool = [...accs.values()].filter(a => a.tenant_id && a.category === 'ai' && a.service === provider && a.basis !== 'billed' && !replaced.has(`${a.tenant_id}|${a.key}`))
    left(bs, spreadOver(pool, sumBills(bs), 'billShared'))
  }
  for (const [cat, hint] of [['domains', 'domainsShared']] as const) {
    const bs = unnamed.filter(b => b.category === cat)
    if (!bs.length) continue
    const pool = [...accs.values()].filter(a => a.tenant_id && a.spread === cat && !replaced.has(`${a.tenant_id}|${a.key}`))
    left(bs, spreadOver(pool, sumBills(bs), hint))
  }
  // A messaging bill that names no store (Twilio's) also holds numbers, inbound and calls: not spread over sends.
  for (const b of unnamed.filter(b => !['ai', 'domains'].includes(b.category))) billItem(b, null)

  // Out.
  const all = [...accs.values()].filter(a => round2(a.cur) || round2(a.prev))
  const out = (a: Acc): SpendItem => ({
    key: a.key,
    tenant_id: a.tenant_id,
    category: a.category,
    service: a.service,
    label: a.label,
    detail: a.detail,
    basis: a.basis,
    units: a.units,
    ...change(a.cur, a.prev),
    buckets: Object.fromEntries(bucketKeys.map(k => [k, round2(a.buckets.get(k) ?? 0)])),
    ...(a.hint ? { hint: a.hint } : {}),
    ...(a.replaced ? { replaced: true } : {}),
  })
  const items = all.filter(a => a.tenant_id).map(out).sort((a, b) => b.cur - a.cur || a.label.localeCompare(b.label))
  const shared = all.filter(a => !a.tenant_id).map(out).sort((a, b) => b.cur - a.cur || a.label.localeCompare(b.label))

  const zero = () => Object.fromEntries(SPEND_CATEGORIES.map(c => [c, 0])) as Record<SpendCategory, number>
  const rows: TenantSpendRow[] = tenants.rows.map(t => {
    const mine = items.filter(i => i.tenant_id === t.id)
    const by = zero()
    for (const i of mine) by[i.category] = round2(by[i.category] + i.cur)
    const cur = mine.reduce((n, i) => n + i.cur, 0)
    const prevSum = mine.reduce((n, i) => n + i.prev, 0)
    return { id: String(t.id), name: String(t.name), slug: String(t.slug), status: String(t.status), flagship: t.id === PLATFORM_TENANT_ID, total: change(cur, prevSum), by }
  })
  rows.sort((a, b) => b.total.cur - a.total.cur || Number(b.flagship) - Number(a.flagship) || a.name.localeCompare(b.name))

  const aiFeatures: AiFeatureRow[] = [...features.values()]
    .filter(f => round2(f.cost) > 0)
    .map(f => ({ tenant_id: f.tenant_id, feature: f.feature, label: aiFeatureLabel(f.feature), calls: f.calls, cost: round2(f.cost), providers: [...f.providers].sort().map(providerLabel) }))
    .sort((a, b) => b.cost - a.cost || a.feature.localeCompare(b.feature))

  return {
    range: cur,
    previous_range: prev,
    bucket,
    buckets: bucketKeys,
    tenants: rows,
    items,
    shared,
    ai_features: aiFeatures,
    self_hosted: [...selfHosted.values()].map(s => ({ ...s, cost: round2(s.cost) })).sort((a, b) => b.cost - a.cost),
    store_dbs: { read: stores.read, shared: stores.shared, failed: stores.failed },
    margins: { messaging: msg.marginPct, shipping: shippingPct },
  }
}

export type TenantSpend = Awaited<ReturnType<typeof loadTenantSpend>>

/** A messaging bill's channel by its service name; one that names no channel (Twilio's "All usage") is Other. */
function messagingBillCategory(service: string): SpendCategory {
  if (/whatsapp/i.test(service)) return 'whatsapp'
  if (/\bsms\b/i.test(service)) return 'sms'
  if (/email|ses\b/i.test(service)) return 'email'
  return 'other'
}
