// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), executors: {} as Record<string, any> }))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query, connect: async () => ({ query: h.query, release: () => {} }) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: vi.fn() }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ phoneHolder: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/store/triggers', () => ({ findTriggerCandidates: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes', () => ({ NODE_EXECUTORS: h.executors }))
vi.mock('@controller/lib/outreach/workflows/library/registry', () => ({ executorOf: (t: string) => h.executors[t] ?? null }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ NIL_UUID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ getWorkflowRow: vi.fn(), getVersion: vi.fn(), toWorkflow: (r: unknown) => r }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ toRun: (r: unknown) => ({ ...(r as object) }), startRun: vi.fn() }))

import { emitWorkflowEvent, findWaitingContactByPhone, followRingBack } from '@controller/lib/outreach/workflows/engine'
import { deliverEvent } from '@controller/lib/outreach/workflows/engine/events'

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
})

describe('a run parked on several events is found by any of them', () => {
  it('emitWorkflowEvent looks at the wait’s event and its events list, for this subject and event kind', async () => {
    await emitWorkflowEvent({ kind: 'custom', subjectType: 'contact', subjectId: 'c1', data: { name: 'helpdesk.closed' } })
    const [sql, params] = h.query.mock.calls.find(c => String(c[0]).includes('FROM workflow_runs'))!
    const s = String(sql).replace(/\s+/g, ' ')
    expect(s).toContain("wait->>'event' = $2")
    expect(s).toContain("wait->'events' @> to_jsonb($2::text)")
    expect(s).toContain("status = 'waiting'")
    expect(params).toEqual(['c1', 'custom'])
  })

  it('a no-subject event is matched by the run ids it carries, plus the no-subject runs', async () => {
    await emitWorkflowEvent({ kind: 'workflow.finished', subjectType: 'none', subjectId: null, data: { runId: 'child', parentRunId: 'parent', status: 'cancelled' } })
    const [sql, params] = h.query.mock.calls.find(c => String(c[0]).includes('FROM workflow_runs'))!
    const s = String(sql).replace(/\s+/g, ' ')
    expect(s).toContain("wait->'match'->>'runId' = $2::text")
    expect(s).toContain("wait->'match'->>'parentRunId' = $3::text")
    expect(s).toContain("subject_type = 'none' AND subject_id IS NULL")
    expect(params).toEqual(['workflow.finished', 'child', 'parent'])
  })

  it('stores the event first and does nothing more for a repeated dedupe key', async () => {
    await emitWorkflowEvent({ kind: 'custom', subjectType: 'contact', subjectId: 'c1', data: {}, dedupeKey: 'k1' })
    expect(String(h.query.mock.calls[0][0])).toContain('INSERT INTO workflow_events')
    expect(String(h.query.mock.calls[0][0])).toContain('ON CONFLICT (dedupe_key)')
    expect(h.query.mock.calls.some(c => String(c[0]).includes('FROM workflow_runs'))).toBe(false)
  })

  it('an inbound WhatsApp reply finds a contact whose run waits on it inside a wait.any', async () => {
    await findWaitingContactByPhone('9876543210')
    const s = String(h.query.mock.calls[0][0]).replace(/\s+/g, ' ')
    expect(s).toContain("w.wait->>'event' = 'whatsapp.reply'")
    expect(s).toContain(`w.wait->'events' @> '"whatsapp.reply"'::jsonb`)
    expect(s).toMatch(/\(w\.wait->>'event' = 'whatsapp\.reply' OR w\.wait->'events' @> '"whatsapp\.reply"'::jsonb\)/)
  })
})

describe('a ring-back replaces the call a step waits on', () => {
  const parked = { id: 'r1', status: 'waiting', wait: { event: 'call.ended', nodeId: 'n', match: { callId: 'c1' } }, context: { nodes: { n: { callId: 'c1', jobId: 'j' } } } }

  it('keeps the run parked, now matching the new call', async () => {
    h.query.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT * FROM workflow_runs')) return { rows: [structuredClone(parked)] }
      if (sql.startsWith('UPDATE workflow_runs SET lease_until = $2')) return { rows: [structuredClone(parked)] }
      return { rows: [], rowCount: 1 }
    })
    await followRingBack('k1', 'c1', 'c2')
    expect(h.query.mock.calls[0][1]).toEqual(['k1', 'c1'])
    const saved = h.query.mock.calls.find(c => String(c[0]).startsWith('UPDATE workflow_runs SET status = $2'))![1] as string[]
    expect(saved[1]).toBe('waiting')
    expect(JSON.parse(saved[3]).nodes.n).toEqual({ callId: 'c2', jobId: 'j' })
    expect(JSON.parse(saved[4]).match).toEqual({ callId: 'c2' })
  })

  it('a busy run is followed through the inbox: the event is stored for the call node to move its wait', async () => {
    h.query.mockImplementation(async (sql: string) => (sql.startsWith('SELECT * FROM workflow_runs') ? { rows: [structuredClone(parked)] } : { rows: [], rowCount: 0 }))
    await followRingBack('k1', 'c1', 'c2')
    const ins = h.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO workflow_events'))!
    expect(ins[1].slice(0, 5)).toEqual(['call.ringback', 'contact', 'k1', JSON.stringify({ callId: 'c1', toCallId: 'c2' }), 'ringback:c1:c2'])
  })

  it('in a parallel branch, the branch’s own wait moves to the new call', async () => {
    const forked = { ...parked, status: 'running', wait: null }
    h.query.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT r.*, b.id AS branch_id')) return { rows: [{ ...structuredClone(forked), branch_id: 'b1', branch_wait: structuredClone(parked.wait) }] }
      if (sql.startsWith('UPDATE workflow_runs SET lease_until = $2')) return { rows: [structuredClone(forked)] }
      if (sql.startsWith('SELECT * FROM workflow_run_branches')) return { rows: [{ id: 'b1', run_id: 'r1', node_id: 'n', status: 'waiting', wait: structuredClone(parked.wait) }] }
      return { rows: [], rowCount: 1 }
    })
    await followRingBack('k1', 'c1', 'c2')
    const params = (start: string) => h.query.mock.calls.find(c => String(c[0]).startsWith(start))![1] as string[]
    const branch = params('UPDATE workflow_run_branches SET node_id')
    expect([branch[0], JSON.parse(branch[3])]).toEqual(['b1', { ...parked.wait, match: { callId: 'c2' } }])
    const saved = params('UPDATE workflow_runs SET status = $2')
    expect(JSON.parse(saved[3]).nodes.n).toEqual({ callId: 'c2', jobId: 'j' })
    expect(saved[4]).toBeNull()
  })

  it('does nothing when no run and no branch waits on the call', async () => {
    await followRingBack('k1', 'c1', 'c2')
    expect(h.query).toHaveBeenCalledTimes(2)
  })
})

describe('a reply with several questions waiting for one person', () => {
  const NOW = new Date('2026-12-29T06:00:00.000Z')
  // Both runs are mid-advance, so delivery stops at the one it picked and names it.
  const row = (id: string, prefer?: Record<string, unknown>[]) => ({ id, workflow_id: 'w1', lease_until: '2026-12-29T07:00:00.000Z', wait: { event: 'whatsapp.reply', events: ['contact.stopped'], match: {}, nodeId: 'ask', timeoutAt: null, ...(prefer ? { prefer } : {}) } })
  const reply = (data: Record<string, unknown>) => deliverEvent({ kind: 'whatsapp.reply', subjectType: 'contact', subjectId: 'c1', data }, { createdAt: NOW, gate: 'none', now: NOW })

  it('goes to the question its tap or typed option belongs to, else to the newest wait', async () => {
    // Newest first, as the query orders them: a plain wait, then an older Ask with buttons.
    h.query.mockResolvedValue({ rows: [row('newer'), row('older', [{ ask: 'aaaaaaaaaaaa' }, { answer: ['yes', 'no', '1', '2'] }])] })
    expect(await reply({ text: 'Yes', buttonId: 'qaaaaaaaaaaaa.1', ask: 'aaaaaaaaaaaa', answer: 'yes' })).toEqual({ fate: 'busy', runId: 'older' })
    expect(await reply({ text: '2', answer: '2' })).toEqual({ fate: 'busy', runId: 'older' })
    expect(await reply({ text: 'Open till 9', answer: 'open till 9' })).toEqual({ fate: 'busy', runId: 'newer' })
  })

  it('their stop reaches every question waiting for them', async () => {
    const sql: string[] = []
    h.query.mockImplementation(async (q: string) => (sql.push(String(q)), String(q).includes('FROM workflow_runs WHERE subject_type') ? { rows: [{ ...row('a'), lease_until: '2026-12-29T07:00:00.000Z' }, { ...row('b'), lease_until: '2026-12-29T07:00:00.000Z' }] } : { rows: [] }))
    const d = await deliverEvent({ kind: 'contact.stopped', subjectType: 'contact', subjectId: 'c1', data: { reason: 'opted_out' } }, { createdAt: NOW, gate: 'none', now: NOW })
    // A stop is for all of them: with any one busy, the inbox tries the whole event again.
    expect(d).toEqual({ fate: 'busy', runId: 'a' })
    expect(sql.some(q => q.includes('workflow_run_branches'))).toBe(true)
  })
})
