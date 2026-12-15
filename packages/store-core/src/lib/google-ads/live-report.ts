import type { AdsRow, GoogleAdsClient } from './client'
import { METRICS, Q, during, mapCustomer, mapCampaign, metricsOf, type DateRange } from './queries'
import { kpisFrom, previousRange, type Kpis } from './report'

// Reports read straight from Google, for an account with no ads_* mirror (ecom's, in the controller).
// The store reports read the mirror instead; the shapes match where both exist.

export type LiveAccount = ReturnType<typeof mapCustomer>

export interface ActionConversions {
  action: string
  conversions: number
  allConversions: number
}

export interface LiveOverview {
  account: LiveAccount | null
  range: DateRange
  previous: DateRange
  kpis: Kpis
  previousKpis: Kpis
  trend: { label: string; cost: number; clicks: number; impressions: number; conversions: number; conversionsValue: number }[]
  byAction: ActionConversions[]
  previousByAction: ActionConversions[]
}

export interface LiveCampaign extends Kpis {
  campaignId: string
  name: string
  status: string | null
  servingStatus: string | null
  primaryStatus: string | null
  channelType: string | null
  biddingStrategy: string | null
  budget: number | null
  budgetPeriod: string | null
  startDate: string | null
  endDate: string | null
  /** Conversions per conversion action name. */
  actions: Record<string, number>
}

export interface LiveKeyword extends Kpis {
  criterionId: string | null
  adGroupId: string | null
  campaignId: string | null
  text: string
  matchType: string | null
  status: string | null
  qualityScore: number | null
}

export interface LiveSearchTerm extends Kpis {
  term: string
  status: string | null
  keyword: string | null
  campaignId: string | null
}

const n = (v: unknown) => Number(v ?? 0) || 0
const kpisOf = (r: AdsRow) => kpisFrom(metricsOf(r))

const totals = (ads: GoogleAdsClient, r: DateRange) => ads.searchStream(`SELECT ${METRICS} FROM customer WHERE ${during(r)}`)

function byActionOf(rows: AdsRow[]): ActionConversions[] {
  const out = new Map<string, ActionConversions>()
  for (const r of rows) {
    const action = String(r.segments?.conversionActionName ?? '') || 'Unnamed'
    const a = out.get(action) ?? { action, conversions: 0, allConversions: 0 }
    a.conversions += n(r.metrics?.conversions)
    a.allConversions += n(r.metrics?.allConversions)
    out.set(action, a)
  }
  return [...out.values()].sort((a, b) => b.allConversions - a.allConversions)
}

const actionRows = (ads: GoogleAdsClient, r: DateRange) =>
  ads.searchStream(
    `SELECT segments.conversion_action_name, metrics.conversions, metrics.all_conversions FROM customer WHERE ${during(r)}`
  )

/** A summed metrics row from customer-level rows (one per day when segmented, one otherwise). */
function sumRows(rows: AdsRow[]): Kpis {
  const m = { cost_micros: 0, impressions: 0, clicks: 0, conversions: 0, conversions_value: 0 }
  for (const r of rows) {
    const v = metricsOf(r)
    m.cost_micros += v.cost_micros
    m.impressions += v.impressions
    m.clicks += v.clicks
    m.conversions += v.conversions
    m.conversions_value += v.conversions_value
  }
  return kpisFrom(m)
}

export async function liveOverview(ads: GoogleAdsClient, range: DateRange): Promise<LiveOverview> {
  const previous = previousRange(range)
  const [account, cur, prev, daily, byAction, previousByAction] = await Promise.all([
    ads.searchStream(Q.customer()).then(rows => (rows[0] ? mapCustomer(rows[0]) : null)),
    totals(ads, range),
    totals(ads, previous),
    ads.searchStream(`SELECT segments.date, ${METRICS} FROM customer WHERE ${during(range)}`),
    actionRows(ads, range).then(byActionOf),
    actionRows(ads, previous).then(byActionOf),
  ])
  const perDay = new Map(daily.map(r => [String(r.segments?.date ?? ''), kpisOf(r)]))
  const trend: LiveOverview['trend'] = []
  for (let d = new Date(`${range.from}T00:00:00Z`); d.toISOString().slice(0, 10) <= range.to; d.setUTCDate(d.getUTCDate() + 1)) {
    const label = d.toISOString().slice(0, 10)
    const k = perDay.get(label)
    trend.push({
      label,
      cost: k?.cost ?? 0,
      clicks: k?.clicks ?? 0,
      impressions: k?.impressions ?? 0,
      conversions: k?.conversions ?? 0,
      conversionsValue: k?.conversionsValue ?? 0,
    })
  }
  return { account, range, previous, kpis: sumRows(cur), previousKpis: sumRows(prev), trend, byAction, previousByAction }
}

export async function liveCampaigns(ads: GoogleAdsClient, range: DateRange): Promise<LiveCampaign[]> {
  const [list, metrics, actions] = await Promise.all([
    ads.searchStream(Q.campaigns()),
    ads.searchStream(`SELECT campaign.id, ${METRICS} FROM campaign WHERE ${during(range)}`),
    ads.searchStream(
      `SELECT campaign.id, segments.conversion_action_name, metrics.all_conversions FROM campaign WHERE ${during(range)}`
    ),
  ])
  const kpis = new Map(metrics.map(r => [String(r.campaign?.id), kpisOf(r)]))
  const perAction = new Map<string, Record<string, number>>()
  for (const r of actions) {
    const id = String(r.campaign?.id)
    const name = String(r.segments?.conversionActionName ?? '') || 'Unnamed'
    const m = perAction.get(id) ?? {}
    m[name] = (m[name] ?? 0) + n(r.metrics?.allConversions)
    perAction.set(id, m)
  }
  return list
    .map(r => {
      const c = mapCampaign(r)
      const id = String(c.campaign_id)
      return {
        campaignId: id,
        name: c.name,
        status: c.status,
        servingStatus: c.serving_status,
        primaryStatus: c.primary_status,
        channelType: c.channel_type,
        biddingStrategy: c.bidding_strategy_type,
        budget: c.budget_amount_micros == null ? null : c.budget_amount_micros / 1e6,
        budgetPeriod: c.budget_period,
        startDate: c.start_date,
        endDate: c.end_date,
        ...(kpis.get(id) ?? kpisFrom({})),
        actions: perAction.get(id) ?? {},
      }
    })
    .sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name))
}

export async function liveKeywords(ads: GoogleAdsClient, range: DateRange, limit = 200): Promise<{ keywords: LiveKeyword[]; searchTerms: LiveSearchTerm[] }> {
  const top = Math.max(1, Math.min(1000, Math.floor(limit)))
  const [kw, st] = await Promise.all([
    ads.searchStream(
      `SELECT ad_group_criterion.criterion_id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type,
         ad_group_criterion.status, ad_group_criterion.quality_info.quality_score, ad_group.id, campaign.id, ${METRICS}
       FROM keyword_view
       WHERE ad_group_criterion.status != 'REMOVED' AND ${during(range)}
       ORDER BY metrics.cost_micros DESC LIMIT ${top}`
    ),
    ads.searchStream(
      `SELECT search_term_view.search_term, search_term_view.status, segments.keyword.info.text, campaign.id, ${METRICS}
       FROM search_term_view
       WHERE ${during(range)}
       ORDER BY metrics.cost_micros DESC LIMIT ${top}`
    ),
  ])
  return {
    keywords: kw.map(r => {
      const k = r.adGroupCriterion ?? {}
      return {
        criterionId: k.criterionId == null ? null : String(k.criterionId),
        adGroupId: r.adGroup?.id == null ? null : String(r.adGroup.id),
        campaignId: r.campaign?.id == null ? null : String(r.campaign.id),
        text: k.keyword?.text ?? '',
        matchType: k.keyword?.matchType ?? null,
        status: k.status ?? null,
        qualityScore: k.qualityInfo?.qualityScore == null ? null : n(k.qualityInfo.qualityScore),
        ...kpisOf(r),
      }
    }),
    searchTerms: st.map(r => ({
      term: String(r.searchTermView?.searchTerm ?? ''),
      status: r.searchTermView?.status ?? null,
      keyword: r.segments?.keyword?.info?.text ?? null,
      campaignId: r.campaign?.id == null ? null : String(r.campaign.id),
      ...kpisOf(r),
    })),
  }
}
