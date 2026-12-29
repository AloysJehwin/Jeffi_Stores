import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn<(sql: string, values: unknown[]) => any>() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))

import { loadAnswerSpeed, loadSiteCounts, siteKpis, type SiteCounts } from '@controller/lib/outreach/kpis/sites'

const period = { from: '2026-12-01', to: '2026-12-28' }
const NONE: SiteCounts = { live: [], spendPaise: 0, answered: 0, answeredLive: 0, wishes: 0, wishesDone: 0, wishesFailed: 0 }
const call = (part: string) => h.query.mock.calls.find(c => c[0].includes(part))!
const TEST_NUMBER = 'EXISTS (SELECT 1 FROM outreach_program_state tn WHERE k.phone = ANY (tn.test_numbers))'
const ANY_WORKFLOWS_NUMBER = "EXISTS (SELECT 1 FROM workflows tw WHERE jsonb_exists(tw.settings->'testNumbers', k.phone))"
const OWN_NUMBER = /NOT EXISTS \(SELECT 1 FROM workflows tw WHERE tw\.id = \$\d+::uuid AND jsonb_exists\(tw\.settings->'testNumbers', k\.phone\)\)/
const TOUCHED_BEFORE = (at: string) => `COALESCE((SELECT max(xs.started_at) FROM workflow_steps xs WHERE xs.run_id = x.workflow_run_id AND xs.started_at <= x.created_at), x.created_at) <= ${at}`

beforeEach(() => {
  h.query.mockReset()
})

describe('siteKpis', () => {
  it("shares the period's site AI and calls over the sites that went live, with each site's own cost and time to live", () => {
    const k = siteKpis(
      {
        live: [
          { toLiveMs: 3_600_000, aiPaise: 3000, rounds: 2 },
          { toLiveMs: 7_200_000, aiPaise: 1000, rounds: 1 },
          { toLiveMs: null, aiPaise: 2000, rounds: 3 },
        ],
        spendPaise: 4500,
        answered: 10,
        answeredLive: 2,
        wishes: 4,
        wishesDone: 3,
        wishesFailed: 1,
      },
      1500
    )
    expect(k).toMatchObject({ live: 3, costPerLivePaise: 2000, spendPaise: 4500, callCostPaise: 1500, aiPerSitePaise: 2000, roundsPerSite: 2 })
    expect([k.answeredLiveRate, k.wishesDoneRate, k.toLiveP50Ms]).toEqual([0.2, 0.75, 5_400_000])
  })

  it('has no cost per site without a live site or a recorded cost, and no shares without a base', () => {
    expect(siteKpis(NONE, 900)).toMatchObject({ live: 0, costPerLivePaise: null, aiPerSitePaise: null, roundsPerSite: null, answeredLiveRate: null, wishesDoneRate: null, toLiveP50Ms: null })
    expect(siteKpis({ ...NONE, live: [{ toLiveMs: 1000, aiPaise: 0, rounds: 0 }] }, 0).costPerLivePaise).toBeNull()
  })
})

describe('loadSiteCounts', () => {
  const rows = (sql: string) => {
    if (sql.includes("kind = 'published' GROUP BY")) return [{ to_live_ms: '5400000.4', spent_inr: '12.345', rounds: 2 }, { to_live_ms: null, spent_inr: null, rounds: 0 }]
    if (sql.includes('AS spend_inr')) return [{ spend_inr: '7.5' }]
    if (sql.includes("e.kind = 'call_answered'")) return [{ answered: 6, answered_live: '2' }]
    return [{ wishes: 5, done: 3, failed: 1 }]
  }

  it("reads the period's live sites, the AI spent on sites, answered calls that led to one and the wishes", async () => {
    h.query.mockImplementation(async sql => ({ rows: rows(sql) }))
    expect(await loadSiteCounts({ workflowId: 'wf-1' }, period)).toEqual({
      live: [{ toLiveMs: 5_400_000, aiPaise: 1235, rounds: 2 }, { toLiveMs: null, aiPaise: 0, rounds: 0 }],
      spendPaise: 750,
      answered: 6,
      answeredLive: 2,
      wishes: 5,
      wishesDone: 3,
      wishesFailed: 1,
    })
    const [live, values] = call("kind = 'published' GROUP BY")
    // The site AI's total is a running one: its highest value, never a sum.
    expect(live).toContain("max(CASE WHEN jsonb_typeof(x.data->'spent_inr') = 'number' THEN (x.data->>'spent_inr')::numeric END)")
    expect(live).toContain("x.kind = 'call_answered' AND x.created_at <= f.live_at")
    expect(live).toContain(`NOT ${TEST_NUMBER}`)
    expect(values).toEqual(expect.arrayContaining(['2026-12-01', '2026-12-28', 'wf-1']))
    expect(call('AS spend_inr')[0]).toContain('GREATEST(x.upto - x.before, 0)')
    expect(call("e.kind = 'call_answered'")[0]).toContain("v.kind = 'published' AND v.created_at >= a.first_at")
    const wishes = call("e.kind = 'change_requested'")[0]
    expect(wishes).toContain('lead(e.created_at) OVER (PARTITION BY e.contact_id ORDER BY e.created_at, e.id)')
    expect(wishes).toContain("d.kind IN ('change_applied', 'build_finished')")
  })

  it("leaves out the workflow's own test numbers along with the program's", async () => {
    h.query.mockImplementation(async sql => ({ rows: rows(sql) }))
    await loadSiteCounts({ workflowId: 'wf-1' }, period)
    for (const [sql] of h.query.mock.calls) {
      expect(sql).toContain(`NOT ${TEST_NUMBER}`)
      expect(sql).toMatch(OWN_NUMBER)
    }
    // The overall view leaves out the test numbers of every workflow.
    h.query.mockClear()
    await loadSiteCounts({}, period)
    for (const [sql] of h.query.mock.calls) expect(sql).toContain(`NOT ${ANY_WORKFLOWS_NUMBER}`)
  })

  it("takes the site AI's money of failed builds too, and counts only finished builds as rounds", async () => {
    h.query.mockImplementation(async sql => ({ rows: rows(sql) }))
    await loadSiteCounts({}, period)
    const live = call("kind = 'published' GROUP BY")[0]
    expect(live).toContain("count(*) FILTER (WHERE x.kind = 'build_finished') AS rounds")
    expect(live).toContain("x.kind IN ('build_finished', 'build_failed')")
    expect(call('AS spend_inr')[0]).toContain("b.kind IN ('build_finished', 'build_failed')")
  })

  it("credits a workflow only with what came after its own first call or message to the person", async () => {
    h.query.mockImplementation(async sql => ({ rows: rows(sql) }))
    await loadSiteCounts({ workflowId: 'wf-1' }, period)
    expect(call("kind = 'published' GROUP BY")[0]).toContain(TOUCHED_BEFORE('f.live_at'))
    expect(call("e.kind = 'call_answered'")[0]).toContain(TOUCHED_BEFORE('e.created_at'))
    expect(call("e.kind = 'change_requested'")[0]).toContain(TOUCHED_BEFORE('e.created_at'))
    // What the site AI spent is a cost, not a result: it stays the contact's.
    expect(call('AS spend_inr')[0]).not.toContain('xs.started_at')
    // Without a workflow, version or owner there is no first contact to wait for.
    h.query.mockClear()
    await loadSiteCounts({ program: 'showcase-offer' }, period)
    for (const [sql] of h.query.mock.calls) expect(sql).not.toContain('workflow_steps xs')
  })

  it("counts only test numbers' sites when asked for test runs", async () => {
    h.query.mockImplementation(async sql => ({ rows: rows(sql) }))
    await loadSiteCounts({ tests: true }, period)
    for (const [sql] of h.query.mock.calls) {
      expect(sql).toContain(`(${TEST_NUMBER} OR ${ANY_WORKFLOWS_NUMBER})`)
      expect(sql).not.toContain(`NOT ${TEST_NUMBER}`)
    }
  })
})

describe('loadAnswerSpeed', () => {
  it("takes the agent's answer times from the timed answers in the calls' run logs", async () => {
    h.query.mockResolvedValue({ rows: [{ turns: '14', calls: 3, wait_p50: 812.4, wait_p90: '1640', sound_p50: null }] })
    expect(await loadAnswerSpeed({ versionId: 'v-1' }, period)).toEqual({ turns: 14, calls: 3, waitP50Ms: 812, waitP90Ms: 1640, soundP50Ms: null })
    const [sql, values] = h.query.mock.calls[0]
    expect(sql).toContain("l.kind = 'call' AND l.data->>'kind' = 'answer' AND l.data->>'callId' = c.id::text")
    expect(sql).toContain("CASE WHEN jsonb_typeof(l.data->'waitMs') = 'number' THEN (l.data->>'waitMs')::float8 END")
    expect(sql).toContain('NOT COALESCE(r.is_test OR r.is_dry, false)')
    expect(values).toContain('v-1')
  })

  it('reads test runs alone when asked', async () => {
    h.query.mockResolvedValue({ rows: [] })
    expect(await loadAnswerSpeed({ tests: true }, period)).toEqual({ turns: 0, calls: 0, waitP50Ms: null, waitP90Ms: null, soundP50Ms: null })
    expect(h.query.mock.calls[0][0]).toContain('COALESCE(r.is_test AND NOT r.is_dry, false)')
  })
})
