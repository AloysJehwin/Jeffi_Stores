// The outreach KPI report behind the KPIs tab and each workflow's KPI page: calls (after the Call Doctor reference),
// the sites they led to, the other channels and workflow runs for one period against the one before. Real runs only,
// or with `tests` test runs only.

import { istToday, parsePeriod, previousPeriod, type Bucket, type Period } from '@/lib/overview/period'
import {
  callFunnel,
  callKpis,
  callTrend,
  flagCounts,
  groupKpis,
  outcomeMix,
  runKpis,
  type CallKpis,
  type FlagCount,
  type FunnelStep,
  type GroupRow,
  type MixSlice,
  type RunKpis,
  type TrendRow,
} from './formulas'
import { loadCallFacts, loadChannelCounts, loadOptions, loadRunDays, loadToolUse, loadVersionNumbers, type ChannelCounts, type KpiOptions, type KpiScope, type ToolUse } from './load'
import type { WorkflowProfile } from './profile'
import { loadAnswerSpeed, loadSiteCounts, siteKpis, type AnswerSpeed, type SiteKpis } from './sites'
import { loadStepStats, loadWorkflowGraph } from './steps'
import { workflowKpis, type WorkflowKpis } from './workflow'

export interface KpiFilter extends KpiScope {
  from?: string | null
  to?: string | null
}

export type ChannelId = 'whatsapp' | 'sms' | 'email' | 'showcase' | 'signups'
export type ChannelMetricId =
  | 'sent'
  | 'delivered'
  | 'read'
  | 'replied'
  | 'clicked'
  | 'optedOut'
  | 'converted'
  | 'failed'
  | 'previews'
  | 'previewOpens'
  | 'published'
  | 'visits'
  | 'enquiries'
  | 'claimed'
  | 'transferred'

/** value null: not recorded on this channel. base: what the rate is out of. */
export interface ChannelMetric {
  id: ChannelMetricId
  value: number | null
  prev: number | null
  base: number | null
}

export interface ChannelCard {
  channel: ChannelId
  metrics: ChannelMetric[]
}

export interface NamedRow extends GroupRow {
  workflowName: string | null
  version: number | null
}

export interface KpiReport {
  period: Period
  previous: Period
  bucket: Bucket
  calls: CallKpis
  previousCalls: CallKpis
  funnel: FunnelStep[]
  mix: MixSlice[]
  trend: TrendRow[]
  workflows: NamedRow[]
  versions: NamedRow[]
  agents: NamedRow[]
  flags: FlagCount[]
  tools: ToolUse[]
  channels: ChannelCard[]
  /** Null when a filter asks for a split the daily run stats do not keep (version, program, agent). */
  runs: RunKpis | null
  previousRuns: RunKpis | null
  /** With a workflow filter: its own steps and results, and the channels above narrowed to the ones it uses. */
  workflow: WorkflowKpis | null
  /** The Showcase sites the calls led to, and the agent's answer times on the line. */
  sites: SiteKpis
  previousSites: SiteKpis
  speed: AnswerSpeed
  previousSpeed: AnswerSpeed
  /** The numbers are test runs' and test numbers'. */
  tests: boolean
  options: KpiOptions
}

const metric = (id: ChannelMetricId, value: number | null, prev: number | null, base: number | null = null): ChannelMetric => ({ id, value, prev, base })
const NOT_RECORDED = (id: ChannelMetricId) => metric(id, null, null)

export function channelCards(c: ChannelCounts, p: ChannelCounts): ChannelCard[] {
  const wa = c.whatsapp
  const sms = c.sms
  return [
    {
      channel: 'whatsapp',
      metrics: [
        metric('sent', wa.sent, p.whatsapp.sent),
        metric('delivered', wa.delivered, p.whatsapp.delivered, wa.sent),
        metric('read', wa.read, p.whatsapp.read, wa.sent),
        metric('replied', wa.replied, p.whatsapp.replied, wa.reached),
        NOT_RECORDED('clicked'),
        metric('optedOut', c.optedOut.whatsapp, p.optedOut.whatsapp, wa.reached),
        metric('converted', wa.converted, p.whatsapp.converted, wa.reached),
        metric('failed', wa.failed, p.whatsapp.failed, wa.sent + wa.failed),
      ],
    },
    {
      channel: 'sms',
      metrics: [
        metric('sent', sms.sent, p.sms.sent),
        metric('delivered', sms.delivered, p.sms.delivered, sms.sent),
        NOT_RECORDED('read'),
        NOT_RECORDED('replied'),
        NOT_RECORDED('clicked'),
        NOT_RECORDED('optedOut'),
        metric('converted', sms.converted, p.sms.converted, sms.reached),
        metric('failed', sms.failed, p.sms.failed, sms.sent + sms.failed),
      ],
    },
    {
      channel: 'email',
      metrics: [
        metric('sent', c.email.sent, p.email.sent),
        NOT_RECORDED('delivered'),
        NOT_RECORDED('read'),
        NOT_RECORDED('replied'),
        NOT_RECORDED('clicked'),
        NOT_RECORDED('optedOut'),
        metric('converted', c.email.converted, p.email.converted, c.email.reached),
        metric('failed', c.email.failed, p.email.failed, c.email.sent + c.email.failed),
      ],
    },
    {
      channel: 'showcase',
      metrics: [
        metric('previews', c.showcase.previews, p.showcase.previews),
        metric('previewOpens', c.showcase.previewOpens, p.showcase.previewOpens, c.showcase.previewContacts),
        metric('published', c.showcase.published, p.showcase.published),
        metric('visits', c.showcase.visits, p.showcase.visits),
        metric('enquiries', c.showcase.enquiries, p.showcase.enquiries, c.showcase.visits),
      ],
    },
    {
      channel: 'signups',
      metrics: [metric('claimed', c.signups.claimed, p.signups.claimed), metric('transferred', c.signups.transferred, p.signups.transferred)],
    },
  ]
}

const CHANNEL_STEP: Record<Exclude<ChannelId, 'signups'>, keyof WorkflowProfile> = { whatsapp: 'whatsapp', sms: 'sms', email: 'email', showcase: 'showcase' }

/** A workflow shows a channel its steps use, or one that still has numbers (an older version used it). Its sign-ups are in its results. */
export function usesChannel(profile: WorkflowProfile, card: ChannelCard): boolean {
  if (card.channel === 'signups') return false
  return profile[CHANNEL_STEP[card.channel]] || card.metrics.some(m => !!m.value || !!m.prev)
}

const scopeOf = (f: KpiFilter): KpiScope => ({
  workflowId: f.workflowId || null,
  versionId: f.versionId || null,
  program: f.program || null,
  agentRef: f.agentRef || null,
  owner: f.owner || null,
  tests: !!f.tests,
})

export async function getOutreachKpis(f: KpiFilter, today = istToday()): Promise<KpiReport> {
  const period = parsePeriod(f.from, f.to, today)
  const previous = previousPeriod(period)
  const scope = scopeOf(f)
  const wf = scope.workflowId
  // The step log keeps runs, not contacts or agents: it splits by version only.
  const split = !!(scope.program || scope.agentRef)
  const [facts, prevFacts, tools, counts, prevCounts, days, prevDays, options, graph, stats, sites, prevSites, speed, previousSpeed] = await Promise.all([
    loadCallFacts(scope, period),
    loadCallFacts(scope, previous),
    loadToolUse(scope, period),
    loadChannelCounts(scope, period),
    loadChannelCounts(scope, previous),
    loadRunDays(scope, period),
    loadRunDays(scope, previous),
    loadOptions(scope.workflowId),
    wf ? loadWorkflowGraph(wf, scope.versionId, period, scope.tests) : null,
    wf && !split ? loadStepStats(wf, scope.versionId, period, scope.tests) : null,
    loadSiteCounts(scope, period),
    loadSiteCounts(scope, previous),
    loadAnswerSpeed(scope, period),
    loadAnswerSpeed(scope, previous),
  ])
  const versions = groupKpis(facts, 'version')
  const numbers = await loadVersionNumbers(versions.flatMap(v => (v.versionId ? [v.versionId] : [])))
  const names = new Map(options.workflows.map(w => [w.id, w.name]))
  const named = (rows: GroupRow[]): NamedRow[] =>
    rows.map(r => ({ ...r, workflowName: r.workflowId ? names.get(r.workflowId) ?? null : null, version: r.versionId ? numbers[r.versionId] ?? null : null }))
  const trend = callTrend(facts, period)
  const calls = callKpis(facts)
  const previousCalls = callKpis(prevFacts)
  const site = siteKpis(sites, calls.costPaise)
  const previousSite = siteKpis(prevSites, previousCalls.costPaise)
  const workflow = wf
    ? workflowKpis({ graph, stats, counts, previousCounts: prevCounts, calls, previousCalls, siteSpendPaise: site.spendPaise, previousSiteSpendPaise: previousSite.spendPaise })
    : null
  const channels = channelCards(counts, prevCounts)
  return {
    period,
    previous,
    bucket: trend.bucket,
    calls,
    previousCalls,
    funnel: callFunnel(facts),
    mix: outcomeMix(facts),
    trend: trend.rows,
    workflows: named(groupKpis(facts, 'workflow')),
    versions: named(versions),
    agents: named(groupKpis(facts, 'agent')),
    flags: flagCounts(facts),
    tools,
    channels: workflow ? channels.filter(c => usesChannel(workflow.profile, c)) : channels,
    runs: days ? runKpis(days) : null,
    previousRuns: prevDays ? runKpis(prevDays) : null,
    workflow,
    sites: site,
    previousSites: previousSite,
    speed,
    previousSpeed,
    tests: !!scope.tests,
    options,
  }
}
