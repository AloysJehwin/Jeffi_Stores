import type { DateRange } from '@/lib/google-ads/queries'
import { actOf, fromMinor, type MetaGraph } from '@/lib/meta-ads/client'
import { sourcePostsFor } from '@/lib/meta-ads/promotions'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'
import { ecomMetaAdsGraph } from './account'
import { listEcomMetaChanges } from './change-log'

// The page's reports, read live from ecom's ad account (never mads_*) and kept five minutes per tab and range;
// ?fresh=1 skips that.

export const ECOM_META_REPORT_TABS = ['overview', 'campaigns', 'ads', 'changes'] as const
export type EcomMetaReportTab = (typeof ECOM_META_REPORT_TABS)[number]

const TTL_MS = 5 * 60 * 1000
const MAX_ENTRIES = 50
const cache = new Map<string, { at: number; value: unknown }>()
const INSIGHT_FIELDS = 'impressions,reach,clicks,inline_link_clicks,spend,actions'
const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0)
const action = (row: any, type: string) => n((row?.actions ?? []).find((a: any) => a?.action_type === type)?.value)

export interface MetaMetrics {
  spend: number
  impressions: number
  reach: number
  clicks: number
  linkClicks: number
  engagements: number
  ctr: number
  cpc: number | null
  cpm: number | null
}

export function metricsOf(row: any): MetaMetrics {
  const spend = n(row?.spend)
  const impressions = n(row?.impressions)
  const linkClicks = n(row?.inline_link_clicks) || action(row, 'link_click')
  return {
    spend,
    impressions,
    reach: n(row?.reach),
    clicks: n(row?.clicks),
    linkClicks,
    engagements: action(row, 'post_engagement'),
    ctr: impressions ? linkClicks / impressions : 0,
    cpc: linkClicks ? spend / linkClicks : null,
    cpm: impressions ? (spend / impressions) * 1000 : null,
  }
}

const ymd = (d: Date) => d.toISOString().slice(0, 10)

/** The equal-length period right before the range. */
export function previousRange(r: DateRange): DateRange {
  const from = new Date(`${r.from}T00:00:00Z`)
  const days = Math.round((Date.parse(`${r.to}T00:00:00Z`) - from.getTime()) / 86_400_000) + 1
  const to = new Date(from.getTime() - 86_400_000)
  return { from: ymd(new Date(to.getTime() - (days - 1) * 86_400_000)), to: ymd(to) }
}

const timeRange = (r: DateRange) => JSON.stringify({ since: r.from, until: r.to })

export interface EcomMetaOverview {
  kpis: MetaMetrics
  previousKpis: MetaMetrics
  trend: ({ date: string } & MetaMetrics)[]
}

async function overview(graph: MetaGraph, act: string, range: DateRange): Promise<EcomMetaOverview> {
  const [daily, cur, prev] = await Promise.all([
    graph.all<any>(`${act}/insights`, { fields: INSIGHT_FIELDS, time_range: timeRange(range), time_increment: '1', level: 'account' }),
    graph.all<any>(`${act}/insights`, { fields: INSIGHT_FIELDS, time_range: timeRange(range), level: 'account' }),
    graph.all<any>(`${act}/insights`, { fields: INSIGHT_FIELDS, time_range: timeRange(previousRange(range)), level: 'account' }),
  ])
  return {
    kpis: metricsOf(cur[0]),
    previousKpis: metricsOf(prev[0]),
    trend: daily.map(d => ({ date: String(d.date_start), ...metricsOf(d) })),
  }
}

export interface EcomMetaCampaignRow extends MetaMetrics {
  campaignId: string
  name: string
  status: string
  effectiveStatus: string | null
  objective: string | null
  /** Daily budget in rupees: the campaign's, else its ad sets' together. */
  dailyBudget: number | null
  lifetimeBudget: number | null
  /** ISO end time, when the campaign has one. */
  stopTime: string | null
  sourcePost: { postId: string; platform: string; permalink: string | null; caption: string | null } | null
}

const ARCHIVED = new Set(['ARCHIVED', 'DELETED'])

async function sourcePosts(ids: string[]): Promise<Record<string, EcomMetaCampaignRow['sourcePost']>> {
  if (!ids.length) return {}
  return sourcePostsFor(ECOM_SOCIAL_OWNER, ids).catch(() => ({}))
}

async function campaigns(graph: MetaGraph, act: string, range: DateRange): Promise<EcomMetaCampaignRow[]> {
  const [list, adsets, stats] = await Promise.all([
    graph.all<any>(`${act}/campaigns`, { fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,stop_time' }),
    graph.all<any>(`${act}/adsets`, { fields: 'campaign_id,daily_budget,effective_status' }),
    graph.all<any>(`${act}/insights`, { fields: `campaign_id,${INSIGHT_FIELDS}`, time_range: timeRange(range), level: 'campaign' }),
  ])
  const byId = new Map(stats.map(s => [String(s.campaign_id), s]))
  const setBudget = new Map<string, number>()
  for (const s of adsets) {
    if (ARCHIVED.has(s.effective_status)) continue
    setBudget.set(String(s.campaign_id), (setBudget.get(String(s.campaign_id)) ?? 0) + n(s.daily_budget))
  }
  const rows = list.filter(c => !ARCHIVED.has(c.effective_status ?? c.status))
  const sources = await sourcePosts(rows.map(c => String(c.id)))
  return rows
    .map(c => {
      const id = String(c.id)
      const own = n(c.daily_budget) || setBudget.get(id) || 0
      return {
        campaignId: id,
        name: String(c.name ?? id),
        status: String(c.status),
        effectiveStatus: c.effective_status ?? null,
        objective: c.objective ?? null,
        dailyBudget: own ? fromMinor(own) : null,
        lifetimeBudget: n(c.lifetime_budget) ? fromMinor(c.lifetime_budget) : null,
        stopTime: c.stop_time ? new Date(c.stop_time).toISOString() : null,
        sourcePost: sources[id] ?? null,
        ...metricsOf(byId.get(id)),
      }
    })
    .sort((a, b) => b.spend - a.spend || a.name.localeCompare(b.name))
}

export interface EcomMetaAdRow extends MetaMetrics {
  adId: string
  name: string
  status: string
  effectiveStatus: string | null
  campaignId: string
  thumbnail: string | null
}

async function ads(graph: MetaGraph, act: string, range: DateRange): Promise<EcomMetaAdRow[]> {
  const [list, stats] = await Promise.all([
    graph.all<any>(`${act}/ads`, { fields: 'id,name,status,effective_status,campaign_id,creative{thumbnail_url}' }),
    graph.all<any>(`${act}/insights`, { fields: `ad_id,${INSIGHT_FIELDS}`, time_range: timeRange(range), level: 'ad' }),
  ])
  const byId = new Map(stats.map(s => [String(s.ad_id), s]))
  return list
    .filter(a => !ARCHIVED.has(a.effective_status ?? a.status))
    .map(a => ({
      adId: String(a.id),
      name: String(a.name ?? a.id),
      status: String(a.status),
      effectiveStatus: a.effective_status ?? null,
      campaignId: String(a.campaign_id ?? ''),
      thumbnail: a.creative?.thumbnail_url ?? null,
      ...metricsOf(byId.get(String(a.id))),
    }))
    .sort((a, b) => b.spend - a.spend || a.name.localeCompare(b.name))
}

export async function loadEcomMetaReport(
  tab: EcomMetaReportTab,
  range: DateRange,
  opts: { fresh?: boolean; now?: number } = {}
): Promise<unknown> {
  if (tab === 'changes') return listEcomMetaChanges(100)
  const { graph, cfg } = await ecomMetaAdsGraph()
  const act = actOf(cfg.ad_account_id)
  const key = `${act}:${tab}:${range.from}:${range.to}`
  const now = opts.now ?? Date.now()
  const hit = cache.get(key)
  if (!opts.fresh && hit && now - hit.at < TTL_MS) return hit.value
  const value = tab === 'overview' ? await overview(graph, act, range) : tab === 'campaigns' ? await campaigns(graph, act, range) : await ads(graph, act, range)
  cache.set(key, { at: now, value })
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!)
  return value
}

export function clearEcomMetaReportCache(): void {
  cache.clear()
}
