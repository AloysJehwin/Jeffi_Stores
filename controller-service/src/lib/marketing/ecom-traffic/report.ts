import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { bucketKeys, fillSeries, istBounds, periodInfo, previousPeriod, trendBucket, type Period } from '@/lib/traffic/period'
import { CHANNEL_GROUPS, classifyChannel, sourceLabel, type ChannelInput } from '@/lib/traffic/channels'
import { buildFunnel, channelRows, drillDowns, paidTrend, rate, type OrderTuple, type SessionTuple } from '@/lib/traffic/compute'
import type { ChannelRow, DrillRow } from '@/lib/traffic/types'
import type {
  EcomAcquisition,
  EcomAttention,
  EcomAudience,
  EcomBehaviour,
  EcomChannelRow,
  EcomDrillRow,
  EcomFunnel,
  EcomFunnelRow,
  EcomOverview,
  EcomRealtime,
  EcomShareRow,
  EcomTotals,
  EcomTrafficTab,
  EcomTrafficTabData,
} from './types'

// Marketing > Traffic: the Showcase analytics maths (period, channels, compute) over ecom.jeffistores.in's own visits
// (ecom_sessions, one row per visit; ecom_events), with a sign-up as the conversion. Read through the control-plane pool.
// Every query but Real-time is bounded by the period's IST days ($1, $2).

export interface EcomReportContext {
  /** The ecom host(s); a referrer on one of them is internal (direct). */
  selfHosts: string[]
  /** The console link to a tab, for Needs attention. */
  tabHref: (tab: EcomTrafficTab) => string
}

type Row = Record<string, any>
const num = (v: unknown) => (v == null ? 0 : Number(v) || 0)
const rows = async (sql: string, params: unknown[]): Promise<Row[]> => (await controlPlanePool().query(sql, params)).rows
const one = async (sql: string, params: unknown[]): Promise<Row> => (await rows(sql, params))[0] ?? {}
const bounds = (p: Period) => [...istBounds(p)]
const iso = (v: unknown) => new Date(v as string).toISOString()

/** Visible this long (or more than one page, or any sign-up step) and the visit counts as engaged. */
export const ENGAGED_MS = 10_000

/** s: the period's visits ($1..$2), each with how far down the sign-up it got (a step counts with any later one) and engaged. */
const S = `
s AS (
  SELECT ss.*,
         (ss.signup_at IS NOT NULL OR ss.applied_at IS NOT NULL OR ss.checkout_at IS NOT NULL OR ss.paid_at IS NOT NULL) AS signed_up,
         (ss.applied_at IS NOT NULL OR ss.checkout_at IS NOT NULL OR ss.paid_at IS NOT NULL) AS applied,
         (ss.checkout_at IS NOT NULL OR ss.paid_at IS NOT NULL) AS checked_out,
         (ss.paid_at IS NOT NULL) AS paid,
         (ss.engaged_ms >= ${ENGAGED_MS} OR ss.pageviews > 1 OR ss.signup_at IS NOT NULL OR ss.applied_at IS NOT NULL
          OR ss.checkout_at IS NOT NULL OR ss.paid_at IS NOT NULL) AS engaged
  FROM ecom_sessions ss
  WHERE ss.started_at >= $1::timestamptz AND ss.started_at < $2::timestamptz
)`

const EVENTS_IN = `created_at >= $1::timestamptz AND created_at < $2::timestamptz`
const ATTR_COLS = `LOWER(NULLIF(utm_source, '')) AS source, LOWER(NULLIF(utm_medium, '')) AS medium, NULLIF(utm_campaign, '') AS campaign, click_id, ref_host`

const GOOGLE_CLICKS = ['gclid', 'gbraid', 'wbraid']

/** A visit's landing attribution as the channel maths reads it; a Microsoft Ads click without tags is Bing paid search. */
export function attribution(r: Row): ChannelInput & { source: string | null; medium: string | null; campaign: string | null } {
  const bing = r.click_id === 'msclkid' && !r.source
  return {
    source: bing ? 'bing' : r.source ?? null,
    medium: bing ? r.medium || 'cpc' : r.medium ?? null,
    campaign: r.campaign ?? null,
    googleClick: GOOGLE_CLICKS.includes(r.click_id),
    metaClick: r.click_id === 'fbclid',
    referrerHost: r.ref_host ?? null,
  }
}

const channelOf = (r: Row, self: string[]) => CHANNEL_GROUPS.find(c => c.id === classifyChannel(attribution(r), self))!.label

/** Where a visit came from in a word: its tagged source / medium, else the referring site, else Direct. */
function sourceOf(r: Row, self: string[]): string {
  const a = attribution(r)
  if (a.source || a.googleClick) return `${sourceLabel(a)} / ${a.medium || '(none)'}`
  const host = a.referrerHost
  if (host && !self.some(h => host === h || host.endsWith('.' + h))) return host
  return a.metaClick ? 'Meta ads' : 'Direct'
}

// ── shared pieces ────────────────────────────────────────────────────────────

async function totals(p: Period): Promise<EcomTotals> {
  const r = await one(
    `WITH ${S}
     SELECT COUNT(*)::int AS sessions,
            COUNT(DISTINCT visitor_key)::int AS visitors,
            (COUNT(*) FILTER (WHERE is_new))::int AS new_visitors,
            COALESCE(SUM(pageviews), 0)::int AS pageviews,
            (COUNT(*) FILTER (WHERE engaged))::int AS engaged,
            COALESCE(SUM(engaged_ms), 0)::float8 AS engaged_ms,
            COALESCE(SUM(max_scroll), 0)::float8 AS scroll_sum,
            (COUNT(*) FILTER (WHERE signed_up))::int AS signups,
            (COUNT(*) FILTER (WHERE applied))::int AS applied,
            (COUNT(*) FILTER (WHERE checked_out))::int AS checkouts,
            (COUNT(*) FILTER (WHERE paid))::int AS subscribers
     FROM s`,
    bounds(p)
  )
  return {
    visitors: num(r.visitors),
    sessions: num(r.sessions),
    newVisitors: num(r.new_visitors),
    pageviews: num(r.pageviews),
    engagedSessions: num(r.engaged),
    engagedMs: num(r.engaged_ms),
    scrollSum: num(r.scroll_sum),
    signups: num(r.signups),
    applied: num(r.applied),
    checkouts: num(r.checkouts),
    subscribers: num(r.subscribers),
  }
}

/** Visits grouped by landing attribution, as the Traffic report's session tuples (converted = signed up, orders = paid). */
async function sessionTuples(p: Period, withBucket: boolean): Promise<SessionTuple[]> {
  const params = bounds(p)
  if (withBucket) params.push(trendBucket(p))
  const bucket = withBucket ? `to_char(date_trunc($3, started_at AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD')` : 'NULL::text'
  const out = await rows(
    `WITH ${S}
     SELECT ${bucket} AS bucket, ${ATTR_COLS},
            COUNT(*)::int AS sessions, (COUNT(*) FILTER (WHERE is_new))::int AS new_visitors,
            (COUNT(*) FILTER (WHERE signed_up))::int AS signups, (COUNT(*) FILTER (WHERE paid))::int AS subscribers
     FROM s GROUP BY 1, 2, 3, 4, 5, 6 LIMIT 20000`,
    params
  )
  return out.map(r => {
    const a = attribution(r)
    return {
      bucket: r.bucket ?? undefined,
      source: a.source,
      medium: a.medium,
      campaign: a.campaign,
      gclick: !!a.googleClick,
      mclick: !!a.metaClick,
      refHost: a.referrerHost ?? null,
      sessions: num(r.sessions),
      newVisitors: num(r.new_visitors),
      converted: num(r.signups),
      orders: num(r.subscribers),
      revenue: 0,
    }
  })
}

/** Subscribers credited by their visit's attribution (the same visits, so channel subscribers add up to the visits'). */
const paidTuples = (ts: SessionTuple[]): OrderTuple[] =>
  ts.filter(t => t.orders > 0).map(t => ({ source: t.source, medium: t.medium, campaign: t.campaign, gclick: t.gclick, mclick: !!t.mclick, refHost: t.refHost, orders: t.orders, revenue: 0 }))

const toChannel = (r: ChannelRow): EcomChannelRow => ({
  channel: r.channel,
  label: r.label,
  paid: r.paid,
  sessions: r.sessions,
  newVisitors: r.newVisitors,
  signups: r.convertedSessions,
  subscribers: r.orders,
})
const toDrill = (r: DrillRow): EcomDrillRow => ({ key: r.key, sessions: r.sessions, signups: r.convertedSessions, subscribers: r.orders })

const channels = (ts: SessionTuple[], self: string[]): EcomChannelRow[] => channelRows(ts, paidTuples(ts), self).map(toChannel)

export interface EcomAttentionInput {
  current: EcomTotals
  previous: EcomTotals
  channels: EcomChannelRow[]
  /** The landing page /pricing's visits and how many left without engaging. */
  pricing: { sessions: number; bounced: number }
  tabHref: (tab: EcomTrafficTab) => string
}

/** What to look at first, with where to look. */
export function ecomAttention(i: EcomAttentionInput): EcomAttention[] {
  const out: EcomAttention[] = []
  const c = i.current
  if (c.sessions >= 30 && c.signups === 0)
    out.push({
      key: 'no-signups',
      severity: 'critical',
      title: `${c.sessions} visits and no sign-ups`,
      sub: 'Check the sign-up page loads and its buttons work',
      href: i.tabHref('funnel'),
      params: { sessions: c.sessions },
    })
  const conv = rate(c.signups, c.sessions)
  const prevConv = rate(i.previous.signups, i.previous.sessions)
  if (conv != null && prevConv && c.sessions >= 20 && conv < prevConv * 0.8)
    out.push({
      key: 'signup-rate-down',
      severity: 'critical',
      title: `Sign-up rate fell to ${(conv * 100).toFixed(1)}% from ${(prevConv * 100).toFixed(1)}%`,
      sub: 'More than 20% below the previous period',
      href: i.tabHref('funnel'),
      params: { rate: (conv * 100).toFixed(1), before: (prevConv * 100).toFixed(1) },
    })
  for (const ch of i.channels) {
    if (ch.paid && ch.sessions >= 20 && ch.signups === 0)
      out.push({
        key: `paid-no-signups-${ch.channel}`,
        severity: 'warning',
        title: `${ch.label} brought ${ch.sessions} visits and no sign-ups`,
        sub: 'Check what these visitors were promised',
        href: i.tabHref('acquisition'),
        params: { channel: ch.label, sessions: ch.sessions },
      })
  }
  if (i.pricing.sessions >= 20 && i.pricing.bounced / i.pricing.sessions >= 0.7)
    out.push({
      key: 'pricing-bounce',
      severity: 'warning',
      title: `${Math.round((i.pricing.bounced / i.pricing.sessions) * 100)}% of visits that land on /pricing leave at once`,
      sub: 'Check the plans are clear and the sign-up button is easy to find',
      href: i.tabHref('behaviour'),
      params: { share: Math.round((i.pricing.bounced / i.pricing.sessions) * 100) },
    })
  const lost = c.checkouts - c.subscribers
  if (c.checkouts >= 5 && c.subscribers / c.checkouts < 0.5)
    out.push({
      key: 'checkout-abandoned',
      severity: 'warning',
      title: `${lost} of ${c.checkouts} visitors who started checkout did not pay`,
      sub: 'Check the payment page on a phone',
      href: i.tabHref('funnel'),
      params: { lost, started: c.checkouts },
    })
  return out
}

// ── tabs ─────────────────────────────────────────────────────────────────────

export async function ecomOverview(p: Period, ctx: EcomReportContext): Promise<EcomOverview> {
  const prev = previousPeriod(p)
  const bucket = trendBucket(p)
  const [current, previous, cur, prevT, trend, pages, pricing] = await Promise.all([
    totals(p),
    totals(prev),
    sessionTuples(p, false),
    sessionTuples(prev, false),
    rows(
      `WITH ${S}
       SELECT to_char(date_trunc($3, started_at AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS bucket,
              COUNT(*)::int AS sessions, COALESCE(SUM(pageviews), 0)::int AS pageviews,
              (COUNT(*) FILTER (WHERE signed_up))::int AS signups
       FROM s GROUP BY 1`,
      [...bounds(p), bucket]
    ),
    rows(
      `SELECT path, COUNT(*)::int AS views, COUNT(DISTINCT session_id)::int AS sessions
       FROM ecom_events WHERE ${EVENTS_IN} AND type = 'pageview' GROUP BY 1 ORDER BY 2 DESC LIMIT 6`,
      bounds(p)
    ),
    one(`WITH ${S} SELECT COUNT(*)::int AS sessions, (COUNT(*) FILTER (WHERE NOT engaged))::int AS bounced FROM s WHERE landing_path ~ '^(/[a-z]{2})?/pricing$'`, bounds(p)),
  ])
  const ch = channels(cur, ctx.selfHosts)
  return {
    period: periodInfo(p),
    current,
    previous,
    trend: fillSeries(
      bucketKeys(p, bucket),
      trend.map(r => ({ bucket: r.bucket, sessions: num(r.sessions), pageviews: num(r.pageviews), signups: num(r.signups) })),
      k => ({ bucket: k, sessions: 0, pageviews: 0, signups: 0 })
    ),
    topSources: ch.slice(0, 6),
    topReferrers: drillDowns(cur, paidTuples(cur), ctx.selfHosts, 5).referrers.map(toDrill),
    topPages: pages.map(r => ({ path: r.path, views: num(r.views), sessions: num(r.sessions) })),
    attention: ecomAttention({ current, previous, channels: ch, pricing: { sessions: num(pricing.sessions), bounced: num(pricing.bounced) }, tabHref: ctx.tabHref }),
  }
}

async function utmDrill(p: Period, col: 'utm_term' | 'utm_content'): Promise<EcomDrillRow[]> {
  const out = await rows(
    `WITH ${S}
     SELECT NULLIF(${col}, '') AS key, COUNT(*)::int AS sessions, (COUNT(*) FILTER (WHERE signed_up))::int AS signups,
            (COUNT(*) FILTER (WHERE paid))::int AS subscribers
     FROM s WHERE NULLIF(${col}, '') IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 100`,
    bounds(p)
  )
  return out.map(r => ({ key: r.key, sessions: num(r.sessions), signups: num(r.signups), subscribers: num(r.subscribers) }))
}

export async function ecomAcquisition(p: Period, ctx: EcomReportContext): Promise<EcomAcquisition> {
  const [cur, prevT, terms, contents] = await Promise.all([sessionTuples(p, true), sessionTuples(previousPeriod(p), false), utmDrill(p, 'utm_term'), utmDrill(p, 'utm_content')])
  const sum = (f: (t: SessionTuple) => number) => cur.reduce((s, t) => s + f(t), 0)
  const d = drillDowns(cur, paidTuples(cur), ctx.selfHosts)
  return {
    period: periodInfo(p),
    channels: channels(cur, ctx.selfHosts),
    previousChannels: channels(prevT, ctx.selfHosts),
    sourceMedium: d.sourceMedium.map(toDrill),
    campaigns: d.campaigns.map(toDrill),
    terms,
    contents,
    referrers: d.referrers.map(toDrill),
    paidTrend: paidTrend(bucketKeys(p, trendBucket(p)), cur, ctx.selfHosts),
    totals: {
      sessions: sum(t => t.sessions),
      signups: sum(t => t.converted),
      subscribers: sum(t => t.orders),
      taggedSessions: sum(t => (t.source || t.gclick || t.mclick ? t.sessions : 0)),
    },
  }
}

const SCROLL_ORDER = ['0-24', '25-49', '50-74', '75-99', '100']
const ENGAGE_ORDER = ['<10s', '10-30s', '30s-1m', '1-3m', '3-10m', '10m+']

export async function ecomBehaviour(p: Period): Promise<EcomBehaviour> {
  const b = bounds(p)
  const [scroll, engage, landing, pages, heat] = await Promise.all([
    rows(
      `WITH ${S}
       SELECT CASE WHEN max_scroll < 25 THEN '0-24' WHEN max_scroll < 50 THEN '25-49' WHEN max_scroll < 75 THEN '50-74'
                   WHEN max_scroll < 100 THEN '75-99' ELSE '100' END AS bucket, COUNT(*)::int AS sessions
       FROM s GROUP BY 1`,
      b
    ),
    rows(
      `WITH ${S}
       SELECT CASE WHEN engaged_ms < 10000 THEN '<10s' WHEN engaged_ms < 30000 THEN '10-30s' WHEN engaged_ms < 60000 THEN '30s-1m'
                   WHEN engaged_ms < 180000 THEN '1-3m' WHEN engaged_ms < 600000 THEN '3-10m' ELSE '10m+' END AS bucket,
              COUNT(*)::int AS sessions
       FROM s GROUP BY 1`,
      b
    ),
    rows(
      `WITH ${S}
       SELECT landing_path AS path, COUNT(*)::int AS sessions, (COUNT(*) FILTER (WHERE engaged))::int AS engaged,
              (COUNT(*) FILTER (WHERE signed_up))::int AS signups
       FROM s GROUP BY 1 ORDER BY 2 DESC LIMIT 50`,
      b
    ),
    rows(
      `SELECT path, COUNT(*)::int AS views, COUNT(DISTINCT session_id)::int AS sessions
       FROM ecom_events WHERE ${EVENTS_IN} AND type = 'pageview' GROUP BY 1 ORDER BY 2 DESC LIMIT 50`,
      b
    ),
    rows(
      `SELECT EXTRACT(ISODOW FROM created_at AT TIME ZONE 'Asia/Kolkata')::int AS dow,
              EXTRACT(HOUR FROM created_at AT TIME ZONE 'Asia/Kolkata')::int AS hour, COUNT(*)::int AS views
       FROM ecom_events WHERE ${EVENTS_IN} AND type = 'pageview' GROUP BY 1, 2`,
      b
    ),
  ])
  const ordered = (rs: Row[], order: string[]) => {
    const m = new Map(rs.map(r => [r.bucket, num(r.sessions)]))
    return order.map(k => ({ bucket: k, sessions: m.get(k) ?? 0 }))
  }
  return {
    period: periodInfo(p),
    scroll: ordered(scroll, SCROLL_ORDER),
    engagement: ordered(engage, ENGAGE_ORDER),
    landing: landing.map(r => ({ path: r.path, sessions: num(r.sessions), engaged: num(r.engaged), signups: num(r.signups) })),
    pages: pages.map(r => ({ path: r.path, views: num(r.views), sessions: num(r.sessions) })),
    heatmap: heat.map(r => ({ dow: num(r.dow), hour: num(r.hour), views: num(r.views) })),
  }
}

const FUNNEL_COLS = `COUNT(*)::int AS sessions,
            (COUNT(*) FILTER (WHERE signed_up))::int AS signup,
            (COUNT(*) FILTER (WHERE applied))::int AS applied,
            (COUNT(*) FILTER (WHERE checked_out))::int AS checkout,
            (COUNT(*) FILTER (WHERE paid))::int AS paid`

const FUNNEL_STEPS = [
  { key: 'sessions', label: 'Visited the site' },
  { key: 'signup', label: 'Signed up' },
  { key: 'applied', label: 'Applied for a store' },
  { key: 'checkout', label: 'Started checkout' },
  { key: 'paid', label: 'Paid' },
] as const

const funnelRow = (key: string, r: Row): EcomFunnelRow => ({
  key,
  sessions: num(r.sessions),
  signup: num(r.signup),
  applied: num(r.applied),
  checkout: num(r.checkout),
  paid: num(r.paid),
})

/** Funnel rows summed by a key (device, or channel label). */
export function funnelBy(rs: Row[], key: (r: Row) => string): EcomFunnelRow[] {
  const m = new Map<string, EcomFunnelRow>()
  for (const r of rs) {
    const k = key(r)
    const e = m.get(k) ?? funnelRow(k, {})
    const add = funnelRow(k, r)
    m.set(k, {
      key: k,
      sessions: e.sessions + add.sessions,
      signup: e.signup + add.signup,
      applied: e.applied + add.applied,
      checkout: e.checkout + add.checkout,
      paid: e.paid + add.paid,
    })
  }
  return [...m.values()].sort((a, b) => b.sessions - a.sessions)
}

export async function ecomFunnel(p: Period, ctx: EcomReportContext): Promise<EcomFunnel> {
  const counts = (q: Period) => one(`WITH ${S} SELECT ${FUNNEL_COLS} FROM s`, bounds(q)).then(r => funnelRow('all', r))
  const [cur, prev, tuples] = await Promise.all([
    counts(p),
    counts(previousPeriod(p)),
    rows(`WITH ${S} SELECT device, ${ATTR_COLS}, ${FUNNEL_COLS} FROM s GROUP BY 1, 2, 3, 4, 5, 6 LIMIT 20000`, bounds(p)),
  ])
  return {
    period: periodInfo(p),
    steps: buildFunnel(
      FUNNEL_STEPS.map(s => ({ key: s.key, label: s.label, count: cur[s.key] })),
      Object.fromEntries(FUNNEL_STEPS.map(s => [s.key, prev[s.key]]))
    ),
    byDevice: funnelBy(tuples, r => r.device),
    byChannel: funnelBy(tuples, r => channelOf(r, ctx.selfHosts)),
    abandoned: Math.max(0, cur.checkout - cur.paid),
  }
}

const SHARE_DIMS = {
  devices: `device`,
  browsers: `browser`,
  os: `os`,
  newReturning: `CASE WHEN is_new THEN 'New' ELSE 'Returning' END`,
  countries: `COALESCE(country, 'Unknown')`,
  regions: `region`,
  cities: `city`,
  timezones: `timezone`,
  languages: `language`,
  screens: `CASE WHEN screen_w > 0 AND screen_h > 0 THEN screen_w || '×' || screen_h END`,
  networks: `net`,
} as const

export async function ecomAudience(p: Period): Promise<EcomAudience> {
  const dims = Object.entries(SHARE_DIMS)
  const out = await rows(
    `WITH ${S}
     ${dims
       .map(
         ([dim, expr]) =>
           `SELECT '${dim}' AS dim, ${expr} AS key, COUNT(*)::int AS sessions, (COUNT(*) FILTER (WHERE signed_up))::int AS signups
            FROM s WHERE ${expr} IS NOT NULL GROUP BY 2`
       )
       .join('\nUNION ALL\n')}`,
    bounds(p)
  )
  const by = (dim: string): EcomShareRow[] =>
    out
      .filter(r => r.dim === dim)
      .map(r => ({ key: String(r.key), sessions: num(r.sessions), signups: num(r.signups) }))
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 50)
  return {
    period: periodInfo(p),
    devices: by('devices'),
    browsers: by('browsers'),
    os: by('os'),
    newReturning: by('newReturning'),
    countries: by('countries'),
    regions: by('regions'),
    cities: by('cities'),
    timezones: by('timezones'),
    languages: by('languages'),
    screens: by('screens'),
    networks: by('networks'),
  }
}

export async function ecomRealtime(ctx: EcomReportContext): Promise<EcomRealtime> {
  const [sessions, perMinute, events] = await Promise.all([
    rows(
      `SELECT session_id, landing_path, ${ATTR_COLS}, device, country, pageviews, max_scroll,
              (signup_at IS NOT NULL OR applied_at IS NOT NULL OR checkout_at IS NOT NULL OR paid_at IS NOT NULL) AS signed_up,
              paid_at IS NOT NULL AS subscribed, started_at, last_seen_at
       FROM ecom_sessions WHERE last_seen_at >= now() - interval '30 minutes'
       ORDER BY last_seen_at DESC LIMIT 200`,
      []
    ),
    rows(
      `SELECT to_char(date_trunc('minute', created_at AT TIME ZONE 'Asia/Kolkata'), 'HH24:MI') AS minute, COUNT(*)::int AS views
       FROM ecom_events WHERE type = 'pageview' AND created_at >= now() - interval '30 minutes'
       GROUP BY 1 ORDER BY 1`,
      []
    ),
    rows(
      `SELECT type, path, created_at FROM ecom_events
       WHERE type <> 'pageview' AND created_at >= now() - interval '30 minutes'
       ORDER BY created_at DESC LIMIT 50`,
      []
    ),
  ])
  const list = sessions.map(r => ({
    sessionId: r.session_id,
    path: r.landing_path,
    source: sourceOf(r, ctx.selfHosts),
    channel: channelOf(r, ctx.selfHosts),
    device: r.device,
    country: r.country ?? null,
    pageviews: num(r.pageviews),
    scroll: num(r.max_scroll),
    signedUp: !!r.signed_up,
    subscribed: !!r.subscribed,
    lastSeen: iso(r.last_seen_at),
    startedAt: iso(r.started_at),
  }))
  const m = new Map<string, number>()
  for (const r of list) m.set(r.channel, (m.get(r.channel) ?? 0) + 1)
  return {
    at: new Date().toISOString(),
    activeSessions: list.length,
    pageviews: perMinute.reduce((s, r) => s + num(r.views), 0),
    perMinute: perMinute.map(r => ({ minute: r.minute, views: num(r.views) })),
    sessions: list.slice(0, 100),
    sources: [...m.entries()].sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, sessions: n })),
    events: events.map(r => ({ type: r.type, path: r.path ?? null, at: iso(r.created_at) })),
  }
}

export async function ecomTrafficReport<T extends EcomTrafficTab>(tab: T, p: Period, ctx: EcomReportContext): Promise<EcomTrafficTabData[T]> {
  const run: { [K in EcomTrafficTab]: () => Promise<EcomTrafficTabData[K]> } = {
    overview: () => ecomOverview(p, ctx),
    realtime: () => ecomRealtime(ctx),
    acquisition: () => ecomAcquisition(p, ctx),
    audience: () => ecomAudience(p),
    behaviour: () => ecomBehaviour(p),
    funnel: () => ecomFunnel(p, ctx),
  }
  return run[tab]() as Promise<EcomTrafficTabData[T]>
}
