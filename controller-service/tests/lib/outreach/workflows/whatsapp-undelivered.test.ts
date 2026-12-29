import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), callTool: vi.fn(), buttons: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/send-refusal', () => ({ withRefusal: (fn: () => unknown) => fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/send-once', () => ({ sendOnce: (_c: unknown, _o: unknown, send: () => unknown) => send() }))
vi.mock('@controller/lib/outreach/workflows/nodes/messages', () => ({ whatsappTemplate: { execute: vi.fn() }, whatsappText: { execute: vi.fn() }, withSender: (_f: unknown, fn: () => unknown) => fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/wa-send', () => ({ sendWaButtons: (...a: unknown[]) => h.buttons(...a), sendWaMedia: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  actorOf: () => 'workflow:w1',
  at: (n: Date, m: number) => new Date(n.getTime() + m * 60_000),
  attributeMessage: async () => {},
  callTool: (...a: unknown[]) => h.callTool(...a),
  errText: (e: any) => String(e?.message || 'error'),
  minutesOf: (v: unknown, f: number) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : f),
  stopNote: () => '',
}))

import { whatsapp } from '@controller/lib/outreach/workflows/nodes/whatsapp'

const NOW = new Date('2026-12-29T06:00:00.000Z')
const STARTED = '2026-12-29T05:00:00.000Z'
const ctx = (config: Record<string, unknown>, nodes: Record<string, unknown> = {}, o: { dry?: boolean } = {}) =>
  ({
    config,
    now: NOW,
    dry: o.dry,
    allowedTools: [],
    contact: { id: 'c1', phone: '+910000000001' },
    workflow: { id: 'w1' },
    run: { id: 'r1', started_at: STARTED, steps: 2, context: { vars: {}, nodes, trigger: { data: {} } } },
    node: { id: 'decision' },
  }) as any
const failed = (data: Record<string, unknown>) => ({
  kind: 'message.failed' as const,
  subjectType: 'contact' as const,
  subjectId: 'c1',
  data: { contactId: 'c1', channel: 'whatsapp', reason: 'not on WhatsApp', reasonKey: 'not_on_whatsapp', runId: 'r1', sentAt: '2026-12-29T05:10:00.000Z', ...data },
})
const WAIT = { operation: 'wait_reply', timeoutMinutes: 60, endIfUndelivered: true }
const WATCHING = { decision: { watch: { ids: ['om-4'], whatsappOnly: true } } }

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
  h.callTool.mockResolvedValue({ ok: true, data: { mode: 'sent' } })
  h.buttons.mockResolvedValue({ ok: true, mode: 'sent', via: 'meta', messageId: 'om-5' })
})

describe('WhatsApp: end if our message does not arrive', () => {
  it('off, the waits are as before: no extra event, no lookup', async () => {
    expect(await whatsapp.execute(ctx({ operation: 'wait_reply', timeoutMinutes: 60 }))).toEqual({ kind: 'wait', wait: { event: 'whatsapp.reply', match: {}, timeoutAt: '2026-12-29T07:00:00.000Z' } })
    expect(await whatsapp.resume!(ctx({ operation: 'wait_reply' }), 'timeout')).toEqual({ port: 'out', output: { route: 'timeout', reply: '', button: '', timedOut: true, hasMedia: false, media: [], mediaUrl: '', mediaKind: '' } })
    expect(await whatsapp.resume!(ctx({ operation: 'wait_reply' }, WATCHING), failed({ messageId: 'om-4' }))).toEqual({ keepWaiting: true })
    expect(h.query).not.toHaveBeenCalled()
  })

  it('on, a reply-wait is about the newest message to them and also hears it fail', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'om-4' }] })
    expect(await whatsapp.execute(ctx(WAIT))).toEqual({
      kind: 'wait',
      wait: { event: 'whatsapp.reply', events: ['message.failed'], match: {}, timeoutAt: '2026-12-29T07:00:00.000Z' },
      output: { watch: { ids: ['om-4'], whatsappOnly: true } },
    })
    expect(h.query.mock.calls[0][1]).toEqual(['c1', 'r1', STARTED])
  })

  it('its message failing takes the error exit with the reason in words; any other failure keeps it waiting', async () => {
    expect(await whatsapp.resume!(ctx(WAIT, WATCHING), failed({ messageId: 'om-3' }))).toEqual({ keepWaiting: true })
    expect(await whatsapp.resume!(ctx(WAIT, WATCHING), failed({ messageId: 'om-4', channel: 'sms' }))).toEqual({ keepWaiting: true })
    expect(await whatsapp.resume!(ctx(WAIT, WATCHING), failed({ messageId: 'om-4', providerError: '(#131026) Message undeliverable' }))).toEqual({
      port: 'error',
      output: {
        ok: false,
        sent: true,
        error: 'not on WhatsApp',
        reasonKey: 'not_on_whatsapp',
        failedMessageId: 'om-4',
        failedSeen: ['om-4'],
        channel: 'whatsapp',
        template: null,
        providerError: '(#131026) Message undeliverable',
        timedOut: false,
        hasMedia: false,
        media: [],
        mediaUrl: '',
        mediaKind: '',
      },
    })
  })

  it('a message that failed before the wait takes the error exit at once', async () => {
    h.query
      .mockResolvedValueOnce({ rows: [{ id: 'om-4' }] })
      .mockResolvedValueOnce({ rows: [{ data: failed({ messageId: 'om-4', undelivered: true, reason: 'not delivered: phone off or no WhatsApp', reasonKey: 'undelivered' }).data }] })
    expect(await whatsapp.execute(ctx(WAIT))).toMatchObject({ kind: 'next', port: 'error', output: { error: 'not delivered: phone off or no WhatsApp', undelivered: true, failedMessageId: 'om-4' } })
  })

  it('at the timeout a failure the wait missed still takes the error exit; without one it is a timeout', async () => {
    expect(await whatsapp.resume!(ctx(WAIT, WATCHING), 'timeout')).toMatchObject({ port: 'out', output: { route: 'timeout', timedOut: true } })
    h.query.mockResolvedValueOnce({ rows: [{ data: failed({ messageId: 'om-4', reason: 'blocked us', reasonKey: 'blocked' }).data }] })
    expect(await whatsapp.resume!(ctx(WAIT, WATCHING), 'timeout')).toMatchObject({ port: 'error', output: { error: 'blocked us' } })
    expect(await whatsapp.resume!(ctx(WAIT, WATCHING, { dry: true }), 'timeout')).toMatchObject({ port: 'out' })
  })

  it('send and wait keeps the buttons message id, or when a text went', async () => {
    const b: any = await whatsapp.execute(ctx({ operation: 'send_and_wait', text: 'Shall we go ahead?', buttons: ['Yes', 'No'], endIfUndelivered: true }))
    expect(b.wait.events).toEqual(['message.failed'])
    expect(b.output.watch).toEqual({ ids: ['om-5'], whatsappOnly: true })
    const t: any = await whatsapp.execute(ctx({ operation: 'send_and_wait', text: 'Shall we go ahead?', endIfUndelivered: true }))
    expect(t.output.watch).toEqual({ sentAt: ['2026-12-29T05:59:59.000Z'], unattributed: true, whatsappOnly: true })
    const late = failed({ messageId: 'om-6', runId: null, sentAt: '2026-12-29T06:00:01.000Z' })
    expect(await whatsapp.resume!(ctx({ operation: 'send_and_wait', endIfUndelivered: true }, { decision: t.output }), late)).toMatchObject({ port: 'error', output: { failedMessageId: 'om-6' } })
  })
})

describe('WhatsApp: a reply that carries files', () => {
  const reply = (data: Record<string, unknown>) => ({ kind: 'whatsapp.reply' as const, subjectType: 'contact' as const, subjectId: 'c1', data })
  const PHOTO = { kind: 'image', mime: 'image/jpeg', url: '/api/admin/ecom/outreach/contacts/c1/media/f1', name: 'photo-1.jpg' }
  const photoOnly = { text: '', messageId: 'w7', hasMedia: true, media: [PHOTO], mediaUrl: PHOTO.url, mediaKind: 'image' }

  it('a photo alone answers a step without buttons, and the item carries the files', async () => {
    const output = { text: '', timedOut: false, hasMedia: true, messageId: 'w7', media: [PHOTO], mediaUrl: PHOTO.url, mediaKind: 'image', route: 'reply', reply: '', button: '' }
    expect(await whatsapp.resume!(ctx({ operation: 'wait_reply' }), reply(photoOnly))).toEqual({ port: 'out', output })
    // A question sent as plain text has no buttons either.
    expect(await whatsapp.resume!(ctx({ operation: 'send_and_wait' }, { decision: { sent: true, buttons: [] } }), reply(photoOnly))).toEqual({ port: 'out', output })
  })

  it('with buttons a photo alone answers nothing: the wait goes on', async () => {
    expect(await whatsapp.resume!(ctx({ operation: 'send_and_wait' }, { decision: { sent: true, buttons: ['Yes', 'No'] } }), reply(photoOnly))).toEqual({ keepWaiting: true, progress: { strays: 1, lastText: '' } })
  })

  it('a shared place passes on with the reply, and an event without files gets empty media fields', async () => {
    const location = { lat: 12.97, lng: 77.59, name: 'Test Bakery' }
    expect(await whatsapp.resume!(ctx({ operation: 'wait_reply' }), reply({ text: 'here', messageId: 'w8', location }))).toEqual({
      port: 'out',
      output: { text: 'here', timedOut: false, hasMedia: false, messageId: 'w8', media: [], mediaUrl: '', mediaKind: '', location, route: 'reply', reply: 'here', button: '' },
    })
  })
})
