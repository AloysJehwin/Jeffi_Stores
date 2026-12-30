import type { PoolClient } from 'pg'
import { withTransaction } from '@/lib/shared/db'
import { withChannelLock, type RunResult } from '@/lib/channels/sync-run'
import { bulkInsert, istDate } from '@/lib/channels/report-store'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { actOf, fromMinor, metaAdsGraph, type MetaGraph } from './client'

// Meta ad account into mads_*: campaigns, ad sets and ads, daily insights per ad for the last 30 days
// (Meta restates up to 28 days) and 30-day breakdowns by age and gender, placement and region.

export const INSIGHT_DAYS = 30
const PURCHASE = ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase']
const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0)

/** Purchases and value from an insights row: the first purchase action type Meta reports (they overlap). */
export function purchaseOf(row: any): { purchases: number; value: number } {
  const pick = (list: any[] | undefined) => {
    for (const t of PURCHASE) {
      const hit = (list ?? []).find(a => a?.action_type === t)
      if (hit) return n(hit.value)
    }
    return 0
  }
  return { purchases: pick(row?.actions), value: pick(row?.action_values) }
}

export function linkClicksOf(row: any): number {
  return n((row?.actions ?? []).find((a: any) => a?.action_type === 'link_click')?.value ?? row?.inline_link_clicks)
}

export function mapInsight(row: any): unknown[] {
  const p = purchaseOf(row)
  return [
    row.date_start,
    String(row.ad_id),
    row.adset_id ?? null,
    row.campaign_id ?? null,
    n(row.impressions),
    n(row.reach),
    n(row.clicks),
    linkClicksOf(row),
    n(row.spend),
    p.purchases,
    p.value,
  ]
}

const BREAKDOWNS: Record<string, { breakdowns: string; key: (r: any) => string }> = {
  age_gender: { breakdowns: 'age,gender', key: r => `${r.age ?? '?'} ${r.gender ?? '?'}` },
  placement: {
    breakdowns: 'publisher_platform,platform_position',
    key: r => `${r.publisher_platform ?? '?'} ${String(r.platform_position ?? '').replace(/_/g, ' ')}`.trim(),
  },
  region: { breakdowns: 'region', key: r => String(r.region ?? 'Unknown') },
}

// Campaigns, ad sets and ads: the Graph fields read and the mads_* row each becomes.
const ENTITY = {
  campaigns: {
    table: 'mads_campaigns',
    key: 'campaign_id',
    fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,bid_strategy',
    cols: ['campaign_id', 'name', 'status', 'effective_status', 'objective', 'daily_budget', 'lifetime_budget', 'bid_strategy'],
    row: (c: any) => [
      String(c.id),
      String(c.name ?? ''),
      String(c.status),
      c.effective_status ?? null,
      c.objective ?? null,
      fromMinor(c.daily_budget),
      fromMinor(c.lifetime_budget),
      c.bid_strategy ?? null,
    ],
  },
  adsets: {
    table: 'mads_adsets',
    key: 'adset_id',
    fields: 'id,campaign_id,name,status,effective_status,daily_budget,lifetime_budget,optimization_goal,start_time,end_time',
    cols: ['adset_id', 'campaign_id', 'name', 'status', 'effective_status', 'daily_budget', 'lifetime_budget', 'optimization_goal', 'start_time', 'end_time'],
    row: (s: any) => [
      String(s.id),
      String(s.campaign_id),
      String(s.name ?? ''),
      String(s.status),
      s.effective_status ?? null,
      fromMinor(s.daily_budget),
      fromMinor(s.lifetime_budget),
      s.optimization_goal ?? null,
      s.start_time || null,
      s.end_time || null,
    ],
  },
  ads: {
    table: 'mads_ads',
    key: 'ad_id',
    fields: 'id,adset_id,campaign_id,name,status,effective_status,creative{thumbnail_url}',
    cols: ['ad_id', 'adset_id', 'campaign_id', 'name', 'status', 'effective_status', 'thumbnail_url'],
    row: (a: any) => [
      String(a.id),
      String(a.adset_id),
      String(a.campaign_id),
      String(a.name ?? ''),
      String(a.status),
      a.effective_status ?? null,
      a.creative?.thumbnail_url ?? null,
    ],
  },
} as const

async function replace(
  db: PoolClient,
  table: string,
  cols: string[],
  rows: unknown[][],
  where = '',
  params: unknown[] = []
) {
  await db.query('BEGIN')
  try {
    await db.query(`DELETE FROM ${table} ${where}`, params)
    const count = await bulkInsert(db, table, cols, rows as any[][])
    await db.query('COMMIT')
    return count
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    throw e
  }
}

export async function syncMetaAds(now = new Date()): Promise<RunResult> {
  const { graph, cfg } = await metaAdsGraph()
  const act = actOf(cfg.ad_account_id)
  // Insight days are the store's, as everywhere else in its reports.
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  return withChannelLock('meta_ads', 'meta_ads_sync', 'sync', async ({ db, step }) => {
    await step('account', async () => {
      const a = await graph.get<any>(act, { fields: 'name,currency,timezone_name,account_status' })
      await db.query(
        `INSERT INTO mads_account (id, ad_account_id, name, currency, timezone, account_status, last_sync_at) VALUES (1,$1,$2,$3,$4,$5,now())
         ON CONFLICT (id) DO UPDATE SET ad_account_id=EXCLUDED.ad_account_id, name=EXCLUDED.name, currency=EXCLUDED.currency, timezone=EXCLUDED.timezone,
           account_status=EXCLUDED.account_status, last_sync_at=now()`,
        [act, a?.name ?? null, a?.currency ?? region.currency, a?.timezone_name ?? null, a?.account_status ?? null]
      )
    })
    for (const name of ['campaigns', 'adsets', 'ads'] as const) {
      const e = ENTITY[name]
      await step(name, async () => replace(db, e.table, [...e.cols], (await graph.all<any>(`${act}/${name}`, { fields: e.fields })).map((x: any) => e.row(x) as unknown[])))
    }
    const since = istDate(now, INSIGHT_DAYS, region.timeZone)
    const until = istDate(now, 0, region.timeZone)
    await step('insights', async () => {
      const rows = await insights(graph, act, {
        level: 'ad',
        time_increment: '1',
        time_range: JSON.stringify({ since, until }),
      })
      return replace(
        db,
        'mads_daily_metrics',
        [
          'date',
          'ad_id',
          'adset_id',
          'campaign_id',
          'impressions',
          'reach',
          'clicks',
          'link_clicks',
          'spend',
          'purchases',
          'purchase_value',
        ],
        rows.filter(r => r.ad_id && r.date_start).map(mapInsight),
        'WHERE date BETWEEN $1 AND $2',
        [since, until]
      )
    })
    await step('breakdowns', async () => {
      const out: unknown[][] = []
      for (const [dimension, b] of Object.entries(BREAKDOWNS)) {
        const rows = await insights(graph, act, {
          level: 'account',
          breakdowns: b.breakdowns,
          time_range: JSON.stringify({ since, until }),
        })
        for (const r of rows) {
          const p = purchaseOf(r)
          out.push([dimension, b.key(r), n(r.impressions), n(r.clicks), n(r.spend), p.purchases, p.value])
        }
      }
      return replace(
        db,
        'mads_breakdowns',
        ['dimension', 'key', 'impressions', 'clicks', 'spend', 'purchases', 'purchase_value'],
        out
      )
    })
  })
}

async function insights(graph: MetaGraph, act: string, params: Record<string, string>): Promise<any[]> {
  return graph.all(`${act}/insights`, {
    fields:
      'ad_id,adset_id,campaign_id,impressions,reach,clicks,inline_link_clicks,spend,actions,action_values,date_start',
    action_attribution_windows: JSON.stringify(['7d_click', '1d_view']),
    ...params,
  })
}

/** Read one campaign, its ad sets and ads back from Meta into mads_* (after the console creates or changes them). */
export async function refreshCampaign(graph: MetaGraph, campaignId: string): Promise<void> {
  const [campaign, adsets, ads] = await Promise.all([
    graph.get<any>(campaignId, { fields: ENTITY.campaigns.fields }),
    graph.all<any>(`${campaignId}/adsets`, { fields: ENTITY.adsets.fields }),
    graph.all<any>(`${campaignId}/ads`, { fields: ENTITY.ads.fields }),
  ])
  await mirrorCampaign(campaign, adsets, ads)
}

/** Write one campaign's tree (Graph-shaped objects) into mads_*, dropping ad sets and ads it no longer has. */
export async function mirrorCampaign(campaign: any, adsets: any[], ads: any[]): Promise<void> {
  const campaignId = String(campaign.id)
  await withTransaction(async db => {
    await upsert(db, ENTITY.campaigns, [ENTITY.campaigns.row(campaign)])
    for (const [e, list] of [[ENTITY.adsets, adsets], [ENTITY.ads, ads]] as const) {
      await db.query(`DELETE FROM ${e.table} WHERE campaign_id = $1 AND NOT (${e.key} = ANY($2::text[]))`, [campaignId, list.map((x: any) => String(x.id))])
      await upsert(db, e, list.map((x: any) => e.row(x) as unknown[]))
    }
  })
}

async function upsert(db: PoolClient, e: { table: string; key: string; cols: readonly string[] }, rows: unknown[][]): Promise<void> {
  const set = e.cols.filter(c => c !== e.key).map(c => `${c} = EXCLUDED.${c}`).join(', ')
  for (const r of rows) {
    const ph = r.map((_, i) => `$${i + 1}`).join(', ')
    await db.query(`INSERT INTO ${e.table} (${e.cols.join(', ')}) VALUES (${ph}) ON CONFLICT (${e.key}) DO UPDATE SET ${set}, synced_at = now()`, r)
  }
}
