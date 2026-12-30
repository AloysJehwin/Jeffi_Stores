import { query, queryOne } from '@/lib/shared/db'
import { runChange, type ChangeOutcome } from '@/lib/channels/change-log'
import type { ChangeActor } from '@/lib/channels/types'
import { metaAdsGraph, toMinor, type MetaGraph } from './client'
import { budgetProblems } from './console'
import { refreshCampaign } from './sync'
import type { MadsControl } from './campaign-spec'

// Changes to existing campaigns, ad sets and ads: edit (name, budget, schedule), duplicate (paused),
// archive, delete and Launch. Launch is the only change that sets a new campaign spending: it
// activates the paused ads and ad sets first and the campaign last, so a failure leaves it paused.

const VALIDATE = { execution_options: ['validate_only'] }
type Level = 'campaign' | 'adset' | 'ad'
const TABLE: Record<Level, [string, string]> = {
  campaign: ['mads_campaigns', 'campaign_id'],
  adset: ['mads_adsets', 'adset_id'],
  ad: ['mads_ads', 'ad_id'],
}
const NOUN: Record<Level, string> = { campaign: 'campaign', adset: 'ad set', ad: 'ad' }
const num = (v: unknown) => (v == null ? null : Number(v))
// Meta reports the budget type an object does not use as "0": only a positive amount is a budget.
const budgetOf = (v: unknown) => num(v) || null
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString())

async function rowOf(level: Level, id: string): Promise<any | null> {
  const [table, col] = TABLE[level]
  return queryOne<any>(`SELECT * FROM ${table} WHERE ${col} = $1`, [id])
}

/** The campaign an object belongs to (itself for a campaign), to read back after a change. */
const campaignOf = (level: Level, id: string, row: any): string => (level === 'campaign' ? id : String(row?.campaign_id ?? id))

async function readBack(graph: MetaGraph, campaignId: string) {
  await refreshCampaign(graph, campaignId).catch(e => console.error('[meta-ads] read-back failed', campaignId, e))
}

export async function runMadsControl(c: MadsControl, actor: ChangeActor, preview: boolean): Promise<ChangeOutcome<unknown>> {
  switch (c.action) {
    case 'edit':
      return runEdit(c, actor, preview)
    case 'duplicate':
      return runDuplicate(c, actor, preview)
    case 'archive':
    case 'delete':
      return runRemove(c, actor, preview)
    case 'launch':
      return runLaunch(c, actor, preview)
  }
}

type Edit = Extract<MadsControl, { action: 'edit' }>

/** The Graph fields an edit sends, and why it cannot be sent (when it cannot). */
export function editParams(c: Edit, row: any, now = new Date()): { params: Record<string, string>; problems: string[] } {
  const params: Record<string, string> = {}
  const problems: string[] = []
  if (c.name !== undefined && c.name !== row.name) params.name = c.name
  if (c.budget) {
    const current = c.budget.type === 'daily' ? budgetOf(row.daily_budget) : budgetOf(row.lifetime_budget)
    if (c.level === 'ad') problems.push('Ads have no budget; change it on the ad set or campaign.')
    else if (current == null) {
      const other = c.budget.type === 'daily' ? budgetOf(row.lifetime_budget) : budgetOf(row.daily_budget)
      problems.push(
        other != null
          ? `This ${NOUN[c.level]} has a ${c.budget.type === 'daily' ? 'lifetime' : 'daily'} budget; Meta does not switch budget types.`
          : c.level === 'adset'
            ? 'The campaign holds the budget (Advantage campaign budget); change it there.'
            : 'The budget is on the ad sets; change it there.'
      )
    } else {
      if (c.budget.type === 'daily') problems.push(...budgetProblems(c.budget.amount, current))
      if (c.budget.amount !== current) params[c.budget.type === 'daily' ? 'daily_budget' : 'lifetime_budget'] = String(toMinor(c.budget.amount))
    }
  }
  if (c.start !== undefined || c.end !== undefined) {
    if (c.level !== 'adset') problems.push('The schedule is set on the ad set.')
    else {
      if (c.start && iso(c.start) !== iso(row.start_time)) params.start_time = c.start
      if (c.end && iso(c.end) !== iso(row.end_time)) {
        if (new Date(c.end).getTime() <= now.getTime()) problems.push('The end date has passed.')
        params.end_time = c.end
      }
      if (c.end === null && row.end_time) {
        // Meta clears an ad set's end with 0; a lifetime budget has to end.
        if (budgetOf(row.lifetime_budget) != null) problems.push('A lifetime budget needs an end date.')
        else params.end_time = '0'
      }
      const start = c.start ?? row.start_time
      const end = c.end === null ? null : c.end ?? row.end_time
      if (start && end && new Date(end).getTime() <= new Date(start).getTime()) problems.push('End the ad set after it starts.')
    }
  }
  if (!problems.length && !Object.keys(params).length) problems.push('Nothing to change.')
  return { params, problems }
}

async function runEdit(c: Edit, actor: ChangeActor, preview: boolean) {
  const row = await rowOf(c.level, c.id)
  const before = row
    ? { name: row.name, dailyBudget: budgetOf(row.daily_budget), lifetimeBudget: budgetOf(row.lifetime_budget), start: iso(row.start_time), end: iso(row.end_time) }
    : null
  const { params, problems } = row ? editParams(c, row) : { params: {}, problems: ['Not found; sync first.'] }
  const after = {
    ...before,
    ...(params.name ? { name: params.name } : {}),
    ...(params.daily_budget ? { dailyBudget: c.budget?.amount } : {}),
    ...(params.lifetime_budget ? { lifetimeBudget: c.budget?.amount } : {}),
    ...(params.start_time ? { start: params.start_time } : {}),
    ...(params.end_time ? { end: params.end_time === '0' ? null : params.end_time } : {}),
  }
  const send = async (validateOnly: boolean) => {
    const { graph } = await metaAdsGraph()
    await graph.post(c.id, { ...params, ...(validateOnly ? VALIDATE : {}) })
    return graph
  }
  return runChange(
    {
      channel: 'meta_ads',
      action: `${c.level}.edit`,
      entityType: c.level,
      entityId: c.id,
      summary: `Edit ${NOUN[c.level]} "${row?.name ?? c.id}": ${Object.keys(params).join(', ').replace(/_/g, ' ') || 'no change'}`,
      before,
      after,
      validate: async () => {
        if (problems.length) return problems
        await send(true)
        return []
      },
      apply: async () => {
        const graph = await send(false)
        await readBack(graph, campaignOf(c.level, c.id, row))
        return { id: c.id }
      },
    },
    actor,
    preview
  )
}

async function runDuplicate(c: Extract<MadsControl, { action: 'duplicate' }>, actor: ChangeActor, preview: boolean) {
  const row = await rowOf(c.level, c.id)
  const params =
    c.level === 'ad'
      ? { status_option: 'PAUSED', rename_options: { rename_suffix: ' (copy)' } }
      : { deep_copy: true, status_option: 'PAUSED', rename_options: { rename_strategy: 'ONLY_TOP_LEVEL_RENAME', rename_suffix: ' (copy)' } }
  return runChange(
    {
      channel: 'meta_ads',
      action: `${c.level}.duplicate`,
      entityType: c.level,
      entityId: c.id,
      summary: `Duplicate ${NOUN[c.level]} "${row?.name ?? c.id}"${c.level === 'ad' ? '' : ' with everything in it'} (the copy is paused)`,
      before: null,
      after: { name: `${row?.name ?? c.id} (copy)`, status: 'PAUSED' },
      validate: () => (row ? [] : ['Not found; sync first.']),
      apply: async () => {
        const { graph } = await metaAdsGraph()
        const res = await graph.post<any>(`${c.id}/copies`, params)
        const copy = String(res?.copied_campaign_id ?? res?.copied_adset_id ?? res?.copied_ad_id ?? '')
        if (!copy) throw new Error('Meta did not return the copy.')
        await readBack(graph, c.level === 'campaign' ? copy : campaignOf(c.level, c.id, row))
        return { id: copy }
      },
    },
    actor,
    preview
  )
}

async function runRemove(c: Extract<MadsControl, { action: 'archive' | 'delete' }>, actor: ChangeActor, preview: boolean) {
  const row = await rowOf(c.level, c.id)
  const archive = c.action === 'archive'
  const children = c.level === 'campaign' ? ' with its ad sets and ads' : c.level === 'adset' ? ' with its ads' : ''
  return runChange(
    {
      channel: 'meta_ads',
      action: `${c.level}.${c.action}`,
      entityType: c.level,
      entityId: c.id,
      summary: archive
        ? `Archive ${NOUN[c.level]} "${row?.name ?? c.id}"${children} (it stops and leaves the active lists)`
        : `Delete ${NOUN[c.level]} "${row?.name ?? c.id}"${children} (this cannot be undone)`,
      before: row ? { name: row.name, status: row.status } : null,
      after: { status: archive ? 'ARCHIVED' : 'DELETED' },
      validate: async () => {
        if (!row) return ['Not found; sync first.']
        if (archive) await (await metaAdsGraph()).graph.post(c.id, { status: 'ARCHIVED', ...VALIDATE })
        return []
      },
      apply: async () => {
        const { graph } = await metaAdsGraph()
        if (archive) {
          await graph.post(c.id, { status: 'ARCHIVED' })
          await readBack(graph, campaignOf(c.level, c.id, row))
          return { id: c.id }
        }
        await graph.del(c.id)
        await forget(c.level, c.id)
        return { id: c.id }
      },
    },
    actor,
    preview
  )
}

/** Drop a deleted object and what it held from the mirror (its metrics stay for the date range). */
async function forget(level: Level, id: string): Promise<void> {
  const [table, col] = TABLE[level]
  if (level !== 'ad') await query(`DELETE FROM mads_ads WHERE ${col} = $1`, [id])
  if (level === 'campaign') await query(`DELETE FROM mads_adsets WHERE campaign_id = $1`, [id])
  await query(`DELETE FROM ${table} WHERE ${col} = $1`, [id])
}

async function runLaunch(c: Extract<MadsControl, { action: 'launch' }>, actor: ChangeActor, preview: boolean) {
  const row = await rowOf('campaign', c.id)
  const plan: { adsets: any[]; ads: any[] } = { adsets: [], ads: [] }
  const budget = row ? (budgetOf(row.daily_budget) != null ? `${budgetOf(row.daily_budget)} a day` : budgetOf(row.lifetime_budget) != null ? `${budgetOf(row.lifetime_budget)} in total` : 'the ad set budgets') : null
  const after: Record<string, unknown> = { status: 'ACTIVE', budget, activates: [] as string[] }
  return runChange(
    {
      channel: 'meta_ads',
      action: 'campaign.launch',
      entityType: 'campaign',
      entityId: c.id,
      summary: `Launch campaign "${row?.name ?? c.id}": it starts spending (${budget ?? 'its budget'})`,
      before: row ? { status: row.status } : null,
      after,
      validate: async () => {
        if (!row) return ['Not found; sync first.']
        const { graph } = await metaAdsGraph()
        const [adsets, ads] = await Promise.all([
          graph.all<any>(`${c.id}/adsets`, { fields: 'id,name,status,daily_budget,lifetime_budget' }),
          graph.all<any>(`${c.id}/ads`, { fields: 'id,name,status' }),
        ])
        if (!ads.length) return ['This campaign has no ads yet.']
        plan.adsets = adsets.filter(s => s.status === 'PAUSED')
        plan.ads = ads.filter(a => a.status === 'PAUSED')
        if (row.status === 'ACTIVE' && !plan.adsets.length && !plan.ads.length) return ['This campaign is already running.']
        after.activates = [`campaign "${row.name}"`, ...plan.adsets.map(s => `ad set "${s.name}"`), ...plan.ads.map(a => `ad "${a.name}"`)]
        await graph.post(c.id, { status: 'ACTIVE', ...VALIDATE })
        return []
      },
      apply: async () => {
        const { graph } = await metaAdsGraph()
        for (const a of plan.ads) await graph.post(String(a.id), { status: 'ACTIVE' })
        for (const s of plan.adsets) await graph.post(String(s.id), { status: 'ACTIVE' })
        await graph.post(c.id, { status: 'ACTIVE' })
        await readBack(graph, c.id)
        return { id: c.id, ads: plan.ads.length, adsets: plan.adsets.length }
      },
    },
    actor,
    preview
  )
}
