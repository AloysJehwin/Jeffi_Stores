import type { Pool } from 'pg'
import { bucketFor, delta, previousPeriod, ratio, type Bucket, type Period } from '@/lib/overview/period'
import { aiFeatureLabel } from '@/lib/ai/feature-labels'
import { MESSAGING_COST_INR, PUBLIC_MARGIN, USD_INR_RATE } from '@jeffi/pricing'
import { MESSAGE_CHANNELS, REVENUE_ROWS_SQL, alignSeries, revenueStreams, type Change } from './controller-home'
import { PLATFORM_TENANT_ID, bucketSeries, inIst, istBucket, num, periodParams, planMarginSql, round2 } from './ecom-platform'
import { EMPTY_STORE_AI, type StoreAiResult } from './profitability-store-ai'

// Billing → Profitability: the whole platform, or one store (`tenantId`).
// Income: what stores were billed, as the Overview counts it (REVENUE_ROWS_SQL: subscription charges by line,
// wallet usage by category net of refunds, order commission), plus wallet top-ups as cash received (not revenue).
// Spend: what the platform spends, from what it records:
// - AI providers: ai_usage.cost_inr (the gateway's per-call provider cost) in the flagship database, plus each
//   own-database store's (profitability-store-ai). A flagship-database call is a store's when its wallet_ref matches that
//   store's AI wallet debit. Self-hosted providers carry a price-list cost but no provider bill: listed, not totalled.
// - Store servers (AWS): daily infra debits at each store's plan margin, as the Billing overview estimates them.
// - Messages: each channel's debits less the pricing sheet's margin (estimate). The flagship's own sends use
//   message_logs.price (the provider's reported price, in INR) where set, else the sheet's per-message cost.
// - Domains: registration and renewal cost (cost_usd at the order's rate).
// Cloud and provider invoices aren't stored anywhere; the page says so (NOT_RECORDED).

export type SpendGroup = 'ai' | 'cloud' | 'messaging' | 'domains'
export type Basis = 'recorded' | 'estimated'

export const SPEND_GROUPS: SpendGroup[] = ['ai', 'cloud', 'messaging', 'domains']
export const SPEND_GROUP_LABEL: Record<SpendGroup, string> = {
  ai: 'AI providers',
  cloud: 'Cloud',
  messaging: 'Messaging',
  domains: 'Domains',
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

export const CHANNEL_LABEL: Record<string, string> = {
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  email: 'Email',
  rcs: 'RCS',
  voice: 'Voice',
  campaign: 'Campaigns',
  media: 'Message media',
}

/** Bills the platform doesn't store, and what pulling each would take. */
export const NOT_RECORDED = [
  {
    key: 'aws',
    title: 'AWS account bill',
    body: 'Store EC2 nodes, the tenant edge, snapshots, S3, CloudFront, Route 53, SES and SMS. Only the store-server share billed to wallets is counted, as an estimate.',
    needs: 'AWS Cost Explorer (GetCostAndUsage by service and by the app/tenant tag, daily) with ce:GetCostAndUsage on the controller role.',
  },
  {
    key: 'azure',
    title: 'Azure bill',
    body: 'The platform cluster, its database, Key Vault and Azure OpenAI / Speech capacity. Shared by every store, so not split per store; credits are not netted.',
    needs: 'Azure Cost Management Query API with Cost Management Reader on the subscription, through the controller identity.',
  },
  {
    key: 'ai_invoices',
    title: 'AI provider invoices',
    body: 'AI spend is the gateway price list times usage per call, not the invoice, so discounts, minimums and failed-call billing can differ.',
    needs: 'Each provider’s usage or billing API (Anthropic cost report, Google Cloud billing export, Replicate, Sarvam) or a monthly invoice entry.',
  },
  {
    key: 'messaging',
    title: 'Messaging and calls bill',
    body: 'Twilio and AWS SMS / WhatsApp invoices, and outreach call minutes (outreach_calls.cost_paise is never written).',
    needs: 'Twilio Usage Records API; AWS End User Messaging through Cost Explorer.',
  },
  {
    key: 'fees',
    title: 'Payment gateway fees',
    body: 'Razorpay fees on subscription charges and wallet top-ups. Order fees are the seller’s, netted in their settlement.',
    needs: 'Razorpay settlement reports (fee and tax per payment) stored against billing_charges and top-ups.',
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
  cost: Change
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
}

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

  const [buckets, ai, aiFeatures, wallet, flagship, domains] = await Promise.all([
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
                  COALESCE(SUM(CASE WHEN ml.price IS NOT NULL THEN ABS(ml.price)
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
          [...periodParams(cur, prev), msg.sms, msg.whatsapp, msg.email]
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
  ])

  const series = new Map<string, number>(buckets.rows.map(r => [String(r.bucket), 0]))
  const providerSeries = new Map<string, Map<string, number>>(buckets.rows.map(r => [String(r.bucket), new Map()]))
  const toSeries = (bucketKey: unknown, v: number) => {
    if (bucketKey == null) return
    const k = String(bucketKey)
    if (series.has(k)) series.set(k, series.get(k)! + v)
  }
  const perTenant = new Map<string, StoreCost>()
  const tenant = (id: string) => {
    let c = perTenant.get(id)
    if (!c) perTenant.set(id, (c = { ai: 0, servers: 0, messaging: 0, domains: 0 }))
    return c
  }

  // AI: the flagship database (store calls matched by wallet_ref), then the own-database stores.
  const providers = new Map<string, Acc & { calls: number; stores: number; platform: number }>()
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
    if (SELF_HOSTED.has(r.provider)) add(selfHosted, r.cur, r.cost)
    if (!r.cur) continue
    p.calls += r.calls
    if (r.tenant_id) p.stores += r.cost
    else p.platform += r.cost
    if (SELF_HOSTED.has(r.provider)) continue
    if (r.tenant_id) tenant(r.tenant_id).ai += r.cost
    toSeries(r.bucket, r.cost)
    const ps = r.bucket == null ? undefined : providerSeries.get(String(r.bucket))
    if (ps) ps.set(r.provider, (ps.get(r.provider) ?? 0) + r.cost)
  }

  const aiProviders: AiProviderSpend[] = [...providers.entries()]
    .map(([provider, p]) => ({
      provider,
      label: providerLabel(provider),
      self_hosted: SELF_HOSTED.has(provider),
      calls: p.calls,
      cost: change(p.cur, p.prev),
      for_stores: round2(p.stores),
      for_platform: round2(p.platform),
    }))
    .filter(p => p.calls || p.cost.cur || p.cost.prev)
    .sort((a, b) => Number(a.self_hosted) - Number(b.self_hosted) || b.cost.cur - a.cost.cur || a.provider.localeCompare(b.provider))
  const paid = aiProviders.filter(p => !p.self_hosted)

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
  const servers = acc()
  const channels = new Map<string, Acc & { n: number; billed: number }>()
  const msgFactor = 1 / (1 + Math.max(0, msg.marginPct) / 100)
  for (const r of wallet.rows) {
    const isCur = r.cur === true
    const kind = String(r.kind)
    const cost = kind === 'servers' ? num(r.at_plan_margin) : num(r.billed) * msgFactor
    if (kind === 'servers') add(servers, isCur, cost)
    else {
      const ch = channels.get(kind) ?? { ...acc(), n: 0, billed: 0 }
      channels.set(kind, ch)
      add(ch, isCur, cost)
      if (isCur) {
        ch.n += num(r.n)
        ch.billed += num(r.billed)
      }
    }
    if (!isCur) continue
    toSeries(r.bucket, cost)
    if (r.tenant_id) tenant(String(r.tenant_id))[kind === 'servers' ? 'servers' : 'messaging'] += cost
  }

  const flagshipMessages = acc()
  let sends = 0
  let priced = 0
  for (const r of flagship.rows) {
    add(flagshipMessages, r.cur === true, num(r.cost))
    if (r.cur !== true) continue
    sends += num(r.sends)
    priced += num(r.priced)
    toSeries(r.bucket, num(r.cost))
  }

  const domainCost = acc()
  let domainCount = 0
  for (const r of domains.rows) {
    add(domainCost, r.cur === true, num(r.cost))
    if (r.cur !== true) continue
    domainCount += num(r.n)
    toSeries(r.bucket, num(r.cost))
    if (r.tenant_id) tenant(String(r.tenant_id)).domains += num(r.cost)
  }

  const nf = (n: number) => n.toLocaleString('en-IN')
  const lines: SpendLine[] = [
    ...paid.map(p => ({ key: `ai:${p.provider}`, label: p.label, group: 'ai' as const, basis: 'recorded' as const, hint: `${nf(p.calls)} call${p.calls === 1 ? '' : 's'}`, ...p.cost })),
    { key: 'servers', label: 'Store servers (AWS)', group: 'cloud', basis: 'estimated', hint: 'server debits at the plan margin', ...change(servers.cur, servers.prev) },
    ...[...channels.entries()].map(([ch, c]) => ({
      key: `messages:${ch}`,
      label: `Store ${CHANNEL_LABEL[ch] ?? ch}`,
      group: 'messaging' as const,
      basis: 'estimated' as const,
      hint: `${nf(c.n)} charged; cost is the charge less the ${msg.marginPct}% margin`,
      ...change(c.cur, c.prev),
    })),
    ...(tid
      ? []
      : [
          {
            key: 'flagship_messages',
            label: 'Flagship messages',
            group: 'messaging' as const,
            basis: (sends > 0 && priced === sends ? 'recorded' : 'estimated') as Basis,
            hint: `${nf(sends)} sends${priced ? `, ${nf(priced)} at the provider's price` : ''}`,
            ...change(flagshipMessages.cur, flagshipMessages.prev),
          },
        ]),
    { key: 'domains', label: 'Domain registrations', group: 'domains', basis: 'recorded', hint: `${domainCount} registered or renewed`, ...change(domainCost.cur, domainCost.prev) },
  ]
  const byGroup = (g?: SpendGroup) => sumChange(lines.filter(l => !g || l.group === g))
  const seriesKeys = paid.filter(p => p.cost.cur > 0).map(p => p.provider)

  return {
    range: cur,
    previous_range: prev,
    bucket,
    tenant_id: tid,
    total: byGroup(),
    groups: { ai: byGroup('ai'), cloud: byGroup('cloud'), messaging: byGroup('messaging'), domains: byGroup('domains') } as Record<SpendGroup, Change>,
    /** This period's spend that is recorded against estimated. */
    basis: {
      recorded: round2(lines.filter(l => l.basis === 'recorded').reduce((n, l) => n + l.cur, 0)),
      estimated: round2(lines.filter(l => l.basis === 'estimated').reduce((n, l) => n + l.cur, 0)),
    },
    lines: lines.filter(l => l.cur || l.prev).sort((a, b) => b.cur - a.cur || a.label.localeCompare(b.label)),
    ai: {
      providers: aiProviders,
      paid: sumChange(paid.map(p => p.cost)),
      self_hosted: change(selfHosted.cur, selfHosted.prev),
      for_stores: round2(paid.reduce((n, p) => n + p.for_stores, 0)),
      for_platform: round2(paid.reduce((n, p) => n + p.for_platform, 0)),
      features: aiFeaturesOut,
      series_keys: seriesKeys,
      series: [...providerSeries.entries()].map(([b, m]) => ({ bucket: b, ...Object.fromEntries(seriesKeys.map(k => [k, round2(m.get(k) ?? 0)])) })) as ({ bucket: string } & Record<string, number | string>)[],
      store_dbs: { read: storeAi.read, shared: storeAi.shared, failed: storeAi.failed },
    },
    messaging_margin_pct: msg.marginPct,
    series: [...series.entries()].map(([b, v]) => ({ bucket: b, out: round2(v) })),
    per_tenant: Object.fromEntries(
      [...perTenant.entries()].map(([id, c]) => [id, { ai: round2(c.ai), servers: round2(c.servers), messaging: round2(c.messaging), domains: round2(c.domains) }])
    ) as Record<string, StoreCost>,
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
  id: string
  name: string
  billed: number
  cost: number
  net: number
  margin: number | null
}

/** Every store this period: what it was billed, the platform's direct cost of serving it, and the difference. */
export async function loadStoreProfit(pool: Pool, cur: Period, out: Pick<Spend, 'per_tenant'>, limit = 200): Promise<StoreProfitRow[]> {
  const billed = await pool.query(
    `WITH r AS (${REVENUE_ROWS_SQL})
     SELECT r.tenant_id::text AS tenant_id, COALESCE(SUM(r.amount), 0)::numeric AS billed
     FROM r WHERE ${inIst('r.at', 1, 2)} GROUP BY 1`,
    [cur.from, cur.to]
  )
  const byTenant = new Map<string, number>(billed.rows.map(r => [String(r.tenant_id), num(r.billed)]))
  const ids = [...new Set([...byTenant.keys(), ...Object.keys(out.per_tenant)])].filter(id => id !== PLATFORM_TENANT_ID)
  if (!ids.length) return []
  const names = await pool.query(`SELECT t.id::text AS id, COALESCE(t.display_name, t.slug) AS name FROM tenants t WHERE t.id = ANY($1::uuid[])`, [ids])
  const nameOf = new Map<string, string>(names.rows.map(r => [String(r.id), String(r.name)]))
  return ids
    .filter(id => nameOf.has(id))
    .map(id => {
      const c = out.per_tenant[id] ?? { ai: 0, servers: 0, messaging: 0, domains: 0 }
      const b = round2(byTenant.get(id) ?? 0)
      const cost = round2(c.ai + c.servers + c.messaging + c.domains)
      const net = round2(b - cost)
      return { id, name: nameOf.get(id)!, billed: b, ...c, cost, net, margin: ratio(net, b) }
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
