// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), executors: {} as Record<string, any> }))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query, connect: vi.fn() }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: vi.fn() }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ phoneBusy: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/store/triggers', () => ({ findTriggerCandidates: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes', () => ({ NODE_EXECUTORS: h.executors }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ NIL_UUID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ getWorkflowRow: vi.fn(), getVersion: vi.fn(), toWorkflow: (r: unknown) => r }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ toRun: (r: unknown) => ({ ...(r as object) }), startRun: vi.fn(), upsertWorkflowContact: vi.fn() }))

import { emitWorkflowEvent, findWaitingContactByPhone } from '@controller/lib/outreach/workflows/engine'

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
})

describe('a run parked on several events is found by any of them', () => {
  it('emitWorkflowEvent looks at the wait’s event and its events list, for this subject and event kind', async () => {
    await emitWorkflowEvent({ kind: 'custom', subjectType: 'contact', subjectId: 'c1', data: { name: 'helpdesk.closed' } })
    const [sql, params] = h.query.mock.calls[0]
    const s = String(sql).replace(/\s+/g, ' ')
    expect(s).toContain("wait->>'event' = $2")
    expect(s).toContain("wait->'events' @> to_jsonb($2::text)")
    expect(s).toContain("status = 'waiting'")
    expect(params).toEqual(['c1', 'custom'])
  })

  it('an inbound WhatsApp reply finds a contact whose run waits on it inside a wait.any', async () => {
    await findWaitingContactByPhone('9876543210')
    const s = String(h.query.mock.calls[0][0]).replace(/\s+/g, ' ')
    expect(s).toContain("w.wait->>'event' = 'whatsapp.reply'")
    expect(s).toContain(`w.wait->'events' @> '"whatsapp.reply"'::jsonb`)
    expect(s).toMatch(/\(w\.wait->>'event' = 'whatsapp\.reply' OR w\.wait->'events' @> '"whatsapp\.reply"'::jsonb\)/)
  })
})
