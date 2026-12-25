import { describe, it, expect } from 'vitest'
import {
  callFunnel,
  callKpis,
  callTrend,
  flagCounts,
  groupKpis,
  median,
  outcomeClass,
  outcomeMix,
  percentile,
  runKpis,
  weightedMedian,
  type CallFact,
} from '@controller/lib/outreach/kpis/formulas'
import { AI_WORDS_SOURCE, mentionsAi } from '@controller/lib/outreach/kpis/ai-words'
import type { CallMetrics } from '@controller/lib/outreach/call-metrics'

const call = (o: Partial<CallFact> = {}): CallFact => ({
  day: '2026-12-10',
  direction: 'outbound',
  answered: true,
  durationS: 90,
  outcome: null,
  agentTurns: 4,
  questions: 1,
  cutIn: false,
  aiMention: false,
  flags: {},
  metrics: null,
  costPaise: 0,
  workflowId: null,
  versionId: null,
  agentRef: null,
  ...o,
})

describe('outcomeClass', () => {
  it('puts our outcome codes in the reference buckets, a workflow code in custom', () => {
    expect(['interested', 'published', 'callback', 'not_interested', 'opted_out', 'wrong_number', 'other', 'incomplete', null, 'booked_demo'].map(outcomeClass)).toEqual([
      'accepted', 'accepted', 'callLater', 'declined', 'declined', 'wrongNumber', 'undecided', 'none', 'none', 'custom',
    ])
  })
})

describe('percentile / median / weightedMedian', () => {
  it('interpolates like numpy and is null on nothing', () => {
    expect(percentile([1, 2, 3, 4], 90)).toBeCloseTo(3.7)
    expect(median([5, 1, 3])).toBe(3)
    expect(median([1, 2, 3, 4])).toBe(2.5)
    expect(median([])).toBeNull()
    expect(percentile([7], 90)).toBe(7)
  })

  it('takes the value where the weights reach half, a plain median when every weight is zero', () => {
    expect(weightedMedian([{ value: 1000, weight: 10 }, { value: 4000, weight: 30 }])).toBe(4000)
    expect(weightedMedian([{ value: 3, weight: 0 }, { value: 1, weight: 0 }])).toBe(2)
    expect(weightedMedian([])).toBeNull()
  })
})

describe('callKpis', () => {
  it('gives null rates and zero counts when there are no calls', () => {
    const k = callKpis([])
    expect(k.calls).toBe(0)
    expect(k.answered).toBe(0)
    for (const rate of [k.answerRate, k.acceptRate, k.nextStepRate, k.aiPutOffRate, k.cutInShare, k.objectionRecovery, k.talkShare, k.overTalkShare, k.costPerNextStepPaise]) expect(rate).toBeNull()
    expect(k.questionsPerCall).toBeNull()
    expect(k.medianMonologueS).toBeNull()
    expect(k.medianGreetingMs).toBeNull()
    expect(k.medianP90ReplyMs).toBeNull()
  })

  it('splits answered calls by outcome; the answer rate counts outbound calls only', () => {
    const k = callKpis([
      call({ outcome: 'interested' }),
      call({ outcome: 'published' }),
      call({ outcome: 'callback' }),
      call({ outcome: 'not_interested' }),
      call({ outcome: 'other' }),
      call({ outcome: null }),
      call({ outcome: 'wrong_number' }),
      call({ outcome: 'booked_demo' }),
      call({ answered: false, durationS: null, agentTurns: 0, questions: 0 }),
      call({ direction: 'inbound', outcome: 'interested' }),
    ])
    expect(k).toMatchObject({ calls: 10, dialled: 9, answered: 9, accepted: 3, callLater: 1, declined: 1, undecided: 2, wrongNumber: 1, custom: 1, nextStep: 4 })
    expect(k.answerRate).toBeCloseTo(8 / 9)
    expect(k.acceptRate).toBeCloseTo(3 / 9)
    expect(k.nextStepRate).toBeCloseTo(4 / 9)
    expect(k.undecidedRate).toBeCloseTo(2 / 9)
  })

  it('counts an AI put-off once per call: an AI word, asking for a person or an early hang-up', () => {
    const k = callKpis([
      call({ aiMention: true, outcome: 'interested' }),
      call({ flags: { follow_up: 'talk_to_human' } }),
      call({ durationS: 20, outcome: null }),
      call({ durationS: 20, outcome: 'not_interested' }),
      call({ aiMention: true, durationS: 10, outcome: null, flags: { follow_up: 'talk_to_human' } }),
      call({ answered: false, aiMention: true, durationS: 5 }),
      call({ durationS: 0, outcome: null }),
    ])
    expect(k).toMatchObject({ answered: 6, aiPutOff: 4, aiMentions: 2, wantsHuman: 2, earlyHangups: 2 })
    expect(k.aiPutOffRate).toBeCloseTo(4 / 6)
  })

  it('averages questions over answered calls where the agent spoke, and shares cut-ins over answered calls', () => {
    const k = callKpis([call({ questions: 2, cutIn: true }), call({ questions: 1 }), call({ agentTurns: 0, questions: 0 }), call({ answered: false, questions: 5, cutIn: true })])
    expect(k.questionsPerCall).toBe(1.5)
    expect(k.cutInShare).toBeCloseTo(1 / 3)
  })

  it('reads talk share, monologue, reply speed and over-talk from measured calls only', () => {
    const m1: CallMetrics = { agentTalkMs: 30000, callerTalkMs: 10000, longestMonologueMs: 20000, replyCount: 3, replyP50Ms: 800, replyP90Ms: 1200, overTalks: 0 }
    const m2: CallMetrics = { agentTalkMs: 10000, callerTalkMs: 30000, longestMonologueMs: 40000, replyCount: 2, replyP50Ms: 1500, replyP90Ms: 2000, overTalks: 2 }
    const k = callKpis([call({ metrics: m1 }), call({ metrics: m2 }), call({ metrics: null }), call({ answered: false, metrics: m1 })])
    expect(k.measured).toBe(2)
    expect(k.talkShare).toBeCloseTo(0.5)
    expect(k.medianMonologueS).toBe(30)
    expect(k.medianP90ReplyMs).toBe(1600)
    expect(k.overTalkShare).toBe(0.5)
  })

  it("the greeting's wait counts from their hello, else from the pick-up; older calls without it are left out", () => {
    const m: CallMetrics = { agentTalkMs: 1000, callerTalkMs: 1000, longestMonologueMs: 1000, replyCount: 0, replyP50Ms: null, replyP90Ms: null, overTalks: 0 }
    const k = callKpis([
      call({ metrics: { ...m, greetingDelayMs: 2600, helloReplyMs: 700 } }),
      call({ metrics: { ...m, greetingDelayMs: 900, helloReplyMs: null } }),
      call({ metrics: { ...m, greetingDelayMs: 1100 } }),
      call({ metrics: m }),
    ])
    expect(k).toMatchObject({ measured: 4, medianGreetingMs: 900 })
    expect(callKpis([call({ metrics: m })]).medianGreetingMs).toBeNull()
  })

  it('recovers an objection when the call still ended with a next step; cost per next step', () => {
    const k = callKpis([
      call({ flags: { objection: 'price' }, outcome: 'callback', costPaise: 300 }),
      call({ flags: { objection: 'no_time' }, outcome: 'not_interested', costPaise: 100 }),
      call({ flags: { objection: 'none' }, outcome: 'interested', costPaise: 200 }),
      call({ flags: { objection: 'unclear' } }),
    ])
    expect(k.objections).toBe(2)
    expect(k.objectionRecovery).toBe(0.5)
    expect(k.costPaise).toBe(600)
    expect(k.costPerNextStepPaise).toBe(300)
  })
})

describe('callFunnel', () => {
  it('narrows calls → answered → conversation → decision → next step', () => {
    const f = callFunnel([
      call({ answered: false, durationS: null }),
      call({ durationS: 10, outcome: null }),
      call({ durationS: 45, outcome: null }),
      call({ durationS: 12, outcome: 'not_interested' }),
      call({ durationS: 80, outcome: 'interested' }),
    ])
    expect(f.map(s => [s.key, s.count])).toEqual([['calls', 5], ['answered', 4], ['conversation', 3], ['decided', 2], ['nextStep', 1]])
    expect(f.map(s => s.ofFirst)).toEqual([1, 0.8, 0.6, 0.4, 0.2])
    expect(f[0].ofPrevious).toBeNull()
    expect(f[2].ofPrevious).toBe(0.75)
    expect(f[4].ofPrevious).toBe(0.5)
  })

  it('has null rates with no calls', () => {
    expect(callFunnel([]).every(s => s.count === 0 && s.ofFirst === null)).toBe(true)
  })
})

describe('outcomeMix', () => {
  it('counts answered calls per bucket, with the workflow codes under custom', () => {
    expect(outcomeMix([call({ outcome: 'booked' }), call({ outcome: 'booked' }), call({ outcome: 'demo' }), call({ outcome: 'interested' }), call({ answered: false, outcome: 'booked' })])).toEqual([
      { key: 'accepted', count: 1 },
      { key: 'custom', count: 3, codes: [{ code: 'booked', count: 2 }, { code: 'demo', count: 1 }] },
    ])
  })
})

describe('callTrend', () => {
  it('fills every day of a short period and drops calls outside it', () => {
    const { bucket, rows } = callTrend(
      [call({ day: '2026-12-01', outcome: 'interested' }), call({ day: '2026-12-01', answered: false }), call({ day: '2026-12-03', aiMention: true }), call({ day: '2026-11-30' })],
      { from: '2026-12-01', to: '2026-12-07' }
    )
    expect(bucket).toBe('day')
    expect(rows).toHaveLength(7)
    expect(rows[0]).toEqual({ bucket: '2026-12-01', calls: 2, answered: 1, nextStep: 1, accepted: 1, putOff: 0 })
    expect(rows[2]).toEqual({ bucket: '2026-12-03', calls: 1, answered: 1, nextStep: 0, accepted: 0, putOff: 1 })
    expect(rows.reduce((s, r) => s + r.calls, 0)).toBe(3)
  })

  it('uses weeks from Monday for two months and months for a longer span', () => {
    const weeks = callTrend([call({ day: '2026-10-01' })], { from: '2026-10-01', to: '2026-11-29' })
    expect(weeks.bucket).toBe('week')
    expect(weeks.rows).toHaveLength(9)
    expect(weeks.rows[0]).toMatchObject({ bucket: '2026-09-28', calls: 1 })
    const months = callTrend([], { from: '2026-01-15', to: '2026-12-20' })
    expect(months.bucket).toBe('month')
    expect(months.rows.map(r => r.bucket)).toEqual(Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}-01`))
  })
})

describe('groupKpis', () => {
  const facts = [
    call({ workflowId: 'w1', versionId: 'v1', outcome: 'interested', agentRef: 'a@1' }),
    call({ workflowId: 'w1', versionId: 'v2', outcome: null, agentRef: 'a@2' }),
    call({ workflowId: 'w1', versionId: 'v2', outcome: 'callback', agentRef: 'a@2' }),
    call({ workflowId: 'w1', versionId: null }),
    call({}),
  ]

  it('puts versions side by side, busiest first, skipping calls without one', () => {
    const rows = groupKpis(facts, 'version')
    expect(rows.map(r => [r.key, r.answered])).toEqual([['w1:v2', 2], ['w1:v1', 1]])
    expect(rows[0]).toMatchObject({ workflowId: 'w1', versionId: 'v2', agentRef: null, nextStepRate: 0.5, acceptRate: 0 })
  })

  it('groups by workflow and by agent version', () => {
    expect(groupKpis(facts, 'workflow')).toMatchObject([{ key: 'w1', calls: 4, versionId: null, nextStepRate: 0.5 }])
    expect(groupKpis(facts, 'agent').map(r => [r.agentRef, r.calls, r.workflowId])).toEqual([['a@2', 2, null], ['a@1', 1, null]])
  })
})

describe('flagCounts', () => {
  it('counts each flag value on answered calls, most common first', () => {
    expect(flagCounts([call({ flags: { interest: 'interested', mood: 'friendly' } }), call({ flags: { interest: 'interested' } }), call({ flags: { interest: 'not_interested' } }), call({ answered: false, flags: { interest: 'interested' } })])).toEqual([
      { name: 'interest', total: 3, values: [{ value: 'interested', count: 2 }, { value: 'not_interested', count: 1 }] },
      { name: 'mood', total: 1, values: [{ value: 'friendly', count: 1 }] },
    ])
  })
})

describe('runKpis', () => {
  it('rates finished runs and failed steps, with a run-weighted median', () => {
    const k = runKpis([
      { started: 10, completed: 8, failed: 1, cancelled: 1, p50Ms: 1000, steps: 50, stepErrors: 5 },
      { started: 30, completed: 27, failed: 3, cancelled: 0, p50Ms: 4000, steps: 150, stepErrors: 5 },
      { started: 0, completed: 0, failed: 0, cancelled: 0, p50Ms: null, steps: 0, stepErrors: 0 },
    ])
    expect(k).toMatchObject({ runs: 40, completed: 35, failed: 4, cancelled: 1, steps: 200, medianMs: 4000 })
    expect(k.successRate).toBeCloseTo(0.875)
    expect(k.stepFailureRate).toBeCloseTo(0.05)
  })

  it('is null-rated with no runs', () => {
    expect(runKpis([])).toMatchObject({ runs: 0, successRate: null, stepFailureRate: null, medianMs: null })
  })
})

describe('mentionsAi', () => {
  it('finds AI words in English, romanised and our scripts, not shop talk', () => {
    expect(mentionsAi('Is this AI?')).toBe(true)
    expect(mentionsAi('are you a bot')).toBe(true)
    expect(mentionsAi('ai thaana pesuradhu')).toBe(true)
    expect(mentionsAi('I want a real person')).toBe(true)
    expect(mentionsAi('क्या आप रोबोट हो')).toBe(true)
    expect(mentionsAi('இது ரெக்கார்டிங்கா')).toBe(true)
    expect(mentionsAi('I repair sewing machines and computers')).toBe(false)
    expect(mentionsAi('main bhai, said so')).toBe(false)
    expect(mentionsAi(null)).toBe(false)
  })

  it('has no \\b, so Postgres reads the same pattern', () => {
    expect(AI_WORDS_SOURCE).not.toMatch(/\\b/)
  })
})
