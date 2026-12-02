import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ media: vi.fn(), buttons: vi.fn(), attribute: vi.fn(), mail: vi.fn(), notify: vi.fn(), bell: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/wa-send', () => ({ sendWaMedia: (...a: unknown[]) => h.media(...a), sendWaButtons: (...a: unknown[]) => h.buttons(...a) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  actorOf: () => 'workflow:w1',
  at: (n: Date, m: number) => new Date(n.getTime() + m * 60_000),
  attributeMessage: (...a: unknown[]) => h.attribute(...a),
  errText: (e: any) => String(e?.message || 'error'),
  minutesOf: (v: unknown, f: number) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : f),
}))
vi.mock('@controller/lib/outreach/workflows/nodes/send-once', () => ({ sendOnce: (_ctx: unknown, _o: unknown, send: () => Promise<unknown>) => send() }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: (...a: unknown[]) => h.mail(...a) }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: (...a: unknown[]) => h.bell(...a) }))

import { buttonLabels, emailSend, notifyStaff, pickButton, whatsappButtons, whatsappMedia } from '@controller/lib/outreach/workflows/nodes/channels'
import { humanApproval } from '@controller/lib/outreach/workflows/nodes/people'

const NOW = new Date('2026-12-02T06:00:00.000Z')
const ctx = (config: Record<string, unknown>, nodes: Record<string, unknown> = {}) =>
  ({ config, now: NOW, contact: { id: 'c1', phone: '+919876543210' }, workflow: { id: 'w1' }, run: { id: 'r1', steps: 4, context: { vars: {}, nodes, trigger: { data: {} } } }, node: { id: 'n' } }) as any
const reply = (data: Record<string, unknown>) => ({ kind: 'whatsapp.reply' as const, subjectType: 'contact' as const, subjectId: 'c1', data })

beforeEach(() => {
  vi.clearAllMocks()
  h.media.mockResolvedValue({ ok: true, mode: 'sent', messageId: 'm1' })
  h.buttons.mockResolvedValue({ ok: true, mode: 'sent', messageId: 'm2', via: 'meta' })
})
afterEach(() => vi.unstubAllEnvs())

describe('whatsapp.media', () => {
  it('sends the media with its caption and ties the message to the run', async () => {
    const r = await whatsappMedia.execute(ctx({ mediaKind: 'document', url: 'https://cdn.example.com/menu.pdf', caption: ' Our menu ', filename: 'menu.pdf' }))
    expect(h.media).toHaveBeenCalledWith(expect.anything(), { kind: 'document', url: 'https://cdn.example.com/menu.pdf', caption: 'Our menu', filename: 'menu.pdf' }, 'workflow:w1', NOW)
    expect(h.attribute).toHaveBeenCalled()
    expect(r).toEqual({ kind: 'next', port: 'ok', output: { ok: true, sent: true, mode: 'sent', messageId: 'm1' } })
  })

  it('anything but a document is an image', async () => {
    await whatsappMedia.execute(ctx({ mediaKind: 'video', url: 'https://x.example.com/a.jpg' }))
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
    expect(h.buttons).toHaveBeenCalledWith(expect.anything(), 'Happy?', ['Yes', 'No'], 'workflow:w1', NOW)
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
    expect(h.bell).toHaveBeenCalledWith(expect.objectContaining({ title: 'Unhappy customer', message: 'said no', severity: 'critical', link: '/workflows/w1?run=r1', entityType: 'workflow_run', entityId: 'r1:n:4' }))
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
    expect(h.bell).toHaveBeenCalledWith(expect.objectContaining({ title: 'Approval needed: Refund', severity: 'warning', link: '/workflows/w1?run=r1' }))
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
