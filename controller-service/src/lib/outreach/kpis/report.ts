// The outreach KPI report behind the KPIs tab and each workflow's KPI page: calls (after the Call Doctor reference),
// the other channels and workflow runs for one period against the one before.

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
        NOT_RECORDED('previewOpens'),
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

const scopeOf = (f: KpiFilter): KpiScope => ({
  workflowId: f.workflowId || null,
  versionId: f.versionId || null,
  program: f.program || null,
  agentRef: f.agentRef || null,
  owner: f.owner || null,
})

export async function getOutreachKpis(f: KpiFilter, today = istToday()): Promise<KpiReport> {
  const period = parsePeriod(f.from, f.to, today)
  const previous = previousPeriod(period)
  const scope = scopeOf(f)
  const [facts, prevFacts, tools, counts, prevCounts, days, prevDays, options] = await Promise.all([
    loadCallFacts(scope, period),
    loadCallFacts(scope, previous),
    loadToolUse(scope, period),
    loadChannelCounts(scope, period),
    loadChannelCounts(scope, previous),
    loadRunDays(scope, period),
    loadRunDays(scope, previous),
    loadOptions(scope.workflowId),
  ])
  const versions = groupKpis(facts, 'version')
  const numbers = await loadVersionNumbers(versions.flatMap(v => (v.versionId ? [v.versionId] : [])))
  const names = new Map(options.workflows.map(w => [w.id, w.name]))
  const named = (rows: GroupRow[]): NamedRow[] =>
    rows.map(r => ({ ...r, workflowName: r.workflowId ? names.get(r.workflowId) ?? null : null, version: r.versionId ? numbers[r.versionId] ?? null : null }))
  const trend = callTrend(facts, period)
  return {
    period,
    previous,
    bucket: trend.bucket,
    calls: callKpis(facts),
    previousCalls: callKpis(prevFacts),
    funnel: callFunnel(facts),
    mix: outcomeMix(facts),
    trend: trend.rows,
    workflows: named(groupKpis(facts, 'workflow')),
    versions: named(versions),
    agents: named(groupKpis(facts, 'agent')),
    flags: flagCounts(facts),
    tools,
    channels: channelCards(counts, prevCounts),
    runs: days ? runKpis(days) : null,
    previousRuns: prevDays ? runKpis(prevDays) : null,
    options,
  }
}
