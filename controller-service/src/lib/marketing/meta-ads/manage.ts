import { z } from 'zod'
import type { ChangeActor } from '@/lib/channels/types'
import { fromMinor, toMinor, type MetaGraph } from '@/lib/meta-ads/client'
import { MIN_DAILY } from '@/lib/meta-ads/campaign-spec'
import { metaChangeRunner, type MetaChangeOutcome } from '@/lib/meta-ads/owner'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'
import { ecomMetaAdsGraph } from './account'
import { EcomMetaInputError } from './api'

// Changes to ecom's existing campaigns, all through metaChangeRunner(ECOM_SOCIAL_OWNER): validated and logged unless
// ECOM_META_ADS_WRITES=live. State is read live from Meta. Launch (and resume, the same step) is the only change that
// spends; it names the daily budget the member confirmed and the server checks it before sending.

const VALIDATE = { execution_options: ['validate_only'] }
const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0)

export const EcomMetaActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('pause') }),
  z.object({ action: z.literal('archive') }),
  z.object({ action: z.literal('budget'), dailyBudget: z.number().positive().max(10_000_000) }),
  z.object({ action: z.literal('launch'), confirmBudget: z.number().positive() }),
  z.object({ action: z.literal('resume'), confirmBudget: z.number().positive() }),
])
export type EcomMetaAction = z.infer<typeof EcomMetaActionSchema>

interface CampaignState {
  id: string
  name: string
  status: string
  /** Rupees a day: the campaign's own, else its ad sets' together. */
  dailyBudget: number | null
  /** The one object holding the daily budget (the campaign, or the only ad set), when there is exactly one. */
  budgetHolder: string | null
}

async function readCampaign(graph: MetaGraph, adAccountId: string, id: string): Promise<CampaignState> {
  const c = await graph.get<any>(id, { fields: 'id,name,status,daily_budget,account_id' }).catch(() => null)
  // Only ecom's own ad account is ever touched.
  if (!c || String(c.account_id ?? '').replace(/^act_/, '') !== adAccountId.replace(/^act_/, '')) throw new EcomMetaInputError('Campaign not found in ecom\'s ad account.', 404)
  const own = n(c.daily_budget)
  if (own) return { id, name: String(c.name ?? id), status: String(c.status), dailyBudget: fromMinor(own), budgetHolder: id }
  const sets = (await graph.all<any>(`${id}/adsets`, { fields: 'id,daily_budget,effective_status' })).filter(s => n(s.daily_budget) && s.effective_status !== 'ARCHIVED')
  const total = sets.reduce((sum, s) => sum + n(s.daily_budget), 0)
  return { id, name: String(c.name ?? id), status: String(c.status), dailyBudget: total ? fromMinor(total) : null, budgetHolder: sets.length === 1 ? String(sets[0].id) : null }
}

export function budgetProblems(next: number, current: number | null): string[] {
  const out: string[] = []
  if (next < MIN_DAILY) out.push(`Use a daily budget of at least ${MIN_DAILY}.`)
  if (current && next / current > 5) out.push('That is more than 5x the current budget; raise it in steps.')
  return out
}

export async function ecomMetaCampaignAction(id: string, a: EcomMetaAction, actor: ChangeActor): Promise<MetaChangeOutcome<unknown>> {
  const { graph, cfg } = await ecomMetaAdsGraph()
  const c = await readCampaign(graph, cfg.ad_account_id, id)
  const run = metaChangeRunner(ECOM_SOCIAL_OWNER)
  const base = { channel: 'meta_ads' as const, entityType: 'campaign', entityId: id }

  switch (a.action) {
    case 'pause':
      return run(
        {
          ...base,
          action: 'campaign.pause',
          summary: `Pause campaign "${c.name}"`,
          before: { status: c.status },
          after: { status: 'PAUSED' },
          validate: async () => {
            if (c.status === 'PAUSED') return ['This campaign is already paused.']
            await graph.post(id, { status: 'PAUSED', ...VALIDATE })
            return []
          },
          apply: async () => {
            await graph.post(id, { status: 'PAUSED' })
            return { id }
          },
        },
        actor,
        false
      )
    case 'archive':
      return run(
        {
          ...base,
          action: 'campaign.archive',
          summary: `Archive campaign "${c.name}" with its ad sets and ads (it stops and leaves the active lists)`,
          before: { status: c.status },
          after: { status: 'ARCHIVED' },
          validate: async () => {
            await graph.post(id, { status: 'ARCHIVED', ...VALIDATE })
            return []
          },
          apply: async () => {
            await graph.post(id, { status: 'ARCHIVED' })
            return { id }
          },
        },
        actor,
        false
      )
    case 'budget': {
      const holder = c.budgetHolder
      return run(
        {
          ...base,
          action: 'campaign.budget',
          summary: `Set the daily budget of campaign "${c.name}" to ${a.dailyBudget}`,
          before: { dailyBudget: c.dailyBudget },
          after: { dailyBudget: a.dailyBudget },
          validate: async () => {
            const problems = budgetProblems(a.dailyBudget, c.dailyBudget)
            if (!holder) problems.push('The budget is split over several ad sets; change it in Meta.')
            if (problems.length) return problems
            await graph.post(holder!, { daily_budget: String(toMinor(a.dailyBudget)), ...VALIDATE })
            return []
          },
          apply: async () => {
            await graph.post(holder!, { daily_budget: String(toMinor(a.dailyBudget)) })
            return { id }
          },
        },
        actor,
        false
      )
    }
    case 'launch':
    case 'resume': {
      if (c.dailyBudget == null) throw new EcomMetaInputError('This campaign has no daily budget to confirm.')
      if (a.confirmBudget !== c.dailyBudget) throw new EcomMetaInputError(`The daily budget is ${c.dailyBudget} in Meta, not ${a.confirmBudget}. Reload and confirm again.`, 409, { dailyBudget: c.dailyBudget })
      const plan: { adsets: any[]; ads: any[] } = { adsets: [], ads: [] }
      const after: Record<string, unknown> = { status: 'ACTIVE', dailyBudget: c.dailyBudget, activates: [] as string[] }
      return run(
        {
          ...base,
          action: 'campaign.launch',
          summary: `${a.action === 'resume' ? 'Resume' : 'Launch'} campaign "${c.name}": it starts spending ${c.dailyBudget} a day`,
          before: { status: c.status },
          after,
          validate: async () => {
            const [adsets, ads] = await Promise.all([
              graph.all<any>(`${id}/adsets`, { fields: 'id,name,status' }),
              graph.all<any>(`${id}/ads`, { fields: 'id,name,status' }),
            ])
            if (!ads.length) return ['This campaign has no ads yet.']
            plan.adsets = adsets.filter(s => s.status === 'PAUSED')
            plan.ads = ads.filter(x => x.status === 'PAUSED')
            if (c.status === 'ACTIVE' && !plan.adsets.length && !plan.ads.length) return ['This campaign is already running.']
            after.activates = [`campaign "${c.name}"`, ...plan.adsets.map(s => `ad set "${s.name}"`), ...plan.ads.map(x => `ad "${x.name}"`)]
            await graph.post(id, { status: 'ACTIVE', ...VALIDATE })
            return []
          },
          // Ads and ad sets first, the campaign last: a failure leaves the campaign paused.
          apply: async () => {
            for (const x of plan.ads) await graph.post(String(x.id), { status: 'ACTIVE' })
            for (const s of plan.adsets) await graph.post(String(s.id), { status: 'ACTIVE' })
            await graph.post(id, { status: 'ACTIVE' })
            return { id, ads: plan.ads.length, adsets: plan.adsets.length }
          },
        },
        actor,
        false
      )
    }
  }
}
