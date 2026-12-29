import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ lib: vi.fn(), media: vi.fn(), buttons: vi.fn(), attribute: vi.fn(), mail: vi.fn(), notify: vi.fn(), bell: vi.fn(), callTool: vi.fn(), sender: vi.fn(), aiChat: vi.fn(), query: vi.fn(), startRun: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/wa-send', () => ({ sendWaMedia: (...a: unknown[]) => h.media(...a), sendWaButtons: (...a: unknown[]) => h.buttons(...a) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  actorOf: () => 'workflow:w1',
  at: (n: Date, m: number) => new Date(n.getTime() + m * 60_000),
  attributeMessage: (...a: unknown[]) => h.attribute(...a),
  callTool: (...a: unknown[]) => h.callTool(...a),
  fromTool: (o: { ok: boolean }) => ({ kind: 'next', port: o.ok ? 'ok' : 'error', output: o }),
  errText: (e: any) => String(e?.message || 'error'),
  minutesOf: (v: unknown, f: number) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : f),
  stopNote: (c: any) => (c.contact?.opted_out_at ? 'They asked not to be contacted again. ' : ''),
}))
vi.mock('@controller/lib/outreach/workflows/nodes/send-once', () => ({ sendOnce: (_ctx: unknown, _o: unknown, send: () => Promise<unknown>) => send() }))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ withWaSender: (s: unknown, fn: () => unknown) => (h.sender(s), fn()), sendLibraryTemplate: (...a: unknown[]) => h.lib(...a) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: (...a: unknown[]) => h.startRun(...a) }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: (...a: unknown[]) => h.aiChat(...a) }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ deniesBeingAi: () => false, sendQuota: async () => null }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: async () => null }))
vi.mock('@controller/lib/outreach/agent/wa-lines', () => ({ transcript: async () => [] }))
vi.mock('@controller/lib/outreach/prompt', () => ({ asLanguage: (l: string) => l || 'en', LINES: { en: { aiAnswer: 'AI' }, hi: { aiAnswer: 'AI' } } }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: (...a: unknown[]) => h.mail(...a) }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: (...a: unknown[]) => h.bell(...a) }))

import { buttonLabels, emailSend, notifyStaff, pickButton, whatsappButtons, whatsappMedia } from '@controller/lib/outreach/workflows/nodes/channels'
import { aiRespond, smsTemplate, whatsappTemplate, whatsappText } from '@controller/lib/outreach/workflows/nodes/messages'
import { messageFromMatches, startMessageTriggeredRuns } from '@controller/lib/outreach/workflows/nodes/triggers'
import { humanApproval } from '@controller/lib/outreach/workflows/nodes/people'

const NOW = new Date('2026-12-02T06:00:00.000Z')
const ctx = (config: Record<string, unknown>, nodes: Record<string, unknown> = {}) =>
  ({ config, now: NOW, contact: { id: 'c1', phone: '+919876543210' }, workflow: { id: 'w1' }, run: { id: 'r1', steps: 4, context: { vars: {}, nodes, trigger: { data: {} } } }, node: { id: 'n' } }) as any
const reply = (data: Record<string, unknown>) => ({ kind: 'whatsapp.reply' as const, subjectType: 'contact' as const, subjectId: 'c1', data })

beforeEach(() => {
  vi.clearAllMocks()
  h.media.mockResolvedValue({ ok: true, mode: 'sent', messageId: 'm1' })
  h.buttons.mockResolvedValue({ ok: true, mode: 'sent', messageId: 'm2', via: 'meta' })
  h.lib.mockResolvedValue({ ok: true, mode: 'sent', messageId: 'lib1', providerMessageId: null })
})
afterEach(() => vi.unstubAllEnvs())

describe('whatsapp.template and whatsapp.text: Send from', () => {
  beforeEach(() => h.callTool.mockResolvedValue({ ok: true, data: {} }))

  it('platform runs the send under the ecom number, store under the customer number', async () => {
    await whatsappText.execute(ctx({ text: 'hi', from: 'platform' }))
    await whatsappTemplate.execute(ctx({ template: 'site_live', from: 'store' }))
    expect(h.sender.mock.calls.map(c => c[0])).toEqual(['ecom', 'customer'])
    expect(h.callTool).toHaveBeenCalledWith(expect.anything(), 'sendWhatsAppText', { text: 'hi' })
  })

  it('sends any library template with its {{n}} values; the tool keeps the few it fills, by contact', async () => {
    const vars = { '1': 'Asha', '2': 'order JS-1' }
    expect(await whatsappTemplate.execute(ctx({ template: 'chat/start', variables: vars }))).toMatchObject({ port: 'ok', output: { ok: true, data: { messageId: 'lib1', sent: true } } })
    expect(h.lib).toHaveBeenLastCalledWith(expect.any(String), { channel: 'whatsapp', slug: 'chat/start', variables: vars, actor: 'workflow:w1' }, expect.any(Date))
    await smsTemplate.execute(ctx({ template: 'order/shipped', variables: vars }))
    expect(h.lib).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ channel: 'sms', slug: 'order/shipped' }), expect.any(Date))
    h.lib.mockResolvedValueOnce({ ok: false, reason: 'no_consent' })
    expect(await whatsappTemplate.execute(ctx({ template: 'chat/start' }))).toMatchObject({ port: 'error', output: { ok: false, error: 'no_consent' } })
    expect(h.callTool).not.toHaveBeenCalled()
    await whatsappTemplate.execute(ctx({ template: 'details_needed', variables: { missing: 'hours, menu' } }))
    expect(h.callTool).toHaveBeenCalledWith(expect.anything(), 'sendWhatsAppTemplate', { template: 'details_needed', missing: ['hours', 'menu'] })
  })

  it('auto, or no choice, leaves the default rule alone', async () => {
    await whatsappText.execute(ctx({ text: 'hi', from: 'auto' }))
    await whatsappText.execute(ctx({ text: 'hi' }))
    expect(h.sender).not.toHaveBeenCalled()
    expect(h.callTool).toHaveBeenCalledTimes(2)
  })
})

describe('ai.respond', () => {
  const c = (trigger: Record<string, unknown>, config: Record<string, unknown> = { instruction: 'say hi' }) => {
    const x = ctx(config)
    x.run.context.trigger.data = trigger
    x.contact = { id: 'c1', phone: '+919876543210', owner_name: null, language: 'hi' }
    return x
  }
  beforeEach(() => {
    h.aiChat.mockResolvedValue({ content: 'Namaste' })
    h.callTool.mockResolvedValue({ ok: true, data: {} })
  })

  it('addresses the person named in the input, not a contact column, and uses the configured language', async () => {
    await aiRespond.execute(c({ owner_name: 'Asha', business_name: 'Sweet House' }, { instruction: 'say hi', language: 'ta' }))
    const system = h.aiChat.mock.calls[0][0].messages[0].content as string
    expect(system).toContain('to Asha for a business')
    expect(system).toContain('code "ta"')
  })

  it('falls back to the business name, then to a customer, and to the contact language', async () => {
    await aiRespond.execute(c({ business_name: 'Sweet House' }))
    expect(h.aiChat.mock.calls[0][0].messages[0].content).toContain('to Sweet House for a business')
    await aiRespond.execute(c({}))
    const system = h.aiChat.mock.calls[1][0].messages[0].content as string
    expect(system).toContain('to a customer for a business')
    expect(system).toContain('code "hi"')
  })
})

describe('whatsapp.media', () => {
  it('sends the media with its caption and ties the message to the run', async () => {
    const r = await whatsappMedia.execute(ctx({ mediaKind: 'document', url: 'https://cdn.example.com/menu.pdf', caption: ' Our menu ', filename: 'menu.pdf' }))
    expect(h.media).toHaveBeenCalledWith(expect.anything(), { kind: 'document', url: 'https://cdn.example.com/menu.pdf', caption: 'Our menu', filename: 'menu.pdf' }, 'workflow:w1', NOW, undefined)
    expect(h.attribute).toHaveBeenCalled()
    expect(r).toEqual({ kind: 'next', port: 'ok', output: { ok: true, sent: true, mode: 'sent', messageId: 'm1' } })
  })

  it('"Send from" picks the number: platform is ecom, store is customer, auto leaves the default', async () => {
    const url = 'https://x.example.com/a.jpg'
    await whatsappMedia.execute(ctx({ url, from: 'platform' }))
    await whatsappMedia.execute(ctx({ url, from: 'store' }))
    await whatsappMedia.execute(ctx({ url, from: 'auto' }))
    expect(h.media.mock.calls.map(c => c[4])).toEqual(['ecom', 'customer', undefined])
    await whatsappButtons.execute(ctx({ body: 'Q', buttons: ['Yes'], from: 'platform' }))
    expect(h.buttons.mock.calls[0][5]).toBe('ecom')
  })

  it('anything but a document, a video or an audio file is an image', async () => {
    await whatsappMedia.execute(ctx({ mediaKind: 'sticker', url: 'https://x.example.com/a.jpg' }))
    expect(h.media.mock.calls[0][1].kind).toBe('image')
  })

  it('takes the error exit for a link that is not https, a refusal, or a throw', async () => {
    expect(await whatsappMedia.execute(ctx({ url: 'http://x.example.com/a.jpg' }))).toMatchObject({ port: 'error', output: { error: 'invalid_url' } })
    expect(await whatsappMedia.execute(ctx({ url: 'javascript:alert(1)' }))).toMatchObject({ port: 'error' })
    expect(h.media).not.toHaveBeenCalled()
    h.media.mockResolvedValueOnce({ ok: false, error: 'window_closed' })
    expect(await whatsappMedia.execute(ctx({ url: 'https://x.example.com/a.jpg' }))).toMatchObject({ port: 'error', output: { ok: false, error: 'window_closed' } })
    expect(h.attribute).not.toHaveBeenCalled()
    h.media.mockRejectedValueOnce(new Error('provider down'))
    expect(await whatsappMedia.execute(ctx({ url: 'https://x.example.com/a.jpg' }))).toMatchObject({ port: 'error', output: { error: 'provider down' } })
  })
})

describe('whatsapp.buttons', () => {
  it('cleans the labels: at most 3, 20 characters, distinct ignoring case', () => {
    expect(buttonLabels([' Yes ', 'yes', 'No', '', 'A very long button label indeed', 'Maybe', 'Extra'])).toEqual(['Yes', 'No', 'A very long button l'])
    expect(buttonLabels('nope')).toEqual([])
  })

  it('asks the question and waits for a reply', async () => {
    const r = await whatsappButtons.execute(ctx({ body: 'Happy?', buttons: ['Yes', 'No'], timeoutMinutes: 30 }))
    expect(h.buttons).toHaveBeenCalledWith(expect.anything(), 'Happy?', ['Yes', 'No'], 'workflow:w1', NOW, undefined)
    expect(r).toEqual({
      kind: 'wait',
      wait: { event: 'whatsapp.reply', match: {}, timeoutAt: '2026-12-02T06:30:00.000Z' },
      output: { sent: true, mode: 'sent', via: 'meta', messageId: 'm2', buttons: ['Yes', 'No'] },
    })
  })

  it('takes the timeout exit when the question could not be sent, never an answer nobody gave', async () => {
    h.buttons.mockResolvedValueOnce({ ok: false, error: 'window_closed' })
    expect(await whatsappButtons.execute(ctx({ body: 'Happy?', buttons: ['Yes'] }))).toEqual({ kind: 'next', port: 'timeout', output: { sent: false, error: 'window_closed' } })
    h.buttons.mockRejectedValueOnce(new Error('down'))
    expect(await whatsappButtons.execute(ctx({ body: 'Happy?', buttons: ['Yes'] }))).toMatchObject({ port: 'timeout', output: { sent: false, error: 'down' } })
  })

  it('fails the run for a node with no question or no buttons', async () => {
    expect(await whatsappButtons.execute(ctx({ body: '', buttons: ['Yes'] }))).toEqual({ kind: 'fail', error: 'no_question' })
    expect(await whatsappButtons.execute(ctx({ body: 'Q', buttons: [] }))).toEqual({ kind: 'fail', error: 'no_buttons' })
    expect(h.buttons).not.toHaveBeenCalled()
  })

  it('pickButton reads the tapped id, then the label, then the number', () => {
    const l = ['Great', 'Okay', 'Not good']
    expect(pickButton(l, { buttonId: 'b3', text: 'whatever' })).toBe(2)
    expect(pickButton(l, { buttonId: 'b4', text: 'Okay' })).toBe(1)
    expect(pickButton(l, { text: ' great ' })).toBe(0)
    expect(pickButton(l, { text: '2' })).toBe(1)
    expect(pickButton(l, { text: '2.' })).toBe(1)
    expect(pickButton(['A'], { text: '2' })).toBe(-1)
    expect(pickButton(l, { text: 'what is this?' })).toBe(-1)
    expect(pickButton(l, {})).toBe(-1)
  })

  const parked = { n: { buttons: ['Great', 'Okay', 'Not good'], sent: true } }

  it('exits by the button tapped', async () => {
    expect(await whatsappButtons.resume!(ctx({}, parked), reply({ text: 'Not good', buttonId: 'b3', messageId: 'w1' }))).toEqual({ port: 'Not good', output: { button: 'Not good', index: 2, text: 'Not good', messageId: 'w1' } })
    expect(await whatsappButtons.resume!(ctx({}, parked), reply({ text: '1' }))).toMatchObject({ port: 'Great' })
  })

  it('keeps waiting through an answer that is none of the buttons, counting it', async () => {
    expect(await whatsappButtons.resume!(ctx({}, parked), reply({ text: 'Where is my parcel?' }))).toEqual({ keepWaiting: true, progress: { strays: 1, lastText: 'Where is my parcel?' } })
    expect(await whatsappButtons.resume!(ctx({}, { n: { ...parked.n, strays: 2 } }), reply({ text: 'hello' }))).toMatchObject({ progress: { strays: 3 } })
  })

  it('times out', async () => {
    expect(await whatsappButtons.resume!(ctx({}, parked), 'timeout')).toEqual({ port: 'timeout', output: { timedOut: true } })
  })
})

describe('email.send', () => {
  const cfg = { to: 'ravi@example.com', subject: 'Hello', body: 'Line 1\n<b>2</b> & more' }

  it('sends through the platform mail sender with the text escaped in the html', async () => {
    h.mail.mockResolvedValue({ messageId: 'msg-1' })
    expect(await emailSend.execute(ctx(cfg))).toEqual({ kind: 'next', port: 'ok', output: { ok: true, sent: true, messageId: 'msg-1' } })
    expect(h.mail).toHaveBeenCalledWith(expect.objectContaining({ to: 'ravi@example.com', subject: 'Hello', text: cfg.body, kind: 'outreach_workflow', entityType: 'outreach_contact', entityId: 'c1', metadata: { workflowId: 'w1', runId: 'r1' } }))
    expect(h.mail.mock.calls[0][0].html).toBe('<p>Line 1<br>&lt;b&gt;2&lt;/b&gt; &amp; more</p>')
  })

  it('sends to the typed address on a run with no recipient, tied to the run', async () => {
    h.mail.mockResolvedValue({ messageId: 'msg-2' })
    const c = ctx(cfg)
    c.contact = { id: '', phone: '' }
    expect(await emailSend.execute(c)).toMatchObject({ port: 'ok', output: { sent: true } })
    expect(h.mail).toHaveBeenCalledWith(expect.objectContaining({ to: 'ravi@example.com', entityType: 'workflow_run', entityId: 'r1' }))
  })

  it('has no default recipient: an empty To is an invalid address', async () => {
    expect(await emailSend.execute(ctx({ ...cfg, to: '' }))).toMatchObject({ port: 'error', output: { error: 'invalid_email' } })
  })

  it('sends nothing while mail is switched off, and says so', async () => {
    vi.stubEnv('MAIL_DISABLED', 'true')
    expect(await emailSend.execute(ctx(cfg))).toEqual({ kind: 'next', port: 'ok', output: { ok: true, sent: false, skipped: 'mail_disabled' } })
    expect(h.mail).not.toHaveBeenCalled()
  })

  it('reports a skipped send (the sender logs it and returns no id) as not sent', async () => {
    h.mail.mockResolvedValue({})
    expect(await emailSend.execute(ctx(cfg))).toMatchObject({ port: 'ok', output: { sent: false, messageId: null } })
  })

  it('takes the error exit for a bad address, an empty message, or a send error', async () => {
    expect(await emailSend.execute(ctx({ ...cfg, to: 'not an email' }))).toMatchObject({ port: 'error', output: { error: 'invalid_email' } })
    expect(await emailSend.execute(ctx({ ...cfg, to: 'a@b.co, c@d.co' }))).toMatchObject({ port: 'error', output: { error: 'invalid_email' } })
    expect(await emailSend.execute(ctx({ ...cfg, subject: ' ' }))).toMatchObject({ port: 'error', output: { error: 'empty_message' } })
    expect(h.mail).not.toHaveBeenCalled()
    h.mail.mockRejectedValueOnce(new Error('ses down'))
    expect(await emailSend.execute(ctx(cfg))).toMatchObject({ port: 'error', output: { error: 'ses down' } })
  })
})

describe('notify.staff', () => {
  it('puts a bell notification linking to the run', async () => {
    expect(await notifyStaff.execute(ctx({ title: ' Unhappy customer ', message: 'said no', severity: 'critical' }))).toEqual({ kind: 'next', port: 'ok', output: { ok: true } })
    expect(h.bell).toHaveBeenCalledWith(expect.objectContaining({ title: 'Unhappy customer', message: 'said no', severity: 'critical', link: '/workflows/runs/r1', entityType: 'workflow_run', entityId: 'r1:n:4' }))
  })

  it('works on a run with no subject: it never reads the contact', async () => {
    const c = ctx({ title: 'Batch finished' })
    c.contact = { id: '', phone: '' }
    c.run.subject_id = null
    expect(await notifyStaff.execute(c)).toEqual({ kind: 'next', port: 'ok', output: { ok: true } })
    expect(h.bell).toHaveBeenCalledWith(expect.objectContaining({ title: 'Batch finished', link: '/workflows/runs/r1' }))
  })

  it('says first when they asked to be left alone', async () => {
    const c = ctx({ title: 'No answer', message: 'Ring them by hand.' })
    c.contact.opted_out_at = NOW.toISOString()
    await notifyStaff.execute(c)
    c.config.message = ''
    await notifyStaff.execute(c)
    expect(h.bell.mock.calls.map(([n]) => n.message)).toEqual(['They asked not to be contacted again. Ring them by hand.', 'They asked not to be contacted again.'])
  })

  it('an unknown importance is info, an empty title is an error', async () => {
    await notifyStaff.execute(ctx({ title: 'x', severity: 'dramatic' }))
    expect(h.bell.mock.calls[0][0]).toMatchObject({ severity: 'info', message: null })
    expect(await notifyStaff.execute(ctx({ title: '' }))).toMatchObject({ port: 'error', output: { error: 'no_title' } })
    h.bell.mockRejectedValueOnce(new Error('db'))
    expect(await notifyStaff.execute(ctx({ title: 'x' }))).toMatchObject({ port: 'error', output: { error: 'db' } })
  })
})

describe('human.approval', () => {
  const event = (data: Record<string, unknown>, at?: string) => ({ kind: 'approval.decided' as const, subjectType: 'contact' as const, subjectId: 'c1', data, ...(at ? { at } : {}) })
  const pending = { title: 'Refund', details: 'order JS-1', approvalsNeeded: 1, approvals: [], status: 'pending' }

  it('parks the run on this node’s decision, and rings the bell', async () => {
    const r = await humanApproval.execute(ctx({ title: 'Refund', details: 'order JS-1', approvals: 1, timeoutMinutes: 60 }))
    expect(r).toEqual({
      kind: 'wait',
      wait: { event: 'approval.decided', match: { runId: 'r1', nodeId: 'n' }, timeoutAt: '2026-12-02T07:00:00.000Z' },
      output: { status: 'pending', title: 'Refund', details: 'order JS-1', approvalsNeeded: 1, approvals: [] },
    })
    expect(h.bell).toHaveBeenCalledWith(expect.objectContaining({ title: 'Approval needed: Refund', severity: 'warning', link: '/workflows/runs/r1' }))
  })

  it('says first when they asked to be left alone', async () => {
    const c = ctx({ title: 'Refund', details: 'order JS-1' })
    c.contact.opted_out_at = NOW.toISOString()
    const details = 'They asked not to be contacted again. order JS-1'
    expect(await humanApproval.execute(c)).toMatchObject({ output: { details } })
    expect(h.bell).toHaveBeenCalledWith(expect.objectContaining({ message: details }))
  })

  it('still parks when the bell fails, and clamps the approvals needed to 1..5', async () => {
    h.bell.mockRejectedValueOnce(new Error('db'))
    expect(((await humanApproval.execute(ctx({ title: 'x', approvals: 99 }))) as any).output.approvalsNeeded).toBe(5)
    expect(((await humanApproval.execute(ctx({ title: 'x', approvals: 0 }))) as any).output.approvalsNeeded).toBe(1)
    expect(((await humanApproval.execute(ctx({ title: 'x' }))) as any).output.approvalsNeeded).toBe(1)
  })

  it('a rejection ends it at once, with who and why', async () => {
    expect(await humanApproval.resume!(ctx({}, { n: pending }), event({ decision: 'reject', by: 'admin:a1', note: 'out of policy' }))).toEqual({
      port: 'rejected',
      output: { ...pending, status: 'rejected', decidedBy: 'admin:a1', note: 'out of policy' },
    })
  })

  it('one approval is enough by default', async () => {
    const r: any = await humanApproval.resume!(ctx({}, { n: pending }), event({ decision: 'approve', by: 'admin:a1' }, '2026-12-02T06:10:00.000Z'))
    expect(r.port).toBe('approved')
    expect(r.output).toMatchObject({ status: 'approved', decidedBy: 'admin:a1', approvals: [{ by: 'admin:a1', note: null, at: '2026-12-02T06:10:00.000Z' }] })
  })

  it('counts approvals until enough, from different people only', async () => {
    const two = { ...pending, approvalsNeeded: 2 }
    const first: any = await humanApproval.resume!(ctx({}, { n: two }), event({ decision: 'approve', by: 'admin:a1' }))
    expect(first).toMatchObject({ keepWaiting: true })
    expect(first.progress.approvals).toHaveLength(1)
    const afterFirst = { ...two, approvals: first.progress.approvals }
    expect(await humanApproval.resume!(ctx({}, { n: afterFirst }), event({ decision: 'approve', by: 'admin:a1' }))).toEqual({ keepWaiting: true })
    const done: any = await humanApproval.resume!(ctx({}, { n: afterFirst }), event({ decision: 'approve', by: 'admin:a2', note: 'ok' }))
    expect(done.port).toBe('approved')
    expect(done.output.approvals.map((a: any) => a.by)).toEqual(['admin:a1', 'admin:a2'])
  })

  it('a rejection wins after an approval; an unknown decision changes nothing; timeout exits', async () => {
    const half = { ...pending, approvalsNeeded: 2, approvals: [{ by: 'admin:a1', note: null, at: 'x' }] }
    expect(await humanApproval.resume!(ctx({}, { n: half }), event({ decision: 'reject', by: 'admin:a2' }))).toMatchObject({ port: 'rejected' })
    expect(await humanApproval.resume!(ctx({}, { n: half }), event({ decision: 'maybe', by: 'admin:a2' }))).toEqual({ keepWaiting: true })
    expect(await humanApproval.resume!(ctx({}, { n: half }), 'timeout')).toMatchObject({ port: 'timeout', output: { status: 'timeout', timedOut: true } })
  })
})

describe('trigger.message: from', () => {
  it('any, or no choice, accepts every sender; otherwise the sender kind must equal it', () => {
    expect(messageFromMatches({}, 'owner')).toBe(true)
    expect(messageFromMatches({ from: 'any' }, 'shopper')).toBe(true)
    expect(messageFromMatches({ from: 'owner' }, 'owner')).toBe(true)
    expect(messageFromMatches({ from: 'owner' }, 'lead')).toBe(false)
    expect(messageFromMatches({ from: 'lead' }, undefined)).toBe(true)
    expect(messageFromMatches({ from: 'shopper' }, 'lead')).toBe(false)
  })

  const graph = (config: Record<string, unknown>) => ({ nodes: [{ id: 't', type: 'trigger.message', config }] })

  it('starts only the workflows whose filters accept the message and the sender, with no audience in the query', async () => {
    h.query.mockResolvedValue({ rows: [{ id: 'wa', graph: graph({ from: 'owner' }) }, { id: 'wb', graph: graph({ from: 'lead', match: 'contains', pattern: 'hi' }) }, { id: 'wc', graph: graph({}) }] })
    h.startRun.mockResolvedValue({ run: { id: 'run' } })
    const n = await startMessageTriggeredRuns({ id: 'c1', phone: '+919876543210', kind: 'lead' } as any, { text: 'hi there', messageId: 'm1' })
    expect(n).toBe(2)
    expect(h.startRun.mock.calls.map(c => c[0].workflowId)).toEqual(['wb', 'wc'])
    expect(h.startRun.mock.calls[0][0]).toMatchObject({ subject: { type: 'contact', id: 'c1' }, source: 'message', sourceRef: 'msg:m1', triggerData: { text: 'hi there', phone: '+919876543210' } })
    expect(String(h.query.mock.calls[0][0])).not.toContain('audience')
  })

  it('gives the run the files, the place and the contact card that came with the message; words only get empty media fields', async () => {
    h.query.mockResolvedValue({ rows: [{ id: 'wa', graph: graph({}) }] })
    h.startRun.mockResolvedValue({ run: { id: 'run' } })
    const contact = { id: 'c1', phone: '+919876543210', kind: 'lead' } as any
    const media = [{ kind: 'image', mime: 'image/jpeg', url: '/api/admin/ecom/outreach/contacts/c1/media/f1', name: 'photo-1.jpg' }]
    const location = { lat: 12.97, lng: 77.59, name: 'Test Bakery' }
    const contacts = [{ name: 'Test Person', phones: ['+919876500000'] }]
    await startMessageTriggeredRuns(contact, { text: '', messageId: 'm2', hasMedia: true, media, mediaUrl: media[0].url, mediaKind: 'image', location, contacts })
    expect(h.startRun.mock.calls[0][0].triggerData).toEqual({ text: '', messageId: 'm2', hasMedia: true, media, mediaUrl: media[0].url, mediaKind: 'image', location, contacts, buttonId: null, phone: '+919876543210' })
    await startMessageTriggeredRuns(contact, { text: 'hi', messageId: 'm3' })
    expect(h.startRun.mock.calls[1][0].triggerData).toEqual({ text: 'hi', messageId: 'm3', hasMedia: false, media: [], mediaUrl: '', mediaKind: '', buttonId: null, phone: '+919876543210' })
  })
})
