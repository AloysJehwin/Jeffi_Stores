// Outreach KPI maths after the Call Doctor reference (calldoctor/insights.py kpis()): pure functions over the per-call
// facts load.ts reads. A rate is null when its base is zero.

import { addDays, bucketFor, ratio, type Bucket, type Period } from '@/lib/overview/period'
import type { CallMetrics } from '../call-metrics'

export type OutcomeClass = 'accepted' | 'callLater' | 'declined' | 'undecided' | 'wrongNumber' | 'none' | 'custom'

// Our outcome codes (types.ts CALL_OUTCOMES) in the reference's buckets; any other code is `custom`. The call row's CHECK
// allows only CALL_OUTCOMES today: a workflow's own outcome exits stay on its job and run, not on the call.
const CLASSES: Record<string, OutcomeClass> = {
  interested: 'accepted',
  published: 'accepted',
  callback: 'callLater',
  not_interested: 'declined',
  opted_out: 'declined',
  wrong_number: 'wrongNumber',
  other: 'undecided',
  incomplete: 'none',
}

export const outcomeClass = (outcome: string | null | undefined): OutcomeClass => (!outcome ? 'none' : CLASSES[outcome] ?? 'custom')

/** One call as the loaders read it. */
export interface CallFact {
  /** IST day the call was placed, YYYY-MM-DD. */
  day: string
  direction: string
  answered: boolean
  durationS: number | null
  outcome: string | null
  agentTurns: number
  /** Agent turns with a question mark. */
  questions: number
  /** The caller spoke over the agent at least once. */
  cutIn: boolean
  /** The caller said robot, recording, AI or the like (ai-words.ts). */
  aiMention: boolean
  flags: Record<string, string>
  metrics: CallMetrics | null
  costPaise: number
  workflowId: string | null
  versionId: string | null
  agentRef: string | null
}

export const EARLY_HANGUP_S = 30
export const TALKED_S = 30

/** Answered, under 30 s and no decision recorded: the reference's early hang-up. */
export const earlyHangup = (f: CallFact) =>
  f.answered && f.durationS != null && f.durationS > 0 && f.durationS < EARLY_HANGUP_S && outcomeClass(f.outcome) === 'none'
export const wantsHuman = (f: CallFact) => f.flags.follow_up === 'talk_to_human'
/** The reference's AI put-off: the caller pushed back on talking to an AI, asked for a person, or hung up early. */
export const putOff = (f: CallFact) => f.answered && (f.aiMention || wantsHuman(f) || earlyHangup(f))
export const nextStep = (f: CallFact) => {
  const c = outcomeClass(f.outcome)
  return c === 'accepted' || c === 'callLater'
}
/** Answered and either lasted 30 s or reached a decision. */
export const conversation = (f: CallFact) => f.answered && ((f.durationS ?? 0) >= TALKED_S || outcomeClass(f.outcome) !== 'none')
const realObjection = (v: string | undefined) => !!v && v !== 'none' && v !== 'unclear'

const sorted = (xs: number[]) => xs.filter(x => Number.isFinite(x)).sort((a, b) => a - b)
export const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/** Linear interpolation between closest ranks, as numpy.percentile does. */
export function percentile(xs: number[], p: number): number | null {
  const s = sorted(xs)
  if (!s.length) return null
  const at = (Math.min(100, Math.max(0, p)) / 100) * (s.length - 1)
  const lo = Math.floor(at)
  const hi = Math.ceil(at)
  return s[lo] + (s[hi] - s[lo]) * (at - lo)
}

export const median = (xs: number[]) => percentile(xs, 50)

/** The value at which the weights reach half: a period's typical duration from per-day medians. */
export function weightedMedian(xs: { value: number; weight: number }[]): number | null {
  const s = xs.filter(x => Number.isFinite(x.value)).sort((a, b) => a.value - b.value)
  const total = s.reduce((t, x) => t + Math.max(0, x.weight), 0)
  if (!total) return median(s.map(x => x.value))
  let run = 0
  for (const x of s) {
    run += Math.max(0, x.weight)
    if (run >= total / 2) return x.value
  }
  return s[s.length - 1]?.value ?? null
}

export interface CallKpis {
  calls: number
  /** Outbound calls placed. */
  dialled: number
  answered: number
  answerRate: number | null
  conversations: number
  accepted: number
  acceptRate: number | null
  callLater: number
  callLaterRate: number | null
  declined: number
  declineRate: number | null
  /** Undecided plus no decision recorded, as the reference's tile. */
  undecided: number
  undecidedRate: number | null
  wrongNumber: number
  custom: number
  nextStep: number
  nextStepRate: number | null
  avgDurationS: number | null
  questionsPerCall: number | null
  cutInShare: number | null
  aiPutOff: number
  aiPutOffRate: number | null
  aiMentions: number
  wantsHuman: number
  earlyHangups: number
  objections: number
  objectionRecovery: number | null
  /** Answered calls with voice timing (call-metrics.ts); the five below come from them only. */
  measured: number
  talkShare: number | null
  medianMonologueS: number | null
  /** The wait for the agent's first words: after their hello, else after the pick-up. */
  medianGreetingMs: number | null
  medianP90ReplyMs: number | null
  overTalkShare: number | null
  costPaise: number
  costPerNextStepPaise: number | null
}

export function callKpis(facts: CallFact[]): CallKpis {
  const answered = facts.filter(f => f.answered)
  const n = answered.length
  const dialled = facts.filter(f => f.direction !== 'inbound')
  const count = (...cls: OutcomeClass[]) => answered.filter(f => cls.includes(outcomeClass(f.outcome))).length
  const accepted = count('accepted')
  const callLater = count('callLater')
  const declined = count('declined')
  const undecided = count('undecided', 'none')
  const next = accepted + callLater
  const off = answered.filter(putOff).length
  const objected = answered.filter(f => realObjection(f.flags.objection))
  const spoke = answered.filter(f => f.agentTurns > 0)
  const measured = answered.flatMap(f => (f.metrics ? [f.metrics] : []))
  const shares = measured.flatMap(m => {
    const r = ratio(m.agentTalkMs, m.agentTalkMs + m.callerTalkMs)
    return r == null ? [] : [r]
  })
  const monologue = median(measured.filter(m => m.agentTalkMs > 0).map(m => m.longestMonologueMs))
  const cost = facts.reduce((s, f) => s + (f.costPaise || 0), 0)
  return {
    calls: facts.length,
    dialled: dialled.length,
    answered: n,
    answerRate: ratio(dialled.filter(f => f.answered).length, dialled.length),
    conversations: answered.filter(conversation).length,
    accepted,
    acceptRate: ratio(accepted, n),
    callLater,
    callLaterRate: ratio(callLater, n),
    declined,
    declineRate: ratio(declined, n),
    undecided,
    undecidedRate: ratio(undecided, n),
    wrongNumber: count('wrongNumber'),
    custom: count('custom'),
    nextStep: next,
    nextStepRate: ratio(next, n),
    avgDurationS: mean(answered.flatMap(f => (f.durationS == null ? [] : [f.durationS]))),
    questionsPerCall: mean(spoke.map(f => f.questions)),
    cutInShare: ratio(answered.filter(f => f.cutIn).length, n),
    aiPutOff: off,
    aiPutOffRate: ratio(off, n),
    aiMentions: answered.filter(f => f.aiMention).length,
    wantsHuman: answered.filter(wantsHuman).length,
    earlyHangups: answered.filter(earlyHangup).length,
    objections: objected.length,
    objectionRecovery: ratio(objected.filter(nextStep).length, objected.length),
    measured: measured.length,
    talkShare: mean(shares),
    medianMonologueS: monologue == null ? null : monologue / 1000,
    medianGreetingMs: median(measured.flatMap(m => m.helloReplyMs ?? m.greetingDelayMs ?? [])),
    medianP90ReplyMs: median(measured.flatMap(m => (m.replyP90Ms == null ? [] : [m.replyP90Ms]))),
    overTalkShare: ratio(measured.filter(m => m.overTalks > 0).length, measured.length),
    costPaise: cost,
    costPerNextStepPaise: ratio(cost, next),
  }
}

export type FunnelKey = 'calls' | 'answered' | 'conversation' | 'decided' | 'nextStep'
export interface FunnelStep {
  key: FunnelKey
  count: number
  ofFirst: number | null
  ofPrevious: number | null
}

/** Calls → answered → conversation → decision → next step; each step is a subset of the one before. */
export function callFunnel(facts: CallFact[]): FunnelStep[] {
  const answered = facts.filter(f => f.answered)
  const talked = answered.filter(conversation)
  const decided = talked.filter(f => outcomeClass(f.outcome) !== 'none')
  const steps: [FunnelKey, number][] = [
    ['calls', facts.length],
    ['answered', answered.length],
    ['conversation', talked.length],
    ['decided', decided.length],
    ['nextStep', decided.filter(nextStep).length],
  ]
  return steps.map(([key, count], i) => ({ key, count, ofFirst: ratio(count, steps[0][1]), ofPrevious: i ? ratio(count, steps[i - 1][1]) : null }))
}

export interface MixSlice {
  key: OutcomeClass
  count: number
  /** For `custom`: the workflow outcome codes, most used first. */
  codes?: { code: string; count: number }[]
}

/** How answered calls ended. */
export function outcomeMix(facts: CallFact[]): MixSlice[] {
  const order: OutcomeClass[] = ['accepted', 'callLater', 'declined', 'undecided', 'wrongNumber', 'custom', 'none']
  const counts = new Map<OutcomeClass, number>()
  const codes = new Map<string, number>()
  for (const f of facts) {
    if (!f.answered) continue
    const c = outcomeClass(f.outcome)
    counts.set(c, (counts.get(c) ?? 0) + 1)
    if (c === 'custom' && f.outcome) codes.set(f.outcome, (codes.get(f.outcome) ?? 0) + 1)
  }
  return order
    .filter(k => counts.get(k))
    .map(key => ({
      key,
      count: counts.get(key) ?? 0,
      ...(key === 'custom' ? { codes: [...codes].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count).slice(0, 8) } : {}),
    }))
}

export function bucketStart(day: string, b: Bucket): string {
  if (b === 'day') return day
  if (b === 'month') return `${day.slice(0, 8)}01`
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay()
  return addDays(day, -((dow + 6) % 7))
}

function nextBucket(start: string, b: Bucket): string {
  if (b === 'day') return addDays(start, 1)
  if (b === 'week') return addDays(start, 7)
  const y = +start.slice(0, 4)
  const m = +start.slice(5, 7)
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
}

export interface TrendRow {
  bucket: string
  calls: number
  answered: number
  nextStep: number
  accepted: number
  putOff: number
}

/** Calls per day, week or month across the whole period, empty buckets included. */
export function callTrend(facts: CallFact[], period: Period): { bucket: Bucket; rows: TrendRow[] } {
  const b = bucketFor(period)
  const rows = new Map<string, TrendRow>()
  for (let d = bucketStart(period.from, b); d <= period.to; d = nextBucket(d, b)) rows.set(d, { bucket: d, calls: 0, answered: 0, nextStep: 0, accepted: 0, putOff: 0 })
  for (const f of facts) {
    const r = rows.get(bucketStart(f.day, b))
    if (!r) continue
    r.calls++
    if (!f.answered) continue
    r.answered++
    if (nextStep(f)) r.nextStep++
    if (outcomeClass(f.outcome) === 'accepted') r.accepted++
    if (putOff(f)) r.putOff++
  }
  return { bucket: b, rows: [...rows.values()] }
}

export interface GroupRow {
  key: string
  workflowId: string | null
  versionId: string | null
  agentRef: string | null
  calls: number
  answered: number
  acceptRate: number | null
  nextStepRate: number | null
  aiPutOffRate: number | null
  questionsPerCall: number | null
  avgDurationS: number | null
}

export type GroupBy = 'workflow' | 'version' | 'agent'

const groupKey = (f: CallFact, by: GroupBy): string | null =>
  by === 'agent' ? f.agentRef : by === 'workflow' ? f.workflowId : f.workflowId && f.versionId ? `${f.workflowId}:${f.versionId}` : null

/** The KPIs side by side per workflow, workflow version or agent version (the reference's by-version table). */
export function groupKpis(facts: CallFact[], by: GroupBy, limit = 20): GroupRow[] {
  const groups = new Map<string, CallFact[]>()
  for (const f of facts) {
    const k = groupKey(f, by)
    if (!k) continue
    const g = groups.get(k)
    if (g) g.push(f)
    else groups.set(k, [f])
  }
  return [...groups]
    .map(([key, g]) => {
      const k = callKpis(g)
      const first = g[0]
      return {
        key,
        workflowId: by === 'agent' ? null : first.workflowId,
        versionId: by === 'version' ? first.versionId : null,
        agentRef: by === 'agent' ? first.agentRef : null,
        calls: k.calls,
        answered: k.answered,
        acceptRate: k.acceptRate,
        nextStepRate: k.nextStepRate,
        aiPutOffRate: k.aiPutOffRate,
        questionsPerCall: k.questionsPerCall,
        avgDurationS: k.avgDurationS,
      }
    })
    .sort((a, b) => b.answered - a.answered || b.calls - a.calls || a.key.localeCompare(b.key))
    .slice(0, limit)
}

export const FLAG_NAMES = ['interest', 'mood', 'objection', 'follow_up', 'decision_maker'] as const

export interface FlagCount {
  name: string
  total: number
  values: { value: string; count: number }[]
}

/** What the call flags (call-flags.ts) settled on answered calls, per flag. */
export function flagCounts(facts: CallFact[], names: readonly string[] = FLAG_NAMES): FlagCount[] {
  return names.flatMap(name => {
    const counts = new Map<string, number>()
    for (const f of facts) {
      const v = f.answered ? f.flags[name] : undefined
      if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
    }
    const values = [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count)
    return values.length ? [{ name, total: values.reduce((s, v) => s + v.count, 0), values }] : []
  })
}

export interface RunDay {
  started: number
  completed: number
  failed: number
  cancelled: number
  p50Ms: number | null
  steps: number
  stepErrors: number
}

export interface RunKpis {
  runs: number
  completed: number
  failed: number
  cancelled: number
  successRate: number | null
  stepFailureRate: number | null
  medianMs: number | null
  steps: number
}

/** Workflow runs from the daily stats: success = completed of finished runs; the median is weighted by each day's runs. */
export function runKpis(days: RunDay[]): RunKpis {
  const sum = (k: keyof Omit<RunDay, 'p50Ms'>) => days.reduce((s, d) => s + (d[k] || 0), 0)
  const completed = sum('completed')
  const failed = sum('failed')
  const cancelled = sum('cancelled')
  const steps = sum('steps')
  return {
    runs: sum('started'),
    completed,
    failed,
    cancelled,
    successRate: ratio(completed, completed + failed + cancelled),
    stepFailureRate: ratio(sum('stepErrors'), steps),
    medianMs: weightedMedian(days.flatMap(d => (d.p50Ms == null ? [] : [{ value: d.p50Ms, weight: d.completed + d.failed + d.cancelled }]))),
    steps,
  }
}
