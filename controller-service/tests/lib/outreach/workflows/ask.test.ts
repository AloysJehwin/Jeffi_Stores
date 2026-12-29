import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ choice: vi.fn(), callTool: vi.fn(), template: vi.fn(), open: vi.fn(), query: vi.fn(), event: vi.fn(), attribute: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/wa-send', () => ({ sendWaChoice: (...a: unknown[]) => h.choice(...a) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  actorOf: () => 'workflow:w1',
  at: (n: Date, m: number) => new Date(n.getTime() + m * 60_000),
  attributeMessage: async (...a: unknown[]) => h.attribute(...a),
  callTool: (...a: unknown[]) => h.callTool(...a),
  errText: (e: any) => String(e?.message || 'error'),
  minutesOf: (v: unknown, f: number) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : f),
}))
vi.mock('@controller/lib/outreach/workflows/nodes/send-once', () => ({ sendOnce: (_ctx: unknown, _o: unknown, send: () => Promise<unknown>) => send() }))
vi.mock('@controller/lib/outreach/workflows/nodes/library-send', () => ({ sendTemplate: (...a: unknown[]) => h.template(...a) }))
vi.mock('@controller/lib/outreach/workflows/nodes/messages', () => ({ withSender: (_f: unknown, fn: () => unknown) => fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/channels', () => ({ senderOf: () => undefined, since: (c: any) => new Date(c.now.getTime() - 1000) }))
vi.mock('@controller/lib/outreach/workflows/nodes/whatsapp', () => ({ granted: (c: unknown) => c }))
vi.mock('@controller/lib/outreach/send-refusal', () => ({ withRefusal: (fn: () => unknown) => fn() }))
// Only claimOf is taken from the engine: the steps it would drive are not loaded over the mocks above.
vi.mock('@controller/lib/outreach/workflows/library/registry', () => ({ executorOf: () => undefined }))
vi.mock('@controller/lib/outreach/workflows/engine/drive', () => ({ advanceRun: vi.fn() }))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ windowOpen: (...a: unknown[]) => h.open(...a) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: async (...a: unknown[]) => h.event(...a) }))

import { askKey, pickOption, preferOf, whatsappAsk } from '@controller/lib/outreach/workflows/nodes/ask'
import { askOf, askOptionId, askOptions, plainAnswer, replyKeys } from '@controller/lib/outreach/workflows/ask-keys'
import { claimOf } from '@controller/lib/outreach/workflows/engine/events'

const NOW = new Date('2026-12-29T06:00:00.000Z')
const later = (min: number) => new Date(NOW.getTime() + min * 60_000)
// The step's "failed" exit leads to a team step, as in the Showcase templates.
const ROUTED = { nodes: [], edges: [{ id: 'e1', from: 'ask_hours', fromPort: 'failed', to: 'team' }] }
const ctx = (config: Record<string, unknown>, nodes: Record<string, unknown> = {}, o: { now?: Date; dry?: boolean; contact?: Record<string, unknown>; graph?: unknown } = {}) =>
  ({ config, now: o.now ?? NOW, dry: o.dry, contact: { id: 'c1', phone: '+919876543210', status: 'contacted', ...o.contact }, workflow: { id: 'w1' }, graph: o.graph ?? ROUTED, run: { id: 'r1', steps: 4, context: { vars: {}, nodes, trigger: { data: {} } } }, node: { id: 'ask_hours' } }) as any
const reply = (data: Record<string, unknown>) => ({ kind: 'whatsapp.reply' as const, subjectType: 'contact' as const, subjectId: 'c1', data: { ...data, ...replyKeys(data.text, data.buttonId) } })

/** Parks the step and gives back what it kept, as the engine stores it on the run. */
async function parked(config: Record<string, unknown>) {
  const r: any = await whatsappAsk.execute(ctx(config))
  expect(r.kind).toBe('wait')
  return { r, nodes: { ask_hours: r.output } }
}

beforeEach(() => {
  vi.clearAllMocks()
  h.open.mockReturnValue(true)
  h.callTool.mockResolvedValue({ ok: true, data: { mode: 'sent' } })
  h.choice.mockResolvedValue({ ok: true, mode: 'sent', messageId: 'm2' })
  h.template.mockResolvedValue({ ok: true, status: 200, data: { sent: true, mode: 'sent', messageId: 't1' } })
  h.query.mockResolvedValue({ rows: [] })
})

describe('Ask on WhatsApp and wait: asking', () => {
  it('a free question inside the window goes as text and waits for a reply or their stop, until the deadline', async () => {
    const { r } = await parked({ question: 'What are your opening hours?', timeoutMinutes: 120 })
    expect(h.callTool).toHaveBeenCalledWith(expect.anything(), 'sendWhatsAppText', { text: 'What are your opening hours?' })
    expect(r.wait).toEqual({ event: 'whatsapp.reply', events: ['contact.stopped', 'message.failed'], match: {}, timeoutAt: later(120).toISOString() })
    expect(r.output).toMatchObject({ kind: 'free', via: 'question', questionSent: true, saveAs: 'ask_hours', sent: true })
  })

  it('buttons and lists carry the question key in their reply ids, and the wait claims its own taps and typed options', async () => {
    const { r } = await parked({ question: 'Open on Sundays?', answerType: 'buttons', options: ['Yes', 'No', 'Yes', 'Only mornings please'] })
    const key = askKey(ctx({}))
    const [, body, choice, ids] = h.choice.mock.calls[0]
    expect(body).toBe('Open on Sundays?')
    expect(choice).toEqual({ kind: 'buttons', labels: ['Yes', 'No', 'Only mornings please'.slice(0, 20)] })
    expect(ids(0)).toBe(askOptionId(key, 1))
    expect(r.wait.prefer).toEqual([{ ask: key }, { answer: ['yes', 'no', 'only mornings please', '1', '2', '3'] }])
    await whatsappAsk.execute(ctx({ question: 'Which day?', answerType: 'list', listButton: 'Pick a day', options: ['Mon', 'Tue'] }))
    expect(h.choice.mock.calls[1][2]).toEqual({ kind: 'list', labels: ['Mon', 'Tue'], button: 'Pick a day' })
  })

  it('outside the window without a template it fails and says why; nothing is sent', async () => {
    h.open.mockReturnValue(false)
    expect(await whatsappAsk.execute(ctx({ question: 'Hours?' }))).toMatchObject({ kind: 'next', port: 'failed', output: { error: 'window_closed_needs_template', sent: false } })
    expect(h.callTool).not.toHaveBeenCalled()
    expect(h.template).not.toHaveBeenCalled()
  })

  it('a refusal because they stopped takes "stopped"; any other takes "failed"', async () => {
    h.callTool.mockResolvedValueOnce({ ok: false, error: 'opted_out' })
    expect(await whatsappAsk.execute(ctx({ question: 'Hours?' }))).toMatchObject({ port: 'stopped', output: { reason: 'opted_out' } })
    h.callTool.mockResolvedValueOnce({ ok: false, error: 'no_consent' })
    expect(await whatsappAsk.execute(ctx({ question: 'Hours?' }))).toMatchObject({ port: 'failed', output: { error: 'no_consent' } })
    expect(await whatsappAsk.execute(ctx({ question: '' }))).toMatchObject({ port: 'failed', output: { error: 'no_question' } })
    expect(await whatsappAsk.execute(ctx({ question: 'Pick', answerType: 'buttons', options: [] }))).toMatchObject({ port: 'failed', output: { error: 'no_options' } })
  })
})

describe('Ask on WhatsApp and wait: the answer', () => {
  it('a tap of its own button answers with the option; another question’s tap does not pick by id', async () => {
    const { nodes } = await parked({ question: 'Open on Sundays?', answerType: 'buttons', options: ['Yes', 'No'], saveAs: 'Sunday open' })
    const key = nodes.ask_hours.key
    const r: any = await whatsappAsk.resume!(ctx({ answerType: 'buttons', options: ['Yes', 'No'] }, nodes), reply({ text: 'No', buttonId: askOptionId(key, 2), messageId: 'w1' }))
    expect(r).toMatchObject({ port: 'answered', output: { answer: 'No', option: 'No', index: 2, hasMedia: false, saved: true } })
    expect(h.query.mock.calls[0][1]).toEqual(['c1', 'sunday_open', expect.stringContaining('"answer":"No"')])
    expect(h.event).toHaveBeenCalledWith('c1', 'whatsapp_answer', expect.objectContaining({ data: expect.objectContaining({ key: 'sunday_open', option: 'No' }) }))
    expect(pickOption({ key, options: ['Yes', 'No'] }, { buttonId: askOptionId('zzzzzzzzzzzz', 1), text: 'Maybe' })).toBe(-1)
    expect(pickOption({ key, options: ['Yes', 'No'] }, { text: ' 2. ' })).toBe(1)
  })

  it('any reply answers, a voice note or picture too; option stays empty when it picks none', async () => {
    const { nodes } = await parked({ question: 'Open on Sundays?', answerType: 'buttons', options: ['Yes', 'No'] })
    const typed: any = await whatsappAsk.resume!(ctx({}, nodes), reply({ text: 'Only till 2', messageId: 'w2' }))
    expect(typed.output).toMatchObject({ answer: 'Only till 2', option: '', index: 0 })
    const voice: any = await whatsappAsk.resume!(ctx({}, nodes), reply({ text: '', hasMedia: true, messageId: 'w3' }))
    expect(voice).toMatchObject({ port: 'answered', output: { answer: '', hasMedia: true, messageId: 'w3' } })
    expect(await whatsappAsk.resume!(ctx({}, nodes), reply({ text: '  ' }))).toEqual({ keepWaiting: true })
  })

  it('their stop, or a contact that opted out meanwhile, ends it on "stopped"', async () => {
    const { nodes } = await parked({ question: 'Hours?' })
    expect(await whatsappAsk.resume!(ctx({}, nodes), { kind: 'contact.stopped', subjectType: 'contact', subjectId: 'c1', data: { reason: 'opted_out' } })).toMatchObject({ port: 'stopped', output: { reason: 'opted_out' } })
    expect(await whatsappAsk.resume!(ctx({}, nodes, { contact: { status: 'suppressed' } }), 'timeout')).toMatchObject({ port: 'stopped', output: { reason: 'suppressed' } })
    expect(h.query).not.toHaveBeenCalled()
  })
})

describe('Ask on WhatsApp and wait: the clock', () => {
  it('reminds once at its time, then waits to the deadline and takes "no answer"', async () => {
    const { r, nodes } = await parked({ question: 'Hours?', timeoutMinutes: 600, remindAfterMinutes: 120, reminder: 'Just checking: what are your hours?' })
    expect(r.wait.timeoutAt).toBe(later(120).toISOString())
    h.callTool.mockClear()
    const again: any = await whatsappAsk.resume!(ctx({ reminder: 'Just checking: what are your hours?' }, nodes, { now: later(120) }), 'timeout')
    expect(h.callTool).toHaveBeenCalledWith(expect.anything(), 'sendWhatsAppText', { text: 'Just checking: what are your hours?' })
    expect(again).toMatchObject({ kind: 'wait', wait: { timeoutAt: later(600).toISOString() }, output: { reminded: true } })
    expect(await whatsappAsk.resume!(ctx({}, { ask_hours: again.output }, { now: later(600) }), 'timeout')).toMatchObject({ port: 'no_answer', output: { reason: 'timeout', reminded: true } })
  })

  it('with the chat closed by reminder time the template goes again; without one the wait just runs on', async () => {
    const { nodes } = await parked({ question: 'Hours?', timeoutMinutes: 600, remindAfterMinutes: 120, template: 'details_needed' })
    h.open.mockReturnValue(false)
    const r1: any = await whatsappAsk.resume!(ctx({ template: 'details_needed' }, nodes, { now: later(120) }), 'timeout')
    expect(h.template).toHaveBeenCalledWith(expect.anything(), 'whatsapp', 'details_needed', {}, undefined, undefined)
    expect(r1.output).toMatchObject({ reminded: true, remindedAt: later(120).toISOString() })
    const r2: any = await whatsappAsk.resume!(ctx({}, nodes, { now: later(120) }), 'timeout')
    expect(r2.output).toMatchObject({ reminded: true, reminderError: 'window_closed' })
  })
})

describe('Ask on WhatsApp and wait: a closed chat', () => {
  it('the template opens it, their first reply brings the question, and its answer ends the wait', async () => {
    h.open.mockReturnValue(false)
    const { r, nodes } = await parked({ question: 'Open on Sundays?', answerType: 'buttons', options: ['Yes', 'No'], template: 'chat/start', params: { '1': 'Asha', button: 'x' }, timeoutMinutes: 60 })
    expect(h.template).toHaveBeenCalledWith(expect.anything(), 'whatsapp', 'chat/start', { '1': 'Asha' }, 'x', undefined)
    expect(r.output).toMatchObject({ via: 'template', questionSent: false })
    h.open.mockReturnValue(true)
    const next: any = await whatsappAsk.resume!(ctx({ answerType: 'buttons', options: ['Yes', 'No'] }, nodes, { now: later(30) }), reply({ text: 'Hi, tell me' }))
    expect(h.choice).toHaveBeenCalledTimes(1)
    expect(next).toMatchObject({ kind: 'wait', wait: { timeoutAt: later(90).toISOString() }, output: { questionSent: true, openerReply: 'Hi, tell me' } })
    expect(await whatsappAsk.resume!(ctx({}, { ask_hours: next.output }), reply({ text: 'yes' }))).toMatchObject({ port: 'answered', output: { option: 'Yes' } })
  })

  it('a template that asks the question itself goes even inside the window, and their reply is the answer', async () => {
    const { r, nodes } = await parked({ question: 'Details we still need', template: 'details_needed', templateAsks: true })
    expect(h.callTool).not.toHaveBeenCalled()
    expect(r.output).toMatchObject({ via: 'template', questionSent: true })
    expect(await whatsappAsk.resume!(ctx({}, nodes), reply({ text: 'We open 9 to 8, closed Sunday' }))).toMatchObject({ port: 'answered', output: { answer: 'We open 9 to 8, closed Sunday' } })
  })
})

describe('Ask on WhatsApp and wait: a question that does not arrive', () => {
  const failure = (data: Record<string, unknown>) => ({
    kind: 'message.failed' as const,
    subjectType: 'contact' as const,
    subjectId: 'c1',
    data: { contactId: 'c1', channel: 'whatsapp', kind: 'text', reason: 'not on WhatsApp', reasonKey: 'not_on_whatsapp', providerError: '(#131026) Message undeliverable', runId: 'r1', sentAt: NOW.toISOString(), ...data },
  })

  it('keeps its own message ids, or when a text went, and listens for their failure', async () => {
    const { r } = await parked({ question: 'Open on Sundays?', answerType: 'buttons', options: ['Yes', 'No'] })
    expect(r.wait.events).toEqual(['contact.stopped', 'message.failed'])
    expect(r.output).toMatchObject({ sentIds: ['m2'], sentTimes: [] })
    expect((await parked({ question: 'Hours?' })).r.output).toMatchObject({ sentIds: [], sentTimes: ['2026-12-29T05:59:59.000Z'] })
    h.open.mockReturnValue(false)
    expect((await parked({ question: 'Hours?', template: 'chat/start' })).r.output).toMatchObject({ sentIds: ['t1'] })
  })

  it('its own failed message ends the wait on "failed" with the reason in words', async () => {
    const { nodes } = await parked({ question: 'Open on Sundays?', answerType: 'buttons', options: ['Yes', 'No'] })
    const r: any = await whatsappAsk.resume!(ctx({}, nodes), failure({ messageId: 'm2' }))
    expect(r).toMatchObject({
      port: 'failed',
      output: { ok: false, sent: true, answer: '', error: 'not on WhatsApp', reasonKey: 'not_on_whatsapp', failedMessageId: 'm2', failedSeen: ['m2'], channel: 'whatsapp', providerError: '(#131026) Message undeliverable' },
    })
    expect(h.query).not.toHaveBeenCalled()
  })

  it('a text is matched by when it went; a later message, another run or an SMS keeps it waiting', async () => {
    const { nodes } = await parked({ question: 'Hours?' })
    expect(await whatsappAsk.resume!(ctx({}, nodes), failure({ messageId: 'o9', sentAt: later(5).toISOString() }))).toEqual({ keepWaiting: true })
    expect(await whatsappAsk.resume!(ctx({}, nodes), failure({ messageId: 'o8', runId: 'r2' }))).toEqual({ keepWaiting: true })
    expect(await whatsappAsk.resume!(ctx({}, nodes), failure({ messageId: 'o7', channel: 'sms' }))).toEqual({ keepWaiting: true })
    const r: any = await whatsappAsk.resume!(ctx({}, nodes), failure({ messageId: 'o6', undelivered: true, reason: 'not delivered: phone off or no WhatsApp', reasonKey: 'undelivered' }))
    expect(r).toMatchObject({ port: 'failed', output: { error: 'not delivered: phone off or no WhatsApp', reasonKey: 'undelivered', undelivered: true } })
  })

  it('a failure another step already acted on is not acted on again; a dry run never ends on one', async () => {
    const { nodes } = await parked({ question: 'Open on Sundays?', answerType: 'buttons', options: ['Yes', 'No'] })
    expect(await whatsappAsk.resume!(ctx({}, { ...nodes, earlier: { failedMessageId: 'm2' } }), failure({ messageId: 'm2' }))).toEqual({ keepWaiting: true })
    expect(await whatsappAsk.resume!(ctx({}, {}, { dry: true }), failure({ messageId: 'm2' }))).toEqual({ keepWaiting: true })
  })

  it('at its reminder time a failure the wait missed ends it on "failed" and no reminder goes', async () => {
    const { nodes } = await parked({ question: 'Open on Sundays?', answerType: 'buttons', options: ['Yes', 'No'], timeoutMinutes: 600, remindAfterMinutes: 120 })
    h.choice.mockClear()
    h.query.mockResolvedValueOnce({ rows: [{ data: failure({ messageId: 'm2', reason: 'blocked us', reasonKey: 'blocked' }).data }] })
    const r: any = await whatsappAsk.resume!(ctx({}, nodes, { now: later(120) }), 'timeout')
    expect(r).toMatchObject({ port: 'failed', output: { error: 'blocked us', failedMessageId: 'm2' } })
    expect(h.query.mock.calls[0][0]).toContain("kind = 'message.failed'")
    expect(h.query.mock.calls[0][1][0]).toBe('c1')
    expect(h.choice).not.toHaveBeenCalled()
  })

  it('with nothing on "failed" (published before that branch) a failure keeps it waiting and the reminder goes as before', async () => {
    const { nodes } = await parked({ question: 'Open on Sundays?', answerType: 'buttons', options: ['Yes', 'No'], timeoutMinutes: 600, remindAfterMinutes: 120 })
    const bare = { nodes: [], edges: [{ id: 'e1', from: 'ask_hours', fromPort: 'answered', to: 'next' }] }
    expect(await whatsappAsk.resume!(ctx({}, nodes, { graph: bare }), failure({ messageId: 'm2' }))).toEqual({ keepWaiting: true })
    h.query.mockClear()
    const r: any = await whatsappAsk.resume!(ctx({ question: 'Open on Sundays?', answerType: 'buttons', options: ['Yes', 'No'] }, nodes, { now: later(120), graph: bare }), 'timeout')
    expect(r.port).not.toBe('failed')
    expect(h.query.mock.calls.some((c: unknown[]) => String(c[0]).includes("kind = 'message.failed'"))).toBe(false)
  })
})

describe('Ask on WhatsApp and wait: dry runs', () => {
  it('a dry run (parked on the description of the send) still picks the option from the config and keeps nothing', async () => {
    const r: any = await whatsappAsk.resume!(ctx({ question: 'Sundays?', answerType: 'buttons', options: ['Yes', 'No'] }, { ask_hours: { dry: true, wouldSend: {} } }, { dry: true }), reply({ text: '2' }))
    expect(r).toMatchObject({ port: 'answered', output: { option: 'No', saved: false } })
    expect(h.query).not.toHaveBeenCalled()
    expect(await whatsappAsk.resume!(ctx({}, {}, { dry: true }), 'timeout')).toMatchObject({ port: 'no_answer' })
  })
})

describe('routing an answer among several waiting questions', () => {
  const ask = (key: string, options: string[]) => ({ event: 'whatsapp.reply' as const, match: {}, nodeId: 'n', timeoutAt: null, prefer: preferOf({ key, options }) })
  const plainWait = { event: 'whatsapp.reply' as const, match: {}, nodeId: 'n', timeoutAt: null }

  it('a tap goes to its own question, a typed option to the question that offered it, anything else to the newest', () => {
    const a = ask('aaaaaaaaaaaa', ['Yes', 'No'])
    const b = ask('bbbbbbbbbbbb', ['Mon', 'Tue'])
    const tap = { ...replyKeys('Yes', askOptionId('aaaaaaaaaaaa', 1)) }
    expect(claimOf(a, tap)).toBe(0)
    expect(claimOf(b, tap)).toBeGreaterThan(1)
    expect(claimOf(b, replyKeys('tue', null))).toBe(1)
    expect(claimOf(a, replyKeys('tue', null))).toBeGreaterThan(1)
    expect(claimOf(plainWait, replyKeys('tue', null))).toBe(claimOf(a, replyKeys('hello', null)))
  })

  it('keys and plain answers', () => {
    expect(askOf(askOptionId('abc123def456', 10))).toEqual({ key: 'abc123def456', n: 10 })
    expect(askOf('b1')).toBeNull()
    expect(plainAnswer('  “Yes!”  ')).toBe('yes')
    expect(replyKeys('No', 'b2')).toEqual({ answer: 'no' })
    expect(askOptions('list', Array.from({ length: 12 }, (_, i) => `Row ${i}`))).toHaveLength(10)
    expect(askOptions('free', ['x'])).toEqual([])
  })
})
