// One workflow's own KPIs: the funnel of its real steps, failures and waits per step from its step log, and what its
// contacts went on to do (previews built and opened, sites claimed and paid for) with the cost of each result.

import { nodeSpec } from '../workflows/node-manifest'
import type { WorkflowGraph } from '../workflows/types'
import type { CallKpis } from './formulas'
import type { ChannelCounts } from './load'
import { isRealStep, orderedSteps, profileOf, stepKind, type StepKind, type WorkflowProfile } from './profile'

/** What one node did in the runs that started in the period (steps.ts). */
export interface StepStat {
  nodeId: string
  type: string
  /** Runs that reached it. */
  runs: number
  /** Runs it failed for good (an error with no later success there), runs it held back (a limit, consent, a window). */
  failed: number
  held: number
  retries: number
  topError: string | null
  /** Runs that parked there; still: parked and not moved on while the run is open; the spread of the waits that ended. */
  waited: number
  stillWaiting: number
  waitP50Ms: number | null
  waitP90Ms: number | null
}

export interface StepRow extends StepStat {
  label: string
  kind: StepKind
  /** Share of the funnel's first step (the runs started). */
  ofFirst: number | null
  failRate: number | null
}

export interface WorkflowSteps {
  /** The graph's real steps in run order, each with what it did. */
  funnel: StepRow[]
  /** Steps that failed, held runs back or retried, worst first; a node since removed from the graph too. */
  failures: StepRow[]
  /** Steps that park the run, with how long runs waited there. */
  waits: StepRow[]
}

export interface ResultKpis {
  /** Contacts sent a preview of their site, who opened it (null until the preview page records opens), who claimed it. */
  previews: number
  previewOpens: number | null
  claimed: number
  /** Claimed sites moved to the claimer's own account. */
  transferred: number
  /** Of those who claimed, the ones on a paid plan now. */
  paid: number
  /** Recorded cost: the period's calls (telephony and AI). Messages carry no cost of their own. */
  costPaise: number
  costPerClaimPaise: number | null
  costPerPaidPaise: number | null
}

export interface WorkflowKpis {
  profile: WorkflowProfile
  /** Null when the filters split what the step log can't: program or agent version. */
  steps: WorkflowSteps | null
  results: ResultKpis
  previousResults: ResultKpis
}

const share = (part: number, whole: number | null | undefined): number | null => (whole ? part / whole : null)
// No recorded cost (a workflow without calls) gives no cost per result rather than a free one.
const per = (cost: number, n: number): number | null => (cost > 0 && n > 0 ? Math.round(cost / n) : null)
const EMPTY: Omit<StepStat, 'nodeId' | 'type'> = { runs: 0, failed: 0, held: 0, retries: 0, topError: null, waited: 0, stillWaiting: 0, waitP50Ms: null, waitP90Ms: null }

export function resultKpis(c: ChannelCounts, calls: Pick<CallKpis, 'costPaise'>): ResultKpis {
  const cost = calls.costPaise || 0
  return {
    previews: c.showcase.previewContacts,
    previewOpens: c.showcase.previewOpens,
    claimed: c.signups.claimed,
    transferred: c.signups.transferred,
    paid: c.signups.paid,
    costPaise: cost,
    costPerClaimPaise: per(cost, c.signups.claimed),
    costPerPaidPaise: per(cost, c.signups.paid),
  }
}

/** The funnel, failures and waits of a graph from its nodes' stats; nodes without stats ran in no run of the period. */
export function workflowSteps(graph: Pick<WorkflowGraph, 'nodes' | 'edges'> | null, stats: StepStat[]): WorkflowSteps {
  const byNode = new Map(stats.map(s => [s.nodeId, s]))
  const nodes = graph && Array.isArray(graph.nodes) ? graph.nodes : []
  const labels = new Map(nodes.map(n => [n.id, n.label?.trim() || '']))
  const off = new Set(nodes.filter(n => n.disabled).map(n => n.id))
  const ordered = orderedSteps(graph)
  const real = ordered.filter(n => !n.disabled && isRealStep(n.type))
  const first = real.length ? byNode.get(real[0].id)?.runs ?? 0 : null
  const row = (nodeId: string, type: string): StepRow => {
    const s = byNode.get(nodeId) ?? { ...EMPTY, nodeId, type }
    return { ...s, nodeId, type, label: labels.get(nodeId) || nodeSpec(type)?.label || type, kind: stepKind(type), ofFirst: share(s.runs, first), failRate: share(s.failed, s.runs) }
  }
  const listed = new Set(ordered.map(n => n.id))
  // A node outside the run order (a sub-node, or one since removed) still counts where it failed or waited.
  const all = [...ordered.map(n => row(n.id, n.type)), ...stats.filter(s => !listed.has(s.nodeId)).map(s => row(s.nodeId, s.type))]
  return {
    funnel: real.map(n => row(n.id, n.type)),
    failures: all.filter(r => r.failed || r.held || r.retries).sort((a, b) => b.failed - a.failed || b.held - a.held || b.retries - a.retries),
    waits: all.filter(r => r.waited > 0 || (listed.has(r.nodeId) && !off.has(r.nodeId) && !!nodeSpec(r.type)?.waits)),
  }
}

export interface WorkflowInputs {
  graph: Pick<WorkflowGraph, 'nodes' | 'edges'> | null
  /** Null when the filters split what the step log can't. */
  stats: StepStat[] | null
  counts: ChannelCounts
  previousCounts: ChannelCounts
  calls: Pick<CallKpis, 'costPaise'>
  previousCalls: Pick<CallKpis, 'costPaise'>
}

export function workflowKpis(i: WorkflowInputs): WorkflowKpis {
  return {
    profile: profileOf(i.graph),
    steps: i.stats ? workflowSteps(i.graph, i.stats) : null,
    results: resultKpis(i.counts, i.calls),
    previousResults: resultKpis(i.previousCounts, i.previousCalls),
  }
}
