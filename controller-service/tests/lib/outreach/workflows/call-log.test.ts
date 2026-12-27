// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))

import { activityLines, appendCallLog, dialFailureLine, dialingLine, endLine, maskCallText, turnLines } from '@controller/lib/outreach/workflows/call-log'

const CALL = '11111111-1111-4111-8111-111111111111'
const LINK = { workflow_run_id: 'r1', workflow_id: 'w1', workflow_seq: 3, workflow_node_id: 'n', answered_at: '2026-12-02T06:00:00Z' }
const inserted = () => h.query.mock.calls.filter(c => String(c[0]).startsWith('INSERT INTO workflow_run_logs'))

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockImplementation(async (sql: string) => ({ rows: sql.startsWith('SELECT c.workflow_run_id') ? [LINK] : [] }))
})

describe('appendCallLog', () => {
  it('writes nothing for a call no workflow placed', async () => {
    h.query.mockResolvedValue({ rows: [] })
    await appendCallLog(CALL, [{ stage: 'ringing', key: 'k', message: 'Ringing' }])
    expect(inserted()).toHaveLength(0)
  })

  it('writes turns onto the step once, with the offset and numbers masked, and keeps the call id whole', async () => {
    await appendCallLog(CALL, turnLines(CALL, [{ role: 'caller', text: 'call 98765 43210 tomorrow', at: '2026-12-02T06:00:12Z' }]))
    const [sql, p] = inserted()[0]
    expect(sql).toContain('ON CONFLICT (run_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING')
    expect(p.slice(0, 6)).toEqual(['r1', 'w1', 3, 'n', 'info', 'call'])
    expect(p[6]).toBe('[0:12] Caller: call ••••3210 tomorrow')
    expect(JSON.parse(p[7])).toMatchObject({ call: 'turn', callId: CALL, offsetS: 12, role: 'caller', text: 'call ••••3210 tomorrow' })
    expect(p[7]).not.toContain('98765')
  })

  it('gives a replayed turn the same key', () => {
    const turn = { role: 'agent' as const, text: 'Hello', at: '2026-12-02T06:00:01Z' }
    expect(turnLines(CALL, [turn])[0].key).toBe(turnLines(CALL, [turn])[0].key)
    expect(turnLines(CALL, [{ ...turn, at: '2026-12-02T06:00:09Z' }])[0].key).not.toBe(turnLines(CALL, [turn])[0].key)
  })

  it('never throws', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.query.mockRejectedValue(new Error('db down'))
    await expect(appendCallLog(CALL, [{ stage: 'ringing', key: 'k', message: 'Ringing' }])).resolves.toBeUndefined()
  })
})

describe('call lines', () => {
  it('levels activity by what went wrong', () => {
    const lines = activityLines(CALL, [
      { kind: 'silence', step: 'check_in', afterS: 14, at: 'a' },
      { kind: 'llm_error', detail: 'overloaded', at: 'b' },
      { kind: 'tool_failed', tool: 'optOut', reason: 'ControllerError', at: 'c' },
      'junk',
    ])
    expect(lines.map(l => [l.level, l.message])).toEqual([
      ['warn', 'Silence for 14s: the agent checked they are there'],
      ['error', 'Language model error: overloaded'],
      ['error', 'Tool optOut did not answer: ControllerError'],
    ])
  })

  it('says how long they waited for an answer, and for a first sound when one came before it', () => {
    const answer = { kind: 'answer', waitMs: 1443, hearMs: 426, thinkMs: 838, voiceMs: 179, at: 'a' }
    const lines = activityLines(CALL, [answer, { ...answer, soundMs: 427, at: 'b' }])
    expect(lines.map(l => l.message)).toEqual([
      'Answered after 1.4 s (hearing 0.4, thinking 0.8, speaking 0.2)',
      'First sound after 0.4 s, answered after 1.4 s (hearing 0.4, thinking 0.8, speaking 0.2)',
    ])
    expect(lines[1].data).toMatchObject({ soundMs: 427, waitMs: 1443 })
  })

  it('says how the call ended, who hung up and what the provider said', () => {
    const l = endLine(CALL, { status: 'failed', reason: 'stt_error', hangupBy: 'system', providerStatus: 'completed', durationS: 83, turns: 4, hasRecording: true }, new Date())
    expect(l.level).toBe('error')
    expect(l.message).toBe('Call failed after 1:23 · ended by the system · reason: stt_error · provider: completed')
  })

  it('tells a refused dial from an unconfirmed one, and masks the dialled number', () => {
    expect(dialingLine(CALL, '+919876543210', 'exotel', 'hi').message).toBe('Dialing ••••3210 via exotel (hi)')
    expect(dialFailureLine(CALL, { message: 'exotel connect 400', refused: true, status: 502, detail: { providerCode: '21215' } })).toMatchObject({ stage: 'dial_failed', level: 'error' })
    expect(dialFailureLine(CALL, { message: 'unreachable', refused: false })).toMatchObject({ stage: 'dial_unconfirmed', level: 'warn' })
    expect(maskCallText('९८७६५ ४३२१० पर कॉल करें')).toContain('••••')
  })
})
