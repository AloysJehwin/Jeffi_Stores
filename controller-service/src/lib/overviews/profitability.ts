import type { Pool } from 'pg'
import { bucketFor, delta, previousPeriod, ratio, type Bucket, type Period } from '@/lib/overview/period'
import { aiFeatureLabel } from '@/lib/ai/feature-labels'
import { MESSAGING_COST_INR, PUBLIC_MARGIN, USD_INR_RATE } from '@jeffi/pricing'
import { MESSAGE_CHANNELS, REVENUE_ROWS_SQL, alignSeries, revenueStreams, type Change } from './controller-home'
import { PLATFORM_TENANT_ID, bucketSeries, inIst, istBucket, num, periodParams, planMarginSql, round2 } from './ecom-platform'
import { EMPTY_STORE_AI, type StoreAiResult } from './profitability-store-ai'

// Billing → Profitability: the whole platform, or one store (`tenantId`).
// Income: what stores were billed, as the Overview counts it (REVENUE_ROWS_SQL: subscription charges by line,
// wallet usage by category net of refunds, site designs paid for, order commission), plus wallet top-ups as cash
// received (not revenue). A design paid for before its store exists is platform income with no store yet.
// Spend: what the platform spends, from what it records:
// - AI providers: ai_usage.cost_inr (the gateway's per-call provider cost) in the flagship database, plus each
//   own-database store's (profitability-store-ai). A flagship-database call is a store's when its wallet_ref matches that
//   store's AI wallet debit. Self-hosted providers carry a price-list cost but no provider bill: listed, not totalled.
// - Store servers (AWS): daily infra debits at each store's plan margin, as the Billing overview estimates them.
// - Messages: each channel's debits less the pricing sheet's margin (estimate). The flagship's own sends use
//   message_logs.price (the provider's reported price, in INR) where set, else the sheet's per-message cost.
// - Domains: registration and renewal cost (cost_usd at the order's rate).
// - Real bills (platform_costs, lib/costs): AWS and Azure by service, Anthropic by model, Twilio, Razorpay fees, and bills
//   entered by hand. Where a bill covers a period it wins: an AI provider's bill replaces its per-call cost, the AWS bill
//   the store-server estimate, any messaging bill the message estimates, any domains bill the recorded domain costs.
//   Credits (category 'credits', negative) are counted apart: spend is before credits, cash out after. Per store,
//   direct costs come from usage and bills that name the store; the rest is overhead, shared by income.
//   What still can't be pulled is listed on the page (BILL_GAPS).

export type SpendGroup = 'ai' | 'cloud' | 'messaging' | 'domains' | 'fees' | 'other'
/** billed: the provider's own bill; recorded: the platform's per-call or per-order record; estimated: derived. */
export type Basis = 'billed' | 'recorded' | 'estimated'

export const SPEND_GROUPS: SpendGroup[] = ['ai', 'cloud', 'messaging', 'domains', 'fees', 'other']
export const SPEND_GROUP_LABEL: Record<SpendGroup, string> = {
  ai: 'AI providers',
  cloud: 'Cloud',
  messaging: 'Messaging',
  domains: 'Domains',
  fees: 'Payment fees',
  other: 'Other',
}

export const PROVIDER_LABEL: Record<string, string> = {
  anthropic: 'Anthropic (Claude)',
  azure: 'Azure OpenAI & Speech',
  google: 'Google (Gemini, Veo)',
  replicate: 'Replicate',
  sarvam: 'Sarvam',
  openai: 'OpenAI',
  ollama: 'Ollama (self-hosted)',
  razer: 'Razer GPU (self-hosted)',
  paddleocr: 'PaddleOCR (self-hosted)',
  'sd-webui': 'Stable Diffusion (self-hosted)',
  pexels: 'Pexels',
  pixabay: 'Pixabay',
  auto: 'Unresolved',
}
export const SELF_HOSTED = new Set(['ollama', 'razer', 'paddleocr', 'sd-webui'])

export const providerLabel = (p: string) => PROVIDER_LABEL[p] ?? p.replace(/[_-]/g, ' ').replace(/^\w/, c => c.toUpperCase())

const BILLER_LABEL: Record<string, string> = { aws: 'AWS', azure: 'Azure', anthropic: 'Anthropic', twilio: 'Twilio', razorpay: 'Razorpay', google: 'Google', gcp: 'Google Cloud' }
/** Who sent a (non-AI) bill: AWS, Azure, Twilio, Razorpay, or the provider as typed. */
export const billerLabel = (p: string) => BILLER_LABEL[p] ?? p.replace(/[_-]/g, ' ').replace(/^\w/, c => c.toUpperCase())

export const CHANNEL_LABEL: Record<string, string> = {
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  email: 'Email',
  rcs: 'RCS',
  voice: 'Voice',
  campaign: 'Campaigns',
  media: 'Message media',
}

/** What the bill sources still can't pull, and what to do about each. */
export const BILL_GAPS = [
  {
    key: 'no_api',
    title: 'Replicate, Sarvam',
    body: 'Neither has a billing API: their spend is the gateway price list times usage per call, which is what they charge per use.',
    needs: 'Record an invoice or a prepaid top-up with Record a bill if it should replace the per-call cost.',
  },
  {
    key: 'fixed',
    title: 'Fixed charges',
    body: 'Number rentals, plan fees and anything billed monthly rather than per use (Exotel number, DLT, domains renewed outside the platform).',
    needs: 'Record each with Record a bill over the month it covers.',
  },
] as const

export const DEFAULT_MESSAGING = { marginPct: Math.round(PUBLIC_MARGIN * 100), ...MESSAGING_COST_INR }

export interface SpendOptions {
  /** Only this store's spend. */
  tenantId?: string | null
  /** Catalog infra margin, for a store whose plan has none. */
  margin?: number
  /** The message pricing sheet's margin (%) and per-message cost (₹). */
  messaging?: { marginPct: number; sms: number; whatsapp: number; email: number }
  /** USD→INR for a domain cost stored without its rate. */
  usdInr?: number
  /** Own-database stores' AI cost (readStoreAiCosts). */
  storeAi?: StoreAiResult
}

export interface SpendLine extends Change {
  key: string
  label: string
  group: SpendGroup
  basis: Basis
  hint?: string
}

export interface AiProviderSpend {
  provider: string
  label: string
  self_hosted: boolean
  calls: number
  /** The gateway's per-call cost. */
  cost: Change
  /** The provider's bill, where one covers a period. */
  billed: Change | null
  /** This period's cost on calls charged to a store's wallet, and on the platform's own. */
  for_stores: number
  for_platform: number
}

export interface AiFeatureSpend {
  feature: string
  label: string
  calls: number
  cost: number
  providers: string[]
}

export interface StoreCost {
  ai: number
  servers: number
  messaging: number
  domains: number
  fees: number
}

interface LineAcc {
  key: string
  label: string
  group: SpendGroup
  basis: Basis
  /** Matches a bill to the estimate it replaces ('*' = any provider). */
  provider: string
  hint?: string
  cur: number
  prev: number
  /** Current-period amount per bucket. */
  buckets: Map<string, number>
}

const put = (l: LineAcc, isCur: boolean, bucketKey: unknown, v: number) => {
  if (!isCur) {
    l.prev += v
    return
  }
  l.cur += v
  if (bucketKey != null) l.buckets.set(String(bucketKey), (l.buckets.get(String(bucketKey)) ?? 0) + v)
}

const spendOf = (p: AiProviderSpend) => p.billed?.cur ?? p.cost.cur

const change = (cur: unknown, prev: unknown): Change => {
  const c = round2(num(cur))
  const p = round2(num(prev))
  return { cur: c, prev: p, delta: delta(c, p) }
}

type Acc = { cur: number; prev: number }
const acc = (): Acc => ({ cur: 0, prev: 0 })
const add = (a: Acc, cur: boolean, v: number) => {
  if (cur) a.cur += v
  else a.prev += v
}
const sumChange = (xs: Change[]) =>
  change(
    xs.reduce((n, x) => n + x.cur, 0),
    xs.reduce((n, x) => n + x.prev, 0)
  )

const CAT = `COALESCE(wl.category, wl.entry_type)`
const MESSAGE_CATS = [...MESSAGE_CHANNELS, 'media']
const sqlList = (xs: readonly string[]) => xs.map(x => `'${x}'`).join(', ')
const curBucket = (expr: string, bucket: Bucket) =>
  `${inIst(expr, 1, 2)} AS cur, CASE WHEN ${inIst(expr, 1, 2)} THEN ${istBucket(expr, bucket)}::text END AS bucket`
const either = (expr: string) => `(${inIst(expr, 1, 2)} OR ${inIst(expr, 3, 4)})`
/** ` AND <col> = $i` when scoped to one store. */
const scoped = (tenantId: string | null | undefined, col: string, i: number) => (tenantId ? ` AND ${col} = $${i}::uuid` : '')
const scopeParam = (tenantId: string | null | undefined) => (tenantId ? [tenantId] : [])

// Store AI debits in the window (and a day before, for a call that straddles midnight), so a call's wallet_ref finds
// its store. $3 is the previous period's start.
const AI_STORE_REFS = `w AS (
  SELECT DISTINCT ON (wl.external_ref) wl.external_ref, wl.tenant_id
  FROM wallet_ledger wl
  WHERE wl.external_ref IS NOT NULL AND ${CAT} = 'ai' AND wl.tenant_id <> '${PLATFORM_TENANT_ID}'
    AND wl.occurred_at >= (($3::date - 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
  ORDER BY wl.external_ref, wl.occurred_at)`

// ── Income ──────────────────────────────────────────────────────────────────────────────

export async function loadIncome(pool: Pool, cur: Period, tenantId?: string | null) {
  const prev = previousPeriod(cur)
  const bucket = bucketFor(cur)
  const params = [...periodParams(cur, prev), ...scopeParam(tenantId)]
  const seriesIn = (from: string, to: string) =>
    pool.query(
      `WITH r AS (${REVENUE_ROWS_SQL}),
            s AS (SELECT ${istBucket('r.at', bucket)} AS b, SUM(r.amount) AS v FROM r WHERE ${inIst('r.at', 1, 2)}${scoped(tenantId, 'r.tenant_id', 3)} GROUP BY 1)
       SELECT b.b::text AS bucket, COALESCE(s.v, 0)::numeric AS v FROM (${bucketSeries(bucket, 1, 2)}) b LEFT JOIN s ON s.b = b.b ORDER BY b.b`,
      [from, to, ...scopeParam(tenantId)]
    )
  const [byStream, curSeries, prevSeries, wallet] = await Promise.all([
    pool.query(
      `WITH r AS (${REVENUE_ROWS_SQL})
       SELECT r.stream,
              COALESCE(SUM(r.amount) FILTER (WHERE ${inIst('r.at', 1, 2)}), 0)::numeric AS cur,
              COALESCE(SUM(r.amount) FILTER (WHERE ${inIst('r.at', 3, 4)}), 0)::numeric AS prev
       FROM r WHERE ${either('r.at')}${scoped(tenantId, 'r.tenant_id', 5)}
       GROUP BY 1`,
      params
    ),
    seriesIn(cur.from, cur.to),
    seriesIn(prev.from, prev.to),
    pool.query(
      `SELECT COALESCE(SUM(wl.amount) FILTER (WHERE wl.entry_type = 'recharge' AND ${inIst('wl.occurred_at', 1, 2)}), 0)::numeric AS topups,
              COALESCE(SUM(wl.amount) FILTER (WHERE wl.entry_type = 'recharge' AND ${inIst('wl.occurred_at', 3, 4)}), 0)::numeric AS topups_prev,
              count(*) FILTER (WHERE wl.entry_type = 'recharge' AND ${inIst('wl.occurred_at', 1, 2)})::int AS topup_count,
              (SELECT COALESCE(SUM(tw.balance), 0) FROM tenant_wallets tw
                WHERE tw.tenant_id <> '${PLATFORM_TENANT_ID}'${scoped(tenantId, 'tw.tenant_id', 5)})::numeric AS balance
       FROM wallet_ledger wl
       WHERE wl.tenant_id <> '${PLATFORM_TENANT_ID}' AND ${either('wl.occurred_at')}${scoped(tenantId, 'wl.tenant_id', 5)}`,
      params
    ),
  ])
  const w = wallet.rows[0] ?? {}
  return {
    range: cur,
    previous_range: prev,
    bucket,
    ...revenueStreams(byStream.rows),
    series: alignSeries(
      curSeries.rows.map(x => ({ bucket: String(x.bucket), v: num(x.v) })),
      prevSeries.rows.map(x => ({ v: num(x.v) }))
    ),
    topups: change(w.topups, w.topups_prev),
    topup_count: num(w.topup_count),
    wallet_balance: round2(num(w.balance)),
  }
}

export type Income = Awaited<ReturnType<typeof loadIncome>>

// ── Spend ──────────────────────────────────────────────────────────────────────────────

export async function loadSpend(pool: Pool, cur: Period, opts: SpendOptions = {}) {
  const prev = previousPeriod(cur)
  const bucket = bucketFor(cur)
  const tid = opts.tenantId || null
  const params = [...periodParams(cur, prev), ...scopeParam(tid)]
  const margin = Number.isFinite(opts.margin) ? Number(opts.margin) : 0.25
  const msg = opts.messaging ?? DEFAULT_MESSAGING
  const storeAi = opts.storeAi ?? EMPTY_STORE_AI
  const storeRows = tid ? storeAi.rows.filter(r => r.tenant_id === tid) : storeAi.rows
  const storeFeatures = tid ? (storeAi.features ?? []).filter(r => r.tenant_id === tid) : storeAi.features ?? []
  const nothing = Promise.resolve({ rows: [] as Record<string, unknown>[] })

  const [buckets, ai, aiFeatures, wallet, flagship, domains, bills, calls] = await Promise.all([
    pool.query(`SELECT s.b::text AS bucket FROM (${bucketSeries(bucket, 1, 2)}) s ORDER BY 1`, [cur.from, cur.to]),
    pool.query(
      `WITH ${AI_STORE_REFS}
       SELECT u.provider, w.tenant_id::text AS tenant_id, ${curBucket('u.created_at', bucket)},
              count(*)::int AS calls, COALESCE(SUM(u.cost_inr), 0)::numeric AS cost
       FROM ai_usage u LEFT JOIN w ON w.external_ref = u.wallet_ref
       WHERE ${either('u.created_at')}${scoped(tid, 'w.tenant_id', 5)}
       GROUP BY 1, 2, 3, 4`,
      params
    ),
    pool.query(
      `WITH ${AI_STORE_REFS}
       SELECT u.provider, u.feature, count(*)::int AS calls, COALESCE(SUM(u.cost_inr), 0)::numeric AS cost
       FROM ai_usage u LEFT JOIN w ON w.external_ref = u.wallet_ref
       WHERE ${inIst('u.created_at', 1, 2)}${scoped(tid, 'w.tenant_id', 4)}
       GROUP BY 1, 2`,
      [cur.from, cur.to, prev.from, ...scopeParam(tid)]
    ),
    pool.query(
      `SELECT wl.tenant_id::text AS tenant_id, CASE WHEN ${CAT} = 'infra' THEN 'servers' ELSE ${CAT} END AS kind,
              ${curBucket('wl.occurred_at', bucket)},
              count(DISTINCT COALESCE(wl.external_ref, wl.id::text)) FILTER (WHERE wl.amount < 0)::int AS n,
              COALESCE(-SUM(wl.amount), 0)::numeric AS billed,
              COALESCE(-SUM(wl.amount / (1 + ${planMarginSql(String(margin))})), 0)::numeric AS at_plan_margin
       FROM wallet_ledger wl LEFT JOIN tenants t ON t.id = wl.tenant_id LEFT JOIN plans p ON p.id = t.plan_id
       WHERE wl.tenant_id <> '${PLATFORM_TENANT_ID}' AND wl.entry_type <> 'recharge'
         AND ${CAT} IN ('infra', ${sqlList(MESSAGE_CATS)}) AND ${either('wl.occurred_at')}${scoped(tid, 'wl.tenant_id', 5)}
       GROUP BY 1, 2, 3, 4`,
      params
    ),
    // The flagship's own sends belong to the platform, never to a store.
    tid
      ? nothing
      : pool.query(
          `SELECT ml.channel, ${curBucket('ml.sent_at', bucket)}, count(*)::int AS sends,
                  count(*) FILTER (WHERE ml.price IS NOT NULL)::int AS priced,
                  COALESCE(SUM(CASE WHEN ml.price IS NOT NULL THEN ABS(ml.price) * $8::numeric
                                    WHEN ml.delivery_status IN ('failed', 'undelivered') THEN 0
                                    WHEN ml.channel = 'sms' THEN $5::numeric ELSE $6::numeric END), 0)::numeric AS cost
           FROM message_logs ml
           WHERE (ml.direction IS NULL OR ml.direction = 'outbound') AND ml.channel IN ('sms', 'whatsapp') AND ${either('ml.sent_at')}
           GROUP BY 1, 2, 3
           UNION ALL
           SELECT 'email', ${curBucket('e.sent_at', bucket)}, count(*)::int, 0, (count(*) * $7::numeric)::numeric
           FROM email_logs e
           WHERE e.status = 'sent' AND ${either('e.sent_at')}
           GROUP BY 1, 2, 3`,
          [...periodParams(cur, prev), msg.sms, msg.whatsapp, msg.email, 1 / (1 + Math.max(0, msg.marginPct) / 100)]
        ),
    pool.query(
      `SELECT d.tenant_id::text AS tenant_id, ${curBucket('d.at', bucket)}, count(*)::int AS n, COALESCE(SUM(d.cost), 0)::numeric AS cost
       FROM (
         SELECT o.tenant_id, o.registered_at AS at, o.cost_usd * COALESCE(o.usd_inr, $${tid ? 6 : 5}::numeric) AS cost
         FROM tenant_domain_orders o WHERE o.registered_at IS NOT NULL AND o.cost_usd IS NOT NULL
         UNION ALL
         SELECT r.tenant_id, r.updated_at, r.cost_usd * COALESCE(r.usd_inr, $${tid ? 6 : 5}::numeric)
         FROM tenant_domain_renewals r WHERE r.status = 'done' AND r.cost_usd IS NOT NULL
       ) d
       WHERE ${either('d.at')}${scoped(tid, 'd.tenant_id', 5)}
       GROUP BY 1, 2, 3`,
      [...params, opts.usdInr ?? USD_INR_RATE]
    ),
    // Bills by UTC day; a hand-entered bill spread evenly over its days. The previous period ends the day before $1.
    pool.query(
      `WITH d AS (
         SELECT c.provider, c.service, c.category, c.tenant_id, g.d::date AS day,
                c.amount_inr / ((COALESCE(c.period_end, c.day) - c.day) + 1) AS amount
         FROM platform_costs c
         CROSS JOIN LATERAL generate_series(c.day, COALESCE(c.period_end, c.day), interval '1 day') AS g(d)
         WHERE c.day <= $2::date AND COALESCE(c.period_end, c.day) >= $3::date${scoped(tid, 'c.tenant_id', 5)})
       SELECT provider, service, category, tenant_id::text AS tenant_id, (day BETWEEN $1::date AND $2::date) AS cur,
              CASE WHEN day BETWEEN $1::date AND $2::date THEN date_trunc('${bucket}', day)::date::text END AS bucket,
              COALESCE(SUM(amount), 0)::numeric AS amount
       FROM d WHERE day BETWEEN $3::date AND $2::date AND (day BETWEEN $1::date AND $2::date OR day <= $4::date)
       GROUP BY 1, 2, 3, 4, 5, 6`,
      params
    ),
    // Outreach calls' telephony at the provider's price per call (lib/costs/call-prices): the platform's own program.
    tid
      ? nothing
      : pool.query(
          `SELECT c.provider, ${curBucket('c.ended_at', bucket)}, count(*)::int AS n, (COALESCE(SUM(c.cost_paise), 0) / 100.0)::numeric AS cost
           FROM outreach_calls c
           WHERE c.cost_paise IS NOT NULL AND ${either('c.ended_at')}
           GROUP BY 1, 2, 3`,
          periodParams(cur, prev)
        ),
  ])

  const bucketKeys = buckets.rows.map(r => String(r.bucket))
  const nf = (n: number) => n.toLocaleString('en-IN')
  const rs = (n: number) => `Rs ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

  // Every spend line, with its current-period buckets, so a line a bill replaces drops out of the chart too.
  const lineMap = new Map<string, LineAcc>()
  const line = (key: string, init: Omit<LineAcc, 'key' | 'cur' | 'prev' | 'buckets'>) => {
    let l = lineMap.get(key)
    if (!l) lineMap.set(key, (l = { key, ...init, cur: 0, prev: 0, buckets: new Map() }))
    return l
  }

  // AI: the flagship database (store calls matched by wallet_ref), then the own-database stores.
  const providers = new Map<string, Acc & { calls: number; stores: number; platform: number }>()
  const gateway = new Map<string, LineAcc>()
  const perTenantAi = new Map<string, Map<string, number>>()
  const aiRows = [
    ...ai.rows.map(r => ({
      provider: String(r.provider),
      tenant_id: (r.tenant_id as string | null) ?? null,
      cur: r.cur === true,
      bucket: r.bucket as string | null,
      calls: num(r.calls),
      cost: num(r.cost),
    })),
    ...storeRows.map(r => ({ ...r, tenant_id: r.tenant_id as string | null })),
  ]
  const selfHosted = acc()
  for (const r of aiRows) {
    const p = providers.get(r.provider) ?? { ...acc(), calls: 0, stores: 0, platform: 0 }
    providers.set(r.provider, p)
    add(p, r.cur, r.cost)
    if (SELF_HOSTED.has(r.provider)) {
      add(selfHosted, r.cur, r.cost)
      if (r.cur) p.calls += r.calls
      continue
    }
    let g = gateway.get(r.provider)
    if (!g) gateway.set(r.provider, (g = { key: `ai:${r.provider}`, label: providerLabel(r.provider), group: 'ai', basis: 'recorded', provider: r.provider, cur: 0, prev: 0, buckets: new Map() }))
    put(g, r.cur, r.bucket, r.cost)
    if (!r.cur) continue
    p.calls += r.calls
    if (r.tenant_id) {
      p.stores += r.cost
      const t = perTenantAi.get(r.tenant_id) ?? new Map<string, number>()
      perTenantAi.set(r.tenant_id, t)
      t.set(r.provider, (t.get(r.provider) ?? 0) + r.cost)
    } else p.platform += r.cost
  }

  const features = new Map<string, { calls: number; cost: number; providers: Set<string> }>()
  for (const r of [...aiFeatures.rows.map(x => ({ provider: String(x.provider), feature: String(x.feature ?? ''), calls: num(x.calls), cost: num(x.cost) })), ...storeFeatures]) {
    if (SELF_HOSTED.has(r.provider)) continue
    const f = features.get(r.feature) ?? { calls: 0, cost: 0, providers: new Set<string>() }
    features.set(r.feature, f)
    f.calls += r.calls
    f.cost += r.cost
    if (r.cost > 0) f.providers.add(r.provider)
  }
  const aiFeaturesOut: AiFeatureSpend[] = [...features.entries()]
    .map(([feature, f]) => ({ feature, label: aiFeatureLabel(feature), calls: f.calls, cost: round2(f.cost), providers: [...f.providers].sort().map(providerLabel) }))
    .filter(f => f.cost > 0)
    .sort((a, b) => b.cost - a.cost || a.feature.localeCompare(b.feature))

  // Store servers and messages, estimated from what the wallets were billed.
  const estServers = new Map<string, number>()
  const estMessaging = new Map<string, number>()
  const channelCounts = new Map<string, number>()
  const msgFactor = 1 / (1 + Math.max(0, msg.marginPct) / 100)
  for (const r of wallet.rows) {
    const isCur = r.cur === true
    const kind = String(r.kind)
    const cost = kind === 'servers' ? num(r.at_plan_margin) : num(r.billed) * msgFactor
    const l =
      kind === 'servers'
        ? line('servers', { label: 'Store servers (AWS)', group: 'cloud', basis: 'estimated', provider: 'aws', hint: 'server debits at the plan margin' })
        : line(`messages:${kind}`, { label: `Store ${CHANNEL_LABEL[kind] ?? kind}`, group: 'messaging', basis: 'estimated', provider: '*' })
    put(l, isCur, r.bucket, cost)
    if (!isCur) continue
    if (kind !== 'servers') channelCounts.set(kind, (channelCounts.get(kind) ?? 0) + num(r.n))
    if (r.tenant_id) {
      const m = kind === 'servers' ? estServers : estMessaging
      m.set(String(r.tenant_id), (m.get(String(r.tenant_id)) ?? 0) + cost)
    }
  }
  for (const [ch, n] of channelCounts) lineMap.get(`messages:${ch}`)!.hint = `${nf(n)} charged; cost is the charge less the ${msg.marginPct}% margin`

  let sends = 0
  let priced = 0
  for (const r of flagship.rows) {
    const l = line('flagship_messages', { label: 'Flagship messages', group: 'messaging', basis: 'estimated', provider: '*' })
    put(l, r.cur === true, r.bucket, num(r.cost))
    if (r.cur !== true) continue
    sends += num(r.sends)
    priced += num(r.priced)
  }
  const fm = lineMap.get('flagship_messages')
  if (fm) {
    fm.basis = sends > 0 && priced === sends ? 'recorded' : 'estimated'
    fm.hint = `${nf(sends)} sends${priced ? `, ${nf(priced)} at the provider's price` : ''}`
  }

  const recDomains = new Map<string, number>()
  let domainCount = 0
  for (const r of domains.rows) {
    const l = line('domains', { label: 'Domain registrations', group: 'domains', basis: 'recorded', provider: '*' })
    put(l, r.cur === true, r.bucket, num(r.cost))
    if (r.cur !== true) continue
    domainCount += num(r.n)
    if (r.tenant_id) recDomains.set(String(r.tenant_id), (recDomains.get(String(r.tenant_id)) ?? 0) + num(r.cost))
  }
  if (lineMap.has('domains')) lineMap.get('domains')!.hint = `${domainCount} registered or renewed`

  // Real bills. AI bills fold into their provider's line; the rest are lines of their own, one per billed service.
  // Credits are kept apart: they don't change what running the platform costs, only what is paid.
  const billAi = new Map<string, LineAcc>()
  const billTenant = new Map<string, Record<string, number>>()
  let msgBillShared = 0
  const credits = new Map<string, Acc & { key: string; label: string; provider: string }>()
  for (const r of bills.rows) {
    const cat = String(r.category) as SpendGroup | 'credits'
    const provider = String(r.provider)
    const isCur = r.cur === true
    const v = num(r.amount)
    if (cat === 'credits') {
      const service = String(r.service || '') || 'Credit'
      const key = `credit:${provider}:${service}`
      const c = credits.get(key) ?? { ...acc(), key, label: `${billerLabel(provider)} · ${service}`, provider }
      credits.set(key, c)
      add(c, isCur, v)
      continue
    }
    if (cat === 'ai') {
      let b = billAi.get(provider)
      if (!b) billAi.set(provider, (b = { key: `bill:ai:${provider}`, label: providerLabel(provider), group: 'ai', basis: 'billed', provider, cur: 0, prev: 0, buckets: new Map() }))
      put(b, isCur, r.bucket, v)
    } else {
      const service = String(r.service || '') || 'Other'
      put(line(`bill:${cat}:${provider}:${service}`, { label: `${billerLabel(provider)} · ${service}`, group: cat, basis: 'billed', provider }), isCur, r.bucket, v)
    }
    if (isCur && !r.tenant_id && cat === 'messaging') msgBillShared += v
    if (isCur && r.tenant_id) {
      const t = billTenant.get(String(r.tenant_id)) ?? {}
      billTenant.set(String(r.tenant_id), t)
      t[cat] = (t[cat] ?? 0) + v
    }
  }

  // One AI line per provider: its bill for a period the bill covers, else the gateway's per-call cost.
  for (const p of new Set([...gateway.keys(), ...billAi.keys()])) {
    const g = gateway.get(p)
    const b = billAi.get(p)
    const useCur = !!b && b.cur !== 0
    const usePrev = !!b && b.prev !== 0
    const calls = providers.get(p)?.calls ?? 0
    lineMap.set(`ai:${p}`, {
      key: `ai:${p}`,
      label: providerLabel(p),
      group: 'ai',
      basis: useCur ? 'billed' : 'recorded',
      provider: p,
      hint: useCur
        ? `the provider's bill${calls ? `; gateway per-call ${rs(round2(g?.cur ?? 0))} over ${nf(calls)} call${calls === 1 ? '' : 's'}` : ''}`
        : `${nf(calls)} call${calls === 1 ? '' : 's'}`,
      cur: useCur ? b!.cur : g?.cur ?? 0,
      prev: usePrev ? b!.prev : g?.prev ?? 0,
      buckets: useCur ? b!.buckets : g?.buckets ?? new Map(),
    })
  }

  // An estimate or internal record gives way to a bill that covers the same thing in that period.
  const billed = (isCur: boolean, group: SpendGroup, provider?: string) =>
    [...lineMap.values()].some(l => l.basis === 'billed' && l.key.startsWith('bill:') && l.group === group && (!provider || l.provider === provider) && (isCur ? l.cur : l.prev) !== 0)
  const giveWay = (key: string, group: SpendGroup, provider?: string) => {
    const l = lineMap.get(key)
    if (!l) return
    const cur = billed(true, group, provider)
    const prev = billed(false, group, provider)
    if (cur) {
      l.cur = 0
      l.buckets = new Map()
    }
    if (prev) l.prev = 0
    if (cur || prev) l.hint = `${l.hint ? `${l.hint}; ` : ''}replaced by the bill${cur && prev ? '' : cur ? ' this period' : ' last period'}`
  }
  // Flagship and store message estimates, before a messaging bill replaces them: the shares a bill is split by.
  const msgEstCur = new Map([...lineMap.values()].filter(l => l.key.startsWith('messages:') || l.key === 'flagship_messages').map(l => [l.key, l.cur]))
  for (const r of calls.rows) {
    const provider = String(r.provider) === 'twilio_test' ? 'twilio' : String(r.provider)
    const l = line(`calls:${provider}`, {
      label: provider === 'twilio' ? 'Outreach test calls (Twilio)' : `Outreach calls (${billerLabel(provider)})`,
      group: 'messaging',
      basis: 'recorded',
      provider,
      hint: 'telephony at the provider’s price per call',
    })
    put(l, r.cur === true, r.bucket, num(r.cost))
  }
  giveWay('servers', 'cloud', 'aws')
  for (const k of [...lineMap.keys()].filter(k => k.startsWith('messages:') || k === 'flagship_messages')) giveWay(k, 'messaging')
  // Twilio's bill already holds its test calls; Exotel sends no bill, so its per-call prices stand.
  giveWay('calls:twilio', 'messaging', 'twilio')
  giveWay('domains', 'domains')

  // A provider's many billed services: the six largest, the rest as one line.
  for (const [group, provider] of Array.from(new Set([...lineMap.values()].filter(l => l.key.startsWith('bill:')).map(l => `${l.group}|${l.provider}`)), x => x.split('|'))) {
    const ls = [...lineMap.values()].filter(l => l.key.startsWith(`bill:${group}:${provider}:`)).sort((a, b) => b.cur - a.cur || b.prev - a.prev)
    if (ls.length <= 7) continue
    const rest = line(`bill:${group}:${provider}:*`, { label: `${billerLabel(provider)} · other services`, group: group as SpendGroup, basis: 'billed', provider })
    for (const l of ls.slice(6)) {
      rest.cur += l.cur
      rest.prev += l.prev
      for (const [k, v] of l.buckets) rest.buckets.set(k, (rest.buckets.get(k) ?? 0) + v)
      lineMap.delete(l.key)
    }
    rest.hint = `${ls.length - 6} more services`
  }

  const all = [...lineMap.values()]
  const lines: SpendLine[] = all
    .filter(l => !SELF_HOSTED.has(l.provider) && (round2(l.cur) || round2(l.prev)))
    .map(l => ({ key: l.key, label: l.label, group: l.group, basis: l.basis, hint: l.hint, ...change(l.cur, l.prev) }))
    .sort((a, b) => b.cur - a.cur || a.label.localeCompare(b.label))
  const byGroup = (g?: SpendGroup) => sumChange(lines.filter(l => !g || l.group === g))
  const basisSum = (b: Basis) => round2(lines.filter(l => l.basis === b).reduce((n, l) => n + l.cur, 0))

  const series = new Map<string, number>(bucketKeys.map(k => [k, 0]))
  for (const l of all) for (const [k, v] of l.buckets) if (series.has(k)) series.set(k, series.get(k)! + v)

  const aiProviders: AiProviderSpend[] = [...new Set([...providers.keys(), ...billAi.keys()])]
    .map(provider => {
      const p = providers.get(provider) ?? { ...acc(), calls: 0, stores: 0, platform: 0 }
      const b = billAi.get(provider)
      return {
        provider,
        label: providerLabel(provider),
        self_hosted: SELF_HOSTED.has(provider),
        calls: p.calls,
        cost: change(p.cur, p.prev),
        billed: b && (b.cur || b.prev) ? change(b.cur, b.prev) : null,
        for_stores: round2(p.stores),
        for_platform: round2(p.platform),
      }
    })
    .filter(p => p.calls || p.cost.cur || p.cost.prev || p.billed)
    .sort((a, b) => Number(a.self_hosted) - Number(b.self_hosted) || spendOf(b) - spendOf(a) || a.provider.localeCompare(b.provider))
  const aiLines = lines.filter(l => l.group === 'ai')
  const seriesKeys = aiLines.filter(l => l.cur > 0).map(l => l.key.slice(3))

  // Per store, the direct cost of serving it:
  // - AI: its calls' per-call cost, scaled to the provider's bill where one covers the period (each caller's share of
  //   the bill is its share of the per-call cost);
  // - servers, messages, domains: a bill that names the store, else its estimate or record; a messaging bill is split
  //   by each sender's share of the message estimates (the flagship's share stays with the platform);
  // - gateway fees from the bill.
  // Everything else (Azure, untagged AWS, the platform's own AI and messages, unassigned bills) is overhead, which
  // loadStoreProfit shares out by income.
  const aiScale = (p: string) => {
    const bill = billAi.get(p)?.cur ?? 0
    const perCall = gateway.get(p)?.cur ?? 0
    return bill !== 0 && perCall > 0 ? bill / perCall : 1
  }
  // A platform-wide messaging bill scales the estimates of senders without a bill of their own.
  const ownMsgBill = (id: string) => (billTenant.get(id)?.messaging ?? 0) !== 0
  const msgEst = [...msgEstCur.values()].reduce((n, v) => n + v, 0) - [...estMessaging].reduce((n, [id, v]) => n + (ownMsgBill(id) ? v : 0), 0)
  const msgScale = msgBillShared !== 0 && msgEst > 0 ? msgBillShared / msgEst : 1
  const tenantIds = new Set([...perTenantAi.keys(), ...estServers.keys(), ...estMessaging.keys(), ...recDomains.keys(), ...billTenant.keys()])
  const pick = (cat: string, est: Map<string, number>, id: string, scale = 1) => {
    const billed = billTenant.get(id)?.[cat]
    return billed !== undefined && billed !== 0 ? billed : (est.get(id) ?? 0) * scale
  }
  const perTenant = Object.fromEntries(
    [...tenantIds].map(id => [
      id,
      {
        ai: round2([...(perTenantAi.get(id) ?? new Map<string, number>())].reduce((n, [p, v]) => n + v * aiScale(p), 0)),
        servers: round2(pick('cloud', estServers, id)),
        messaging: round2(pick('messaging', estMessaging, id, msgScale)),
        domains: round2(pick('domains', recDomains, id)),
        fees: round2(billTenant.get(id)?.fees ?? 0),
      },
    ])
  ) as Record<string, StoreCost>
  const direct = Object.values(perTenant).reduce((n, c) => n + c.ai + c.servers + c.messaging + c.domains + c.fees, 0)
  const total = byGroup()
  const creditLines = [...credits.values()]
    .map(c => ({ key: c.key, label: c.label, provider: c.provider, ...change(c.cur, c.prev) }))
    .filter(c => c.cur || c.prev)
    .sort((a, b) => a.cur - b.cur || a.label.localeCompare(b.label))
  const creditTotal = sumChange(creditLines)

  return {
    range: cur,
    previous_range: prev,
    bucket,
    tenant_id: tid,
    total,
    /** Credits applied to bills (negative), and what was paid after them. */
    credits: { total: creditTotal, lines: creditLines },
    cash_out: change(total.cur + creditTotal.cur, total.prev + creditTotal.prev),
    /** This period's spend not tied to a store (whole-platform view): loadStoreProfit shares it out by income. */
    overhead: tid ? 0 : round2(Math.max(0, total.cur - direct)),
    groups: Object.fromEntries(SPEND_GROUPS.map(g => [g, byGroup(g)])) as Record<SpendGroup, Change>,
    /** This period's spend by how it is known: the provider's bill, the platform's own record, or an estimate. */
    basis: { billed: basisSum('billed'), recorded: basisSum('recorded'), estimated: basisSum('estimated') },
    lines,
    ai: {
      providers: aiProviders,
      paid: sumChange(aiLines),
      self_hosted: change(selfHosted.cur, selfHosted.prev),
      for_stores: round2(aiProviders.filter(p => !p.self_hosted).reduce((n, p) => n + p.for_stores, 0)),
      for_platform: round2(aiProviders.filter(p => !p.self_hosted).reduce((n, p) => n + p.for_platform, 0)),
      features: aiFeaturesOut,
      series_keys: seriesKeys,
      series: bucketKeys.map(b => ({ bucket: b, ...Object.fromEntries(seriesKeys.map(k => [k, round2(lineMap.get(`ai:${k}`)?.buckets.get(b) ?? 0)])) })) as ({ bucket: string } & Record<string, number | string>)[],
      store_dbs: { read: storeAi.read, shared: storeAi.shared, failed: storeAi.failed },
    },
    messaging_margin_pct: msg.marginPct,
    series: [...series.entries()].map(([b, v]) => ({ bucket: b, out: round2(v) })),
    per_tenant: perTenant,
  }
}

export type Spend = Awaited<ReturnType<typeof loadSpend>>

/** Profit: income less spend, this period and the last, and the margin as a share of income. */
export function netProfit(income: Change, spend: Change) {
  const net = change(income.cur - spend.cur, income.prev - spend.prev)
  return { ...net, margin: ratio(net.cur, income.cur), margin_prev: ratio(net.prev, income.prev) }
}

/** Income and spend per bucket, zipped (both come from the same bucket series). */
export function flowSeries(income: Pick<Income, 'series'>, spend: Pick<Spend, 'series'>) {
  const out = new Map(spend.series.map(s => [s.bucket, s.out]))
  return income.series.map(s => {
    const o = out.get(s.bucket) ?? 0
    return { bucket: s.bucket, income: s.current, spend: o, profit: round2(s.current - o) }
  })
}

// ── Per store ───────────────────────────────────────────────────────────────────────────

export interface StoreProfitRow extends StoreCost {
  /** Its share of the platform's overhead, by income. */
  overhead: number
  id: string
  name: string
  billed: number
  cost: number
  net: number
  margin: number | null
}

/** Every store this period: what it was billed, the platform's direct cost of serving it, and the difference. */
export async function loadStoreProfit(pool: Pool, cur: Period, out: Pick<Spend, 'per_tenant'> & { overhead?: number }, limit = 200): Promise<StoreProfitRow[]> {
  const billed = await pool.query(
    `WITH r AS (${REVENUE_ROWS_SQL})
     SELECT r.tenant_id::text AS tenant_id, COALESCE(SUM(r.amount), 0)::numeric AS billed
     FROM r WHERE r.tenant_id IS NOT NULL AND ${inIst('r.at', 1, 2)} GROUP BY 1`,
    [cur.from, cur.to]
  )
  const byTenant = new Map<string, number>(billed.rows.map(r => [String(r.tenant_id), num(r.billed)]))
  // Overhead shared by income: a store billed 10% of the platform's income carries 10% of it.
  const income = [...byTenant].filter(([id, b]) => id !== PLATFORM_TENANT_ID && b > 0).reduce((n, [, b]) => n + b, 0)
  const overheadOf = (b: number) => (income > 0 && b > 0 ? round2(((out.overhead ?? 0) * b) / income) : 0)
  const ids = [...new Set([...byTenant.keys(), ...Object.keys(out.per_tenant)])].filter(id => id !== PLATFORM_TENANT_ID)
  if (!ids.length) return []
  const names = await pool.query(`SELECT t.id::text AS id, COALESCE(t.display_name, t.slug) AS name FROM tenants t WHERE t.id = ANY($1::uuid[])`, [ids])
  const nameOf = new Map<string, string>(names.rows.map(r => [String(r.id), String(r.name)]))
  return ids
    .filter(id => nameOf.has(id))
    .map(id => {
      const c: StoreCost = out.per_tenant[id] ?? { ai: 0, servers: 0, messaging: 0, domains: 0, fees: 0 }
      const b = round2(byTenant.get(id) ?? 0)
      const overhead = overheadOf(byTenant.get(id) ?? 0)
      const cost = round2(c.ai + c.servers + c.messaging + c.domains + (c.fees ?? 0) + overhead)
      const net = round2(b - cost)
      return { id, name: nameOf.get(id)!, billed: b, ai: c.ai, servers: c.servers, messaging: c.messaging, domains: c.domains, fees: c.fees ?? 0, overhead, cost, net, margin: ratio(net, b) }
    })
    .filter(r => r.billed || r.cost)
    .sort((a, b) => b.billed - a.billed || b.cost - a.cost || a.name.localeCompare(b.name))
    .slice(0, limit)
}

export interface StoreOption {
  id: string
  name: string
  slug: string
  status: string
}

/** Stores for the picker: every store but the platform, live ones first. */
export async function loadStoreOptions(pool: Pool): Promise<StoreOption[]> {
  const r = await pool.query(
    `SELECT t.id::text AS id, COALESCE(t.display_name, t.slug) AS name, t.slug, t.status
     FROM tenants t
     WHERE t.id <> '${PLATFORM_TENANT_ID}' AND t.status NOT IN ('rejected')
     ORDER BY (t.status = 'active') DESC, lower(COALESCE(t.display_name, t.slug))`
  )
  return r.rows.map(x => ({ id: String(x.id), name: String(x.name), slug: String(x.slug), status: String(x.status) }))
}
