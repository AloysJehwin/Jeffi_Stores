import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), event: vi.fn(), refusal: vi.fn(), testNumber: vi.fn(), upsert: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: (...a: unknown[]) => h.event(...a) }))
vi.mock('@controller/lib/outreach/workflows/recipient', () => ({
  recipientRefusal: (...a: unknown[]) => h.refusal(...a),
  isTestNumber: (...a: unknown[]) => h.testNumber(...a),
  upsertRecipient: (...a: unknown[]) => h.upsert(...a),
}))

import { contactConsent } from '@controller/lib/outreach/workflows/nodes/consent'
import { saidYes } from '@controller/lib/outreach/workflows/nodes/consent-answer'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'

const NOW = new Date('2026-12-04T06:00:00.000Z')
const RAW = { consent: '{{input.whatsapp_opt_in}}', wording: 'Send me updates from Jeffi Stores on WhatsApp', source: 'Website signup form', proof: '{{input.sid}}' }
const run = (config: Record<string, unknown>, o: { raw?: Record<string, unknown>; contact?: Record<string, unknown>; run?: Record<string, unknown>; dry?: boolean } = {}) =>
  contactConsent.execute({
    config: { ...RAW, proof: 'sub-1', ...config },
    node: { id: 'n1', type: 'contact.consent', config: { ...RAW, ...o.raw } },
    now: NOW,
    dry: o.dry,
    contact: { id: 'c1', phone: '+919876543210', kind: 'lead', program: 'showcase-offer', consent_whatsapp_at: null, opted_out_at: null, status: 'new', ...o.contact },
    workflow: { id: 'w1' },
    run: { id: 'r1', is_test: false, is_dry: false, ...o.run },
  } as any) as Promise<any>
const writes = () => h.query.mock.calls.filter(c => /UPDATE outreach_contacts/.test(String(c[0])))

beforeEach(() => {
  vi.clearAllMocks()
  h.refusal.mockResolvedValue(null)
  h.query.mockResolvedValue({ rows: [{ consent_whatsapp_at: NOW }] })
})

describe('contact.consent', () => {
  it('records an explicit yes with its evidence and one consent_recorded event', async () => {
    expect(await run({ consent: 'yes' })).toEqual({ kind: 'next', port: 'yes', output: { consented: true, recorded: true, at: NOW.toISOString() } })
    const [sql, params] = writes()[0]
    expect(sql).toMatch(/consent_whatsapp_at IS NULL AND opted_out_at IS NULL/)
    expect(params[0]).toBe('c1')
    expect(JSON.parse(params[2])).toMatchObject({ via: 'workflow', workflowId: 'w1', runId: 'r1', source: 'Website signup form', proof: 'sub-1', answer: 'yes', answerFrom: '{{input.whatsapp_opt_in}}' })
    expect(h.event).toHaveBeenCalledWith('c1', 'consent_recorded', expect.objectContaining({ actor: 'workflow:w1' }))
  })

  it('anything but a clear yes takes the no exit and changes nothing', async () => {
    for (const v of ['', 'no', 'false', 'maybe', 0, null]) expect((await run({ consent: v })).port).toBe('no')
    expect(h.query).not.toHaveBeenCalled()
    expect([true, 1, 'TRUE', ' on ', 'Yes', '1'].every(saidYes)).toBe(true)
  })

  it('a fixed yes typed into the node is refused, at run time and when published', async () => {
    expect(await run({ consent: 'yes' }, { raw: { consent: 'yes' } })).toEqual({ kind: 'fail', error: 'consent_not_from_data' })
    expect(await run({ consent: true }, { raw: { consent: '{{= true }}' } })).toEqual({ kind: 'fail', error: 'consent_not_from_data' })
    const graph = (consent: string) => ({
      nodes: [
        { id: 't', type: 'trigger.manual', config: { inputs: [{ name: 'whatsapp_opt_in', type: 'text' }] }, position: { x: 0, y: 0 } },
        { id: 'n', type: 'contact.consent', config: { ...RAW, consent }, position: { x: 0, y: 0 } },
      ],
      edges: [{ id: 'e', source: 't', sourceHandle: 'out', target: 'n' }],
    })
    expect(validateGraph(graph('yes') as any).errors.some(e => e.field === 'consent')).toBe(true)
    expect(validateGraph(graph('{{input.whatsapp_opt_in}}') as any).errors.some(e => e.field === 'consent')).toBe(false)
  })

  it('never lifts an opt-out or suppression, and leaves a store customer to the store', async () => {
    h.refusal.mockResolvedValueOnce('suppressed')
    expect((await run({ consent: 'yes' })).output.reason).toBe('opted_out')
    expect((await run({ consent: 'yes' }, { contact: { opted_out_at: '2026-12-01' } })).output.reason).toBe('opted_out')
    expect((await run({ consent: 'yes' }, { contact: { kind: 'shopper' } })).output.reason).toBe('store_customer')
    expect(writes()).toHaveLength(0)
  })

  it('keeps an earlier opt-in as it was', async () => {
    const r = await run({ consent: 'yes' }, { contact: { consent_whatsapp_at: '2026-11-01T00:00:00.000Z' } })
    expect(r.output).toEqual({ consented: true, recorded: false, already: true, at: '2026-11-01T00:00:00.000Z' })
    expect(writes()).toHaveLength(0)
    expect(h.event).not.toHaveBeenCalled()
  })

  it('an opt-out that lands between the read and the write wins', async () => {
    h.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ consent_whatsapp_at: null, opted_out_at: '2026-12-04', status: 'opted_out' }] })
    expect((await run({ consent: 'yes' })).port).toBe('blocked')
    expect(h.event).not.toHaveBeenCalled()
  })

  it('a dry run picks the exit and records nothing', async () => {
    expect(await run({ consent: 'yes' }, { dry: true })).toMatchObject({ port: 'yes', output: { recorded: false, dry: true, wouldRecord: { source: 'Website signup form' } } })
    expect((await run({ consent: 'no' }, { run: { is_dry: true } })).port).toBe('no')
    expect(h.query).not.toHaveBeenCalled()
    expect(h.event).not.toHaveBeenCalled()
  })

  it('another number becomes its contact; a live test only reaches test numbers', async () => {
    h.upsert.mockResolvedValue({ id: 'c2', phone: '+919123456789', kind: 'lead', consent_whatsapp_at: null, opted_out_at: null, status: 'new' })
    await run({ consent: 'yes', to: '91234 56789' })
    expect(h.upsert).toHaveBeenCalledWith('+919123456789', { overwrite: false })
    expect(writes()[0][1][0]).toBe('c2')
    h.testNumber.mockResolvedValue(false)
    expect(await run({ consent: 'yes', to: '9123456789' }, { run: { is_test: true } })).toMatchObject({ kind: 'fail' })
    expect(await run({ consent: 'yes', to: '12' })).toEqual({ kind: 'fail', error: 'invalid_phone' })
  })

  it('needs the wording and where it came from', async () => {
    expect(await run({ consent: 'yes', wording: ' ' })).toEqual({ kind: 'fail', error: 'wording_required' })
    expect(await run({ consent: 'yes', source: '' })).toEqual({ kind: 'fail', error: 'source_required' })
  })
})
