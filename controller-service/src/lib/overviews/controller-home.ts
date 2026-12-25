import type { Pool } from 'pg'
import { bucketFor, delta, previousPeriod, ratio, type Bucket, type Period } from '@/lib/overview/period'
import type { AttentionItem } from '@/lib/overview/attention'
import { HAS_OPEN_QUESTION_SQL } from '@/lib/filters/entities/outreach-contacts-sql'
import { flagshipRegion } from '@controller/lib/ecom/flagship-ids'
import { PAID_DESIGNS_SQL } from '@controller/lib/site-studio/paid-designs'
import {
  ATTENTION_KINDS,
  ATTENTION_SQL,
  BILLING_MRR_SQL,
  BILLING_PAYING_SQL,
  HAS_BILLING_SQL,
  IS_PLATFORM,
  MRR_SQL,
  NOT_PLATFORM,
  PAYING_SQL,
  PLATFORM_TENANT_ID,
  SUBSCRIPTION_CHARGES_SQL,
  SUBSCRIPTION_CHARGE_KINDS_SQL,
  bucketSeries,
  buildAttention,
  inIst,
  inRupees,
  istBucket,
  num,
  periodParams,
  round2,
  type AttentionKind,
  type AttentionRow,
} from './ecom-platform'

// The controller Overview (controller.<root>/): one loader per dashboard section, each a few aggregate queries
// on the control-plane tables, so the sections load in parallel and fail on their own.
// Revenue is what the platform billed in the period: subscription charges by line kind (billing_charges, legacy
// settlement rows), wallet usage by category net of refunds (messaging, documents, AI, servers, domains and the
// wallet-paid subscription lines), site designs paid for in Your site (one row per payment, at its time:
// lib/site-studio/paid-designs.ts), and order commission. Top-ups and shipping are pass-through, not revenue.

export interface Change {
  cur: number
  prev: number
  delta: number | null
}

const change = (cur: unknown, prev: unknown): Change => {
  const c = round2(num(cur))
  const p = round2(num(prev))
  return { cur: c, prev: p, delta: delta(c, p) }
}

/** Two bucket series (this period, the previous one) zipped by position. */
export function alignSeries(cur: { bucket: string; v: number }[], prev: { v: number }[]) {
  return cur.map((c, i) => ({ bucket: c.bucket, current: round2(c.v), previous: round2(prev[i]?.v ?? 0) }))
}

// ── Stores ──────────────────────────────────────────────────────────────────────────────

const NEEDS_REVIEW = `(EXISTS (SELECT 1 FROM tenant_kyc k WHERE k.tenant_id = t.id AND k.status = 'pending') OR EXISTS (SELECT 1 FROM tenant_service_approvals a WHERE a.tenant_id = t.id AND a.status = 'pending'))`
const WENT_LIVE = `t.status IN ('active', 'suspended', 'terminated')`

export async function loadStores(pool: Pool, cur: Period) {
  const prev = previousPeriod(cur)
  const bucket = bucketFor(cur)
  const params = periodParams(cur, prev)
  const signupsIn = (a: number, b: number) =>
    `SELECT b.b::text AS bucket, count(t.id)::int AS v
       FROM (${bucketSeries(bucket, a, b)}) b
       LEFT JOIN tenants t ON ${istBucket('t.created_at', bucket)} = b.b AND ${inIst('t.created_at', a, b)} AND ${NOT_PLATFORM}
      GROUP BY b.b ORDER BY b.b`
  const [counts, curSeries, prevSeries] = await Promise.all([
    pool.query(
      // Jeffi Stores counts as a live store; it never signed up, so signups and conversion leave it out.
      `WITH t AS (SELECT t.*, 'store' = ANY(t.service_types) AS is_store, ${NOT_PLATFORM} AS customer FROM tenants t)
       SELECT count(*)::int AS total,
              count(*) FILTER (WHERE t.status = 'active')::int AS live,
              count(*) FILTER (WHERE t.status IN ('pending_approval', 'awaiting_payment', 'provisioning'))::int AS setting_up,
              count(*) FILTER (WHERE t.status = 'provisioning')::int AS provisioning,
              count(*) FILTER (WHERE ${NEEDS_REVIEW} AND t.status NOT IN ('rejected', 'terminated'))::int AS in_review,
              count(*) FILTER (WHERE t.status = 'suspended')::int AS suspended,
              count(*) FILTER (WHERE t.status = 'terminated')::int AS churned,
              count(*) FILTER (WHERE t.status = 'rejected')::int AS rejected,
              count(*) FILTER (WHERE t.customer AND ${inIst('t.created_at', 1, 2)})::int AS signups,
              count(*) FILTER (WHERE t.customer AND ${inIst('t.created_at', 3, 4)})::int AS signups_prev,
              count(*) FILTER (WHERE t.customer AND t.is_store AND ${inIst('t.created_at', 1, 2)})::int AS store_signups,
              count(*) FILTER (WHERE t.customer AND t.is_store AND ${inIst('t.created_at', 3, 4)})::int AS store_signups_prev,
              count(*) FILTER (WHERE t.customer AND t.is_store AND ${WENT_LIVE} AND ${inIst('t.created_at', 1, 2)})::int AS converted,
              count(*) FILTER (WHERE t.customer AND t.is_store AND ${WENT_LIVE} AND ${inIst('t.created_at', 3, 4)})::int AS converted_prev,
              (SELECT count(DISTINCT j.tenant_id)::int FROM provisioning_jobs j WHERE j.status = 'done' AND ${inIst('j.updated_at', 1, 2)}) AS went_live,
              (SELECT count(DISTINCT j.tenant_id)::int FROM provisioning_jobs j WHERE j.status = 'done' AND ${inIst('j.updated_at', 3, 4)}) AS went_live_prev
       FROM t`,
      params
    ),
    pool.query(signupsIn(1, 2), [cur.from, cur.to]),
    pool.query(signupsIn(1, 2), [prev.from, prev.to]),
  ])
  const r = counts.rows[0] ?? {}
  const conversion = ratio(num(r.converted), num(r.store_signups))
  const conversionPrev = ratio(num(r.converted_prev), num(r.store_signups_prev))
  return {
    range: cur,
    previous_range: prev,
    bucket,
    status: {
      total: num(r.total),
      live: num(r.live),
      setting_up: num(r.setting_up),
      provisioning: num(r.provisioning),
      in_review: num(r.in_review),
      suspended: num(r.suspended),
      churned: num(r.churned),
      rejected: num(r.rejected),
    },
    signups: change(r.signups, r.signups_prev),
    store_signups: change(r.store_signups, r.store_signups_prev),
    converted: change(r.converted, r.converted_prev),
    conversion: { cur: conversion, prev: conversionPrev, delta: delta(conversion, conversionPrev) },
    went_live: change(r.went_live, r.went_live_prev),
    series: alignSeries(
      curSeries.rows.map(x => ({ bucket: x.bucket, v: num(x.v) })),
      prevSeries.rows.map(x => ({ v: num(x.v) }))
    ),
  }
}

export type HomeStores = Awaited<ReturnType<typeof loadStores>>

// ── Revenue ─────────────────────────────────────────────────────────────────────────────

export const REVENUE_STREAMS = [
  'store_plan',
  'showcase_site',
  'messaging_addon',
  'ad_free',
  'showcase_multilingual',
  'other_subscription',
  'messaging',
  'documents',
  'ai',
  'servers',
  'domains',
  'site_design',
  'commission',
] as const
export type RevenueStream = (typeof REVENUE_STREAMS)[number]
export type RevenueGroup = 'subscriptions' | 'usage' | 'commission'

export const STREAM_GROUP: Record<RevenueStream, RevenueGroup> = {
  store_plan: 'subscriptions',
  showcase_site: 'subscriptions',
  messaging_addon: 'subscriptions',
  ad_free: 'subscriptions',
  showcase_multilingual: 'subscriptions',
  other_subscription: 'subscriptions',
  messaging: 'usage',
  documents: 'usage',
  ai: 'usage',
  servers: 'usage',
  domains: 'usage',
  site_design: 'usage',
  commission: 'commission',
}

export const STREAM_LABEL: Record<RevenueStream, string> = {
  store_plan: 'Store plans',
  showcase_site: 'Showcase sites',
  messaging_addon: 'Messaging add-on',
  ad_free: 'Ad-free',
  showcase_multilingual: 'Showcase Multilingual',
  other_subscription: 'Other charges',
  messaging: 'Messaging',
  documents: 'Documents',
  ai: 'AI',
  servers: 'Servers',
  domains: 'Domains',
  site_design: 'Site designs',
  commission: 'Order commission',
}

/** Wallet categories that are messages (media re-hosting rides along with a message but isn't one). */
export const MESSAGE_CHANNELS = ['sms', 'whatsapp', 'email', 'rcs', 'voice', 'campaign'] as const

const WALLET_STREAM: Record<string, RevenueStream> = {
  showcase: 'showcase_site',
  messaging_addon: 'messaging_addon',
  ad_free: 'ad_free',
  document: 'documents',
  ai: 'ai',
  infra: 'servers',
  domain: 'domains',
  media: 'messaging',
  ...Object.fromEntries(MESSAGE_CHANNELS.map(c => [c, 'messaging' as const])),
}

const sqlList = (xs: readonly string[]) => xs.map(x => `'${x}'`).join(', ')
const WALLET_CATEGORY = `COALESCE(wl.category, wl.entry_type)`
const WALLET_STREAM_SQL = `CASE ${WALLET_CATEGORY} ${Object.entries(WALLET_STREAM)
  .map(([c, s]) => `WHEN '${c}' THEN '${s}'`)
  .join(' ')} END`
const SUB_KINDS = ['store_plan', 'showcase_site', 'messaging_addon', 'ad_free', 'showcase_multilingual']

/** Every revenue row: at, tenant_id, stream, amount (rupees). */
export const REVENUE_ROWS_SQL = `
SELECT c.at, c.tenant_id, CASE WHEN c.kind IN (${sqlList(SUB_KINDS)}) THEN c.kind ELSE 'other_subscription' END AS stream, c.amount
  FROM (${SUBSCRIPTION_CHARGE_KINDS_SQL}) c
 WHERE c.tenant_id <> '${PLATFORM_TENANT_ID}'
UNION ALL
SELECT wl.occurred_at, wl.tenant_id, ${WALLET_STREAM_SQL}, -wl.amount
  FROM wallet_ledger wl
 WHERE wl.entry_type <> 'recharge' AND wl.tenant_id <> '${PLATFORM_TENANT_ID}' AND ${WALLET_CATEGORY} IN (${sqlList(Object.keys(WALLET_STREAM))})
UNION ALL
SELECT d.at, d.tenant_id, 'site_design', d.amount
  FROM (${PAID_DESIGNS_SQL}) d
 WHERE d.tenant_id IS DISTINCT FROM '${PLATFORM_TENANT_ID}'
UNION ALL
SELECT x.occurred_at, x.tenant_id, 'commission', x.platform_commission
  FROM tenant_transactions x
 WHERE x.status <> 'failed' AND x.platform_commission <> 0 AND x.tenant_id <> '${PLATFORM_TENANT_ID}' AND ${inRupees('x')}`

export interface StreamRevenue extends Change {
  stream: RevenueStream
  label: string
  group: RevenueGroup
}

/** One row per stream that billed something in either period, biggest first, plus the group and grand totals. */
export function revenueStreams(rows: { stream: string; cur: unknown; prev: unknown }[]) {
  const streams: StreamRevenue[] = REVENUE_STREAMS.map(stream => {
    const r = rows.find(x => x.stream === stream)
    return { stream, label: STREAM_LABEL[stream], group: STREAM_GROUP[stream], ...change(r?.cur, r?.prev) }
  })
    .filter(s => s.cur !== 0 || s.prev !== 0)
    .sort((a, b) => b.cur - a.cur)
  const sum = (g?: RevenueGroup) => {
    const xs = streams.filter(s => !g || s.group === g)
    return change(
      xs.reduce((n, s) => n + s.cur, 0),
      xs.reduce((n, s) => n + s.prev, 0)
    )
  }
  return {
    streams,
    total: sum(),
    groups: { subscriptions: sum('subscriptions'), usage: sum('usage'), commission: sum('commission') },
  }
}

export async function loadRevenue(pool: Pool, cur: Period) {
  const prev = previousPeriod(cur)
  const bucket = bucketFor(cur)
  const params = periodParams(cur, prev)
  const seriesIn = (a: number, b: number) =>
    `WITH r AS (${REVENUE_ROWS_SQL}),
          s AS (SELECT ${istBucket('r.at', bucket)} AS b, SUM(r.amount) AS v FROM r WHERE ${inIst('r.at', a, b)} GROUP BY 1)
     SELECT b.b::text AS bucket, COALESCE(s.v, 0)::numeric AS v FROM (${bucketSeries(bucket, a, b)}) b LEFT JOIN s ON s.b = b.b ORDER BY b.b`
  const [byStream, curSeries, prevSeries, wallet, walletSeries, snapshot] = await Promise.all([
    pool.query(
      `WITH r AS (${REVENUE_ROWS_SQL})
       SELECT r.stream,
              COALESCE(SUM(r.amount) FILTER (WHERE ${inIst('r.at', 1, 2)}), 0)::numeric AS cur,
              COALESCE(SUM(r.amount) FILTER (WHERE ${inIst('r.at', 3, 4)}), 0)::numeric AS prev
       FROM r WHERE ${inIst('r.at', 1, 2)} OR ${inIst('r.at', 3, 4)}
       GROUP BY 1`,
      params
    ),
    pool.query(seriesIn(1, 2), [cur.from, cur.to]),
    pool.query(seriesIn(1, 2), [prev.from, prev.to]),
    pool.query(
      `SELECT COALESCE(SUM(wl.amount) FILTER (WHERE wl.entry_type = 'recharge' AND ${inIst('wl.occurred_at', 1, 2)}), 0)::numeric AS topups,
              COALESCE(SUM(wl.amount) FILTER (WHERE wl.entry_type = 'recharge' AND ${inIst('wl.occurred_at', 3, 4)}), 0)::numeric AS topups_prev,
              count(*) FILTER (WHERE wl.entry_type = 'recharge' AND ${inIst('wl.occurred_at', 1, 2)})::int AS topup_count,
              COALESCE(-SUM(wl.amount) FILTER (WHERE wl.entry_type <> 'recharge' AND ${inIst('wl.occurred_at', 1, 2)}), 0)::numeric AS spend,
              COALESCE(-SUM(wl.amount) FILTER (WHERE wl.entry_type <> 'recharge' AND ${inIst('wl.occurred_at', 3, 4)}), 0)::numeric AS spend_prev
       FROM wallet_ledger wl
       WHERE wl.tenant_id <> '${PLATFORM_TENANT_ID}' AND (${inIst('wl.occurred_at', 1, 2)} OR ${inIst('wl.occurred_at', 3, 4)})`,
      params
    ),
    pool.query(
      `WITH s AS (
         SELECT ${istBucket('wl.occurred_at', bucket)} AS b,
                SUM(wl.amount) FILTER (WHERE wl.entry_type = 'recharge') AS topups,
                -SUM(wl.amount) FILTER (WHERE wl.entry_type <> 'recharge') AS spend
         FROM wallet_ledger wl
         WHERE wl.tenant_id <> '${PLATFORM_TENANT_ID}' AND ${inIst('wl.occurred_at', 1, 2)}
         GROUP BY 1)
       SELECT b.b::text AS bucket, COALESCE(s.topups, 0)::numeric AS topups, COALESCE(s.spend, 0)::numeric AS spend
       FROM (${bucketSeries(bucket, 1, 2)}) b LEFT JOIN s ON s.b = b.b ORDER BY b.b`,
      [cur.from, cur.to]
    ),
    pool.query(
      `SELECT (SELECT COALESCE(SUM(${MRR_SQL}), 0) FROM tenants t LEFT JOIN plans p ON p.id = t.plan_id
                WHERE ${NOT_PLATFORM} AND ${PAYING_SQL} AND NOT ${HAS_BILLING_SQL})::numeric AS legacy_mrr,
              (SELECT COALESCE(SUM(${BILLING_MRR_SQL}), 0) FROM billing_subscriptions b JOIN tenants t ON t.id = b.tenant_id
                WHERE b.is_current AND b.status IN ${BILLING_PAYING_SQL} AND ${NOT_PLATFORM})::numeric AS billing_mrr,
              (SELECT COALESCE(SUM(w.balance), 0) FROM tenant_wallets w WHERE w.tenant_id <> '${PLATFORM_TENANT_ID}')::numeric AS wallet_balance`
    ),
  ])
  const w = wallet.rows[0] ?? {}
  const s = snapshot.rows[0] ?? {}
  return {
    range: cur,
    previous_range: prev,
    bucket,
    ...revenueStreams(byStream.rows),
    series: alignSeries(
      curSeries.rows.map(x => ({ bucket: x.bucket, v: num(x.v) })),
      prevSeries.rows.map(x => ({ v: num(x.v) }))
    ),
    mrr: round2(num(s.legacy_mrr) + num(s.billing_mrr)),
    wallet: {
      topups: change(w.topups, w.topups_prev),
      topup_count: num(w.topup_count),
      spend: change(w.spend, w.spend_prev),
      balance: round2(num(s.wallet_balance)),
      series: walletSeries.rows.map(x => ({ bucket: x.bucket as string, topups: round2(num(x.topups)), spend: round2(num(x.spend)) })),
    },
  }
}

export type HomeRevenue = Awaited<ReturnType<typeof loadRevenue>>

// ── Usage ───────────────────────────────────────────────────────────────────────────────

// A billed message is one wallet debit per message id (msg:<sid> for store sends, pub:<id> for API workspaces);
// the flagship isn't billed, so its own sends come from message_logs.
const MESSAGE_DEBIT = `wl.amount < 0 AND wl.tenant_id <> '${PLATFORM_TENANT_ID}' AND ${WALLET_CATEGORY} IN (${sqlList(MESSAGE_CHANNELS)})`
const AI_DEBIT = `wl.amount < 0 AND wl.tenant_id <> '${PLATFORM_TENANT_ID}' AND ${WALLET_CATEGORY} = 'ai'`
const FLAGSHIP_SENT = `(ml.direction IS NULL OR ml.direction = 'outbound')`

export interface ChannelUsage {
  channel: string
  stores: number
  api: number
  flagship: number
  total: number
  prev: number
  delta: number | null
}

/** Fold per-source message counts into one row per channel, busiest first. */
export function channelUsage(rows: { channel: string; source: 'stores' | 'api' | 'flagship'; cur: unknown; prev: unknown }[]): ChannelUsage[] {
  const by = new Map<string, ChannelUsage>()
  for (const r of rows) {
    const ch = r.channel || 'other'
    const u = by.get(ch) ?? { channel: ch, stores: 0, api: 0, flagship: 0, total: 0, prev: 0, delta: null }
    u[r.source] += num(r.cur)
    u.total += num(r.cur)
    u.prev += num(r.prev)
    by.set(ch, u)
  }
  return [...by.values()]
    .map(u => ({ ...u, delta: delta(u.total, u.prev) }))
    .filter(u => u.total || u.prev)
    .sort((a, b) => b.total - a.total || a.channel.localeCompare(b.channel))
}

export async function loadUsage(pool: Pool, cur: Period) {
  const prev = previousPeriod(cur)
  const bucket = bucketFor(cur)
  const params = periodParams(cur, prev)
  // Pre-aggregated per bucket and joined, never correlated: a correlated subquery re-scans ai_usage per bucket.
  const seriesIn = (a: number, b: number) =>
    `WITH m AS (
       SELECT x.b, SUM(x.v) AS v FROM (
         SELECT ${istBucket('wl.occurred_at', bucket)} AS b, count(DISTINCT COALESCE(wl.external_ref, wl.id::text)) AS v
           FROM wallet_ledger wl WHERE ${MESSAGE_DEBIT} AND ${inIst('wl.occurred_at', a, b)} GROUP BY 1
         UNION ALL
         SELECT ${istBucket('ml.sent_at', bucket)}, count(*) FROM message_logs ml WHERE ${FLAGSHIP_SENT} AND ${inIst('ml.sent_at', a, b)} GROUP BY 1
       ) x GROUP BY x.b),
     ai AS (
       SELECT x.b, SUM(x.v) AS v FROM (
         SELECT ${istBucket('wl.occurred_at', bucket)} AS b, count(DISTINCT COALESCE(wl.external_ref, wl.id::text)) AS v
           FROM wallet_ledger wl WHERE ${AI_DEBIT} AND ${inIst('wl.occurred_at', a, b)} GROUP BY 1
         UNION ALL
         SELECT ${istBucket('u.created_at', bucket)}, count(*) FROM ai_usage u WHERE ${inIst('u.created_at', a, b)} GROUP BY 1
       ) x GROUP BY x.b)
     SELECT b.b::text AS bucket, COALESCE(m.v, 0)::int AS messages, COALESCE(ai.v, 0)::int AS ai
     FROM (${bucketSeries(bucket, a, b)}) b LEFT JOIN m ON m.b = b.b LEFT JOIN ai ON ai.b = b.b
     ORDER BY b.b`
  const [messages, ai, aiByCapability, curSeries, prevSeries] = await Promise.all([
    pool.query(
      `SELECT ${WALLET_CATEGORY} AS channel, CASE WHEN wl.external_ref LIKE 'pub:%' THEN 'api' ELSE 'stores' END AS source,
              count(DISTINCT COALESCE(wl.external_ref, wl.id::text)) FILTER (WHERE ${inIst('wl.occurred_at', 1, 2)})::int AS cur,
              count(DISTINCT COALESCE(wl.external_ref, wl.id::text)) FILTER (WHERE ${inIst('wl.occurred_at', 3, 4)})::int AS prev
       FROM wallet_ledger wl
       WHERE ${MESSAGE_DEBIT} AND (${inIst('wl.occurred_at', 1, 2)} OR ${inIst('wl.occurred_at', 3, 4)})
       GROUP BY 1, 2
       UNION ALL
       SELECT COALESCE(ml.channel, 'other'), 'flagship',
              count(*) FILTER (WHERE ${inIst('ml.sent_at', 1, 2)})::int,
              count(*) FILTER (WHERE ${inIst('ml.sent_at', 3, 4)})::int
       FROM message_logs ml
       WHERE ${FLAGSHIP_SENT} AND (${inIst('ml.sent_at', 1, 2)} OR ${inIst('ml.sent_at', 3, 4)})
       GROUP BY 1`,
      params
    ),
    pool.query(
      `WITH w AS (
         SELECT count(DISTINCT COALESCE(wl.external_ref, wl.id::text)) FILTER (WHERE wl.amount < 0 AND ${inIst('wl.occurred_at', 1, 2)})::int AS store_calls,
                count(DISTINCT COALESCE(wl.external_ref, wl.id::text)) FILTER (WHERE wl.amount < 0 AND ${inIst('wl.occurred_at', 3, 4)})::int AS store_calls_prev,
                count(DISTINCT wl.tenant_id) FILTER (WHERE wl.amount < 0 AND ${inIst('wl.occurred_at', 1, 2)})::int AS store_count,
                COALESCE(-SUM(wl.amount) FILTER (WHERE ${inIst('wl.occurred_at', 1, 2)}), 0)::numeric AS billed,
                COALESCE(-SUM(wl.amount) FILTER (WHERE ${inIst('wl.occurred_at', 3, 4)}), 0)::numeric AS billed_prev
         FROM wallet_ledger wl
         WHERE wl.tenant_id <> '${PLATFORM_TENANT_ID}' AND ${WALLET_CATEGORY} = 'ai' AND (${inIst('wl.occurred_at', 1, 2)} OR ${inIst('wl.occurred_at', 3, 4)})),
       u AS (
         SELECT count(*) FILTER (WHERE ${inIst('u.created_at', 1, 2)})::int AS platform_calls,
                count(*) FILTER (WHERE ${inIst('u.created_at', 3, 4)})::int AS platform_calls_prev,
                COALESCE(SUM(u.cost_inr) FILTER (WHERE ${inIst('u.created_at', 1, 2)}), 0)::numeric AS platform_cost,
                COALESCE(SUM(u.cost_inr) FILTER (WHERE ${inIst('u.created_at', 3, 4)}), 0)::numeric AS platform_cost_prev,
                count(*) FILTER (WHERE u.status = 'error' AND ${inIst('u.created_at', 1, 2)})::int AS platform_errors
         FROM ai_usage u WHERE ${inIst('u.created_at', 1, 2)} OR ${inIst('u.created_at', 3, 4)})
       SELECT w.*, u.* FROM w, u`,
      params
    ),
    pool.query(
      `SELECT COALESCE(u.capability, 'other') AS capability, count(*)::int AS calls, COALESCE(SUM(u.cost_inr), 0)::numeric AS cost
       FROM ai_usage u WHERE ${inIst('u.created_at', 1, 2)}
       GROUP BY 1 ORDER BY 2 DESC LIMIT 5`,
      [cur.from, cur.to]
    ),
    pool.query(seriesIn(1, 2), [cur.from, cur.to]),
    pool.query(seriesIn(1, 2), [prev.from, prev.to]),
  ])
  const channels = channelUsage(messages.rows)
  const a = ai.rows[0] ?? {}
  const sources = { stores: 0, api: 0, flagship: 0 }
  for (const c of channels) {
    sources.stores += c.stores
    sources.api += c.api
    sources.flagship += c.flagship
  }
  const totalMessages = channels.reduce((n, c) => n + c.total, 0)
  const prevMessages = channels.reduce((n, c) => n + c.prev, 0)
  return {
    range: cur,
    previous_range: prev,
    bucket,
    messages: { total: { cur: totalMessages, prev: prevMessages, delta: delta(totalMessages, prevMessages) }, sources, channels },
    ai: {
      store_calls: change(a.store_calls, a.store_calls_prev),
      store_count: num(a.store_count),
      billed: change(a.billed, a.billed_prev),
      platform_calls: change(a.platform_calls, a.platform_calls_prev),
      platform_cost: change(a.platform_cost, a.platform_cost_prev),
      platform_errors: num(a.platform_errors),
      calls: change(num(a.store_calls) + num(a.platform_calls), num(a.store_calls_prev) + num(a.platform_calls_prev)),
      by_capability: aiByCapability.rows.map(r => ({ capability: r.capability as string, calls: num(r.calls), cost: round2(num(r.cost)) })),
    },
    series: curSeries.rows.map((r, i) => ({
      bucket: r.bucket as string,
      messages: num(r.messages),
      messages_prev: num(prevSeries.rows[i]?.messages),
      ai: num(r.ai),
      ai_prev: num(prevSeries.rows[i]?.ai),
    })),
  }
}

export type HomeUsage = Awaited<ReturnType<typeof loadUsage>>

// ── Needs attention ─────────────────────────────────────────────────────────────────────

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** The platform pages' kinds plus the ones only the Overview shows. */
export const HOME_ATTENTION_KINDS: Record<string, AttentionKind> = {
  ...ATTENTION_KINDS,
  billing_halted: {
    severity: 'critical',
    areas: [],
    title: n => `${plural(n, 'workspace')} whose subscription payment failed (halted)`,
    href: one => (one ? `/billing/${one.id}` : '/billing?tab=list'),
  },
  dlt_unverified: {
    severity: 'warning',
    areas: [],
    title: n => `${plural(n, 'SMS sender')} waiting for DLT verification`,
    href: one => (!one ? '/tenants?tab=list' : one.id === PLATFORM_TENANT_ID ? '/providers/numbers' : `/tenants/${one.id}?tab=numbers`),
  },
  open_question: {
    severity: 'warning',
    areas: [],
    title: n => `${plural(n, 'person', 'people')} asked something on a call and ${n === 1 ? 'waits' : 'wait'} for our answer`,
    href: one => (one ? `/workflows/contacts/${one.id}` : '/workflows?tab=contacts&open_question=true'),
  },
}

// open_question: the leads its list shows (a shopper's is in the bell), and no names: more members see the Overview than the contacts.
const HOME_ATTENTION_SQL = `
SELECT 'billing_halted' AS kind, t.id, t.display_name AS name
  FROM billing_subscriptions b JOIN tenants t ON t.id = b.tenant_id
 WHERE b.is_current AND b.status = 'halted' AND ${NOT_PLATFORM} AND COALESCE(t.subscription_status, '') <> 'halted'
UNION ALL
SELECT 'dlt_unverified', d.tenant_id, COALESCE(t.display_name, 'The flagship')
  FROM sms_dlt d LEFT JOIN tenants t ON t.id = d.tenant_id
 WHERE NOT d.verified AND COALESCE(t.status, 'active') NOT IN ('rejected', 'terminated')
UNION ALL
SELECT 'open_question', c.id, ''
  FROM outreach_contacts c
 WHERE c.program = 'showcase-offer' AND ${HAS_OPEN_QUESTION_SQL}`

export async function loadAttention(pool: Pool): Promise<AttentionItem[]> {
  const [base, home] = await Promise.all([pool.query<AttentionRow>(ATTENTION_SQL), pool.query<AttentionRow>(HOME_ATTENTION_SQL)])
  return buildAttention([...base.rows, ...home.rows], 'overview', HOME_ATTENTION_KINDS)
}

// ── Infrastructure ──────────────────────────────────────────────────────────────────────

/** Jeffi Stores is a store on its own servers in the flagship's region (it has no tenant_infra row). */
export async function loadInfra(pool: Pool, region = flagshipRegion()) {
  const [regions, queue] = await Promise.all([
    pool.query(
      `SELECT COALESCE(NULLIF(i.region, ''), CASE WHEN ${IS_PLATFORM} THEN $1::text END, 'Not provisioned') AS region,
              count(*)::int AS stores,
              count(*) FILTER (WHERE t.status = 'active')::int AS live,
              count(*) FILTER (WHERE (i.ec2_target IS NOT NULL AND i.ec2_target <> 'pool') OR ${IS_PLATFORM})::int AS dedicated
       FROM tenants t LEFT JOIN tenant_infra i ON i.tenant_id = t.id
       WHERE 'store' = ANY(t.service_types) AND t.status IN ('active', 'provisioning', 'suspended')
       GROUP BY 1 ORDER BY 2 DESC, 1`,
      [region]
    ),
    pool.query(
      `SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending,
              count(*) FILTER (WHERE status = 'running')::int AS running,
              count(*) FILTER (WHERE status IN ('pending', 'running') AND updated_at < now() - interval '30 minutes')::int AS stuck,
              EXTRACT(EPOCH FROM now() - min(created_at) FILTER (WHERE status IN ('pending', 'running'))) / 60 AS oldest_minutes
       FROM provisioning_jobs`
    ),
  ])
  const q = queue.rows[0] ?? {}
  const rows = regions.rows.map(r => ({ region: r.region as string, stores: num(r.stores), live: num(r.live), dedicated: num(r.dedicated) }))
  const stores = rows.reduce((n, r) => n + r.stores, 0)
  const dedicated = rows.reduce((n, r) => n + r.dedicated, 0)
  return {
    regions: rows,
    stores,
    dedicated,
    pooled: stores - dedicated,
    queue: {
      pending: num(q.pending),
      running: num(q.running),
      stuck: num(q.stuck),
      oldest_minutes: q.oldest_minutes == null ? null : Math.round(num(q.oldest_minutes)),
    },
  }
}

export type HomeInfra = Awaited<ReturnType<typeof loadInfra>>

// ── Recent activity ─────────────────────────────────────────────────────────────────────

export type ActivityKind = 'signup' | 'live' | 'payment' | 'topup' | 'design'

export interface ActivityRow {
  kind: ActivityKind
  at: string
  /** Null for a site design paid for before its store exists (named after its owner). */
  tenant_id: string | null
  name: string
  amount: number | null
  detail: string | null
}

export async function loadActivity(pool: Pool, limit = 12, cur?: Period): Promise<ActivityRow[]> {
  // With a period only the events inside it (IST days, like every other section); without one, the latest overall.
  const within = (col: string) => (cur ? ` AND ${inIst(col, 2, 3)}` : '')
  const r = await pool.query(
    `(SELECT 'signup' AS kind, t.created_at AS at, t.id AS tenant_id, t.display_name AS name, NULL::numeric AS amount, p.name AS detail
        FROM tenants t LEFT JOIN plans p ON p.id = t.plan_id WHERE ${NOT_PLATFORM}${within('t.created_at')} ORDER BY t.created_at DESC LIMIT $1)
     UNION ALL
     (SELECT 'live', j.updated_at, t.id, t.display_name, NULL, NULL
        FROM provisioning_jobs j JOIN tenants t ON t.id = j.tenant_id WHERE j.status = 'done' AND ${NOT_PLATFORM}${within('j.updated_at')} ORDER BY j.updated_at DESC LIMIT $1)
     UNION ALL
     (SELECT 'payment', c.at, t.id, t.display_name, c.amount, NULL
        FROM (${SUBSCRIPTION_CHARGES_SQL}) c JOIN tenants t ON t.id = c.tenant_id WHERE ${NOT_PLATFORM}${within('c.at')} ORDER BY c.at DESC LIMIT $1)
     UNION ALL
     (SELECT 'topup', wl.occurred_at, t.id, t.display_name, wl.amount, NULL
        FROM wallet_ledger wl JOIN tenants t ON t.id = wl.tenant_id WHERE wl.entry_type = 'recharge' AND ${NOT_PLATFORM}${within('wl.occurred_at')} ORDER BY wl.occurred_at DESC LIMIT $1)
     UNION ALL
     (SELECT 'design', d.at, d.tenant_id, COALESCE(t.display_name, o.name, o.email), d.amount, NULL
        FROM (${PAID_DESIGNS_SQL}) d LEFT JOIN tenants t ON t.id = d.tenant_id LEFT JOIN owners o ON o.id = d.owner_id
       WHERE d.tenant_id IS DISTINCT FROM '${PLATFORM_TENANT_ID}'${within('d.at')} ORDER BY d.at DESC LIMIT $1)
     ORDER BY at DESC LIMIT $1`,
    cur ? [limit, cur.from, cur.to] : [limit]
  )
  return r.rows.map(x => ({
    kind: x.kind as ActivityKind,
    at: new Date(x.at).toISOString(),
    tenant_id: x.tenant_id ?? null,
    name: x.name,
    amount: x.amount == null ? null : round2(num(x.amount)),
    detail: x.detail ?? null,
  }))
}

// ── Top stores ──────────────────────────────────────────────────────────────────────────

export async function loadTopStores(pool: Pool, cur: Period, limit = 5) {
  const prev = previousPeriod(cur)
  const params = [...periodParams(cur, prev), limit]
  const [revenue, usage] = await Promise.all([
    pool.query(
      `WITH r AS (${REVENUE_ROWS_SQL})
       SELECT t.id, t.display_name AS name, p.slug AS plan,
              COALESCE(SUM(r.amount) FILTER (WHERE ${inIst('r.at', 1, 2)}), 0)::numeric AS cur,
              COALESCE(SUM(r.amount) FILTER (WHERE ${inIst('r.at', 3, 4)}), 0)::numeric AS prev
       FROM r JOIN tenants t ON t.id = r.tenant_id LEFT JOIN plans p ON p.id = t.plan_id
       WHERE ${inIst('r.at', 1, 2)} OR ${inIst('r.at', 3, 4)}
       GROUP BY 1, 2, 3
       HAVING SUM(r.amount) FILTER (WHERE ${inIst('r.at', 1, 2)}) > 0
       ORDER BY cur DESC LIMIT $5`,
      params
    ),
    pool.query(
      `SELECT * FROM (
       SELECT t.id, t.display_name AS name,
              count(DISTINCT COALESCE(wl.external_ref, wl.id::text)) FILTER (WHERE ${WALLET_CATEGORY} IN (${sqlList(MESSAGE_CHANNELS)}) AND ${inIst('wl.occurred_at', 1, 2)})::int AS messages,
              count(DISTINCT COALESCE(wl.external_ref, wl.id::text)) FILTER (WHERE ${WALLET_CATEGORY} = 'ai' AND ${inIst('wl.occurred_at', 1, 2)})::int AS ai,
              count(DISTINCT COALESCE(wl.external_ref, wl.id::text)) FILTER (WHERE ${inIst('wl.occurred_at', 3, 4)})::int AS prev
       FROM wallet_ledger wl JOIN tenants t ON t.id = wl.tenant_id
       WHERE wl.amount < 0 AND ${NOT_PLATFORM} AND ${WALLET_CATEGORY} IN (${sqlList([...MESSAGE_CHANNELS, 'ai'])})
         AND (${inIst('wl.occurred_at', 1, 2)} OR ${inIst('wl.occurred_at', 3, 4)})
       GROUP BY 1, 2
       HAVING count(*) FILTER (WHERE ${inIst('wl.occurred_at', 1, 2)}) > 0
       ) x ORDER BY x.messages + x.ai DESC, x.name LIMIT $5`,
      params
    ),
  ])
  return {
    by_revenue: revenue.rows.map(r => ({ id: r.id as string, name: r.name as string, plan: (r.plan as string | null) ?? null, ...change(r.cur, r.prev) })),
    by_usage: usage.rows.map(r => {
      const total = num(r.messages) + num(r.ai)
      return { id: r.id as string, name: r.name as string, messages: num(r.messages), ai: num(r.ai), total, prev: num(r.prev), delta: delta(total, num(r.prev)) }
    }),
  }
}

export type HomeTopStores = Awaited<ReturnType<typeof loadTopStores>>
export type { Bucket }
