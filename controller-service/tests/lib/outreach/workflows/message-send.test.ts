import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ quota: vi.fn(), lib: vi.fn(), callTool: vi.fn(), attribute: vi.fn(), mail: vi.fn(), sender: vi.fn(), refusal: vi.fn(), state: vi.fn(), testNumber: vi.fn(), upsert: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  callTool: (...a: unknown[]) => h.callTool(...a),
  attributeMessage: (...a: unknown[]) => h.attribute(...a),
  errText: (e: any) => String(e?.message || 'error'),
  actorOf: () => 'workflow:w1',
}))
vi.mock('@controller/lib/outreach/workflows/nodes/send-once', () => ({ sendOnce: (_c: unknown, _o: unknown, send: () => Promise<unknown>) => send() }))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ withWaSender: (s: unknown, fn: () => unknown) => (h.sender(s), fn()), sendLibraryTemplate: (...a: unknown[]) => h.lib(...a) }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ sendQuota: (...a: unknown[]) => h.quota(...a) }))
vi.mock('@controller/lib/outreach/agent/limits', () => ({ effectiveLimits: () => ({}) }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: (...a: unknown[]) => h.state(...a) }))
vi.mock('@controller/lib/outreach/workflows/recipient', () => ({
  recipientRefusal: (...a: unknown[]) => h.refusal(...a),
  isTestNumber: (...a: unknown[]) => h.testNumber(...a),
  upsertRecipient: (...a: unknown[]) => h.upsert(...a),
}))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: (...a: unknown[]) => h.mail(...a) }))

import { channelPlan, emailOf, messageSend, parseOrder } from '@controller/lib/outreach/workflows/nodes/message-send'

const NOW = new Date('2026-12-04T06:00:00.000Z')
const ctx = (config: Record<string, unknown>, contact: Record<string, unknown> = {}, run: Record<string, unknown> = {}) =>
  ({ config, now: NOW, contact: { id: 'c1', phone: '+919876543210', ...contact }, workflow: { id: 'w1' }, run: { id: 'r1', steps: 3, ...run, context: { vars: {}, nodes: {}, trigger: { data: {} } } }, node: { id: 'n' } }) as any
const base = { order: 'whatsapp,sms,email', text: 'Hi there', smsTemplate: 'site_live', email: 'Asha@Example.com', subject: 'Hello' }
const run = (config: Record<string, unknown>, contact?: Record<string, unknown>, r?: Record<string, unknown>) => messageSend.execute(ctx(config, contact, r)) as Promise<any>

beforeEach(() => {
  vi.clearAllMocks()
  h.callTool.mockResolvedValue({ ok: true, data: { messageId: 'm1' } })
  h.lib.mockResolvedValue({ ok: true, mode: 'sent', messageId: 'lib1', providerMessageId: null })
  h.quota.mockResolvedValue(null)
  h.mail.mockResolvedValue({ messageId: 'mail1' })
  h.refusal.mockResolvedValue(null)
  h.state.mockResolvedValue({ enabled: true, test_numbers: [] })
  h.testNumber.mockResolvedValue(true)
})
afterEach(() => vi.unstubAllEnvs())

describe('message.send fallback', () => {
  it('sends on the first channel and stops', async () => {
    const r = await run(base)
    expect(r).toEqual({ kind: 'next', port: 'ok', output: { ok: true, channel: 'whatsapp', messageId: 'm1', tried: [] } })
    expect(h.callTool).toHaveBeenCalledTimes(1)
    expect(h.callTool).toHaveBeenCalledWith(expect.anything(), 'sendWhatsAppText', { text: 'Hi there' })
    expect(h.attribute).toHaveBeenCalled()
    expect(h.mail).not.toHaveBeenCalled()
  })

  it('sends any approved template with its {{n}} values; the tool keeps the ones it fills itself', async () => {
    const r = await run({ ...base, waTemplate: 'chat/followup', variables: { '1': 'Asha', '2': 'your demo', note: 'x' } })
    expect(r.output).toMatchObject({ ok: true, channel: 'whatsapp', messageId: 'lib1' })
    expect(h.lib).toHaveBeenCalledWith('c1', { channel: 'whatsapp', slug: 'chat/followup', variables: { '1': 'Asha', '2': 'your demo', note: 'x' }, actor: 'workflow:w1' }, NOW)
    expect(h.callTool).not.toHaveBeenCalled()
    await run({ ...base, waTemplate: 'details_needed' })
    expect(h.callTool).toHaveBeenCalledWith(expect.anything(), 'sendWhatsAppTemplate', { template: 'details_needed' })
  })

  it('a library template keeps the template quota and never reaches a store customer', async () => {
    h.quota.mockResolvedValue('template_limit')
    const r = await run({ ...base, waTemplate: 'chat/followup', order: 'whatsapp' })
    expect(r.output.tried).toEqual([{ channel: 'whatsapp', error: 'template_limit' }])
    h.quota.mockResolvedValue(null)
    const s = await run({ ...base, waTemplate: 'chat/followup', order: 'whatsapp,sms' }, { kind: 'shopper' })
    expect(s.output.tried).toEqual([{ channel: 'whatsapp', error: 'not_for_this_contact' }, { channel: 'sms', error: 'not_for_this_contact' }])
    expect(h.lib).not.toHaveBeenCalled()
  })

  it('falls to SMS when WhatsApp is refused, then to email', async () => {
    h.callTool.mockResolvedValueOnce({ ok: false, error: 'window_closed' })
    h.lib.mockResolvedValueOnce({ ok: true, mode: 'sent', messageId: 's1', providerMessageId: null })
    expect(await run(base)).toMatchObject({ port: 'ok', output: { channel: 'sms', messageId: 's1', tried: [{ channel: 'whatsapp', error: 'window_closed' }] } })
    expect(h.lib).toHaveBeenLastCalledWith('c1', expect.objectContaining({ channel: 'sms', slug: 'site_live' }), NOW)
    h.callTool.mockResolvedValue({ ok: false, error: 'quota' })
    h.lib.mockResolvedValue({ ok: false, reason: 'failed', error: 'quota' })
    const r = await run(base)
    expect(r.output).toMatchObject({ ok: true, channel: 'email', messageId: 'mail1' })
    expect(r.output.tried.map((t: any) => t.channel)).toEqual(['whatsapp', 'sms'])
    expect(h.mail.mock.calls[0][0]).toMatchObject({ to: 'asha@example.com', subject: 'Hello', text: 'Hi there' })
  })

  it('honours the order: email first', async () => {
    const r = await run({ ...base, order: 'email,whatsapp' })
    expect(r.output.channel).toBe('email')
    expect(h.callTool).not.toHaveBeenCalled()
  })

  it('takes the error exit when every channel fails, listing each', async () => {
    h.callTool.mockResolvedValue({ ok: false, error: 'no_consent' })
    h.lib.mockResolvedValue({ ok: false, reason: 'opted_out' })
    h.mail.mockRejectedValue(new Error('smtp down'))
    const r = await run(base)
    expect(r).toMatchObject({ port: 'error', output: { ok: false, error: 'all_channels_failed' } })
    expect(r.output.tried).toEqual([{ channel: 'whatsapp', error: 'no_consent' }, { channel: 'sms', error: 'opted_out' }, { channel: 'email', error: 'smtp down' }])
  })

  it('send_from picks the number', async () => {
    await run({ ...base, from: 'platform' })
    expect(h.sender).toHaveBeenCalledWith('ecom')
  })

  it('mail switched off counts as not sent', async () => {
    vi.stubEnv('MAIL_DISABLED', 'true')
    const r = await run({ ...base, order: 'email' })
    expect(r).toMatchObject({ port: 'error', output: { tried: [{ channel: 'email', error: 'mail_disabled' }] } })
    expect(h.mail).not.toHaveBeenCalled()
  })
})

describe('message.send skips a channel with nothing to send', () => {
  it('no SMS template, no email, no phone', async () => {
    const r = await run({ ...base, smsTemplate: '', email: '', order: 'sms,email' })
    expect(r.output.tried).toEqual([{ channel: 'sms', error: 'no_sms_template' }, { channel: 'email', error: 'no_email' }])
    const none = await run(base, { phone: '' })
    expect(none.output.tried).toEqual([{ channel: 'whatsapp', error: 'no_phone' }, { channel: 'sms', error: 'no_phone' }])
    expect(none.output).toMatchObject({ ok: true, channel: 'email' })
  })

  it('a junk to is invalid_phone and email is checked', async () => {
    const r = await run({ ...base, to: '12345', email: 'nope' })
    expect(r.output.tried).toEqual([{ channel: 'whatsapp', error: 'invalid_phone' }, { channel: 'sms', error: 'invalid_phone' }, { channel: 'email', error: 'invalid_email' }])
    expect(h.callTool).not.toHaveBeenCalled()
  })
})

describe('message.send gates', () => {
  it('an opted-out contact ends the run and nothing is sent', async () => {
    expect(await run(base, { opted_out_at: '2026-12-01' })).toEqual({ kind: 'end', outcome: 'opted_out' })
    h.refusal.mockResolvedValue('suppressed')
    expect(await run(base)).toEqual({ kind: 'end', outcome: 'opted_out' })
    expect(h.callTool).not.toHaveBeenCalled()
    expect(h.mail).not.toHaveBeenCalled()
  })

  it('a handed-off contact ends the run', async () => {
    expect(await run(base, { handoff_at: '2026-12-01' })).toEqual({ kind: 'end', outcome: 'handed_off' })
  })

  it('outreach off: phone channels are skipped, mail still goes; with nothing else it delays', async () => {
    h.state.mockResolvedValue({ enabled: false, test_numbers: [] })
    const r = await run(base)
    expect(r.output).toMatchObject({ channel: 'email', tried: [{ channel: 'whatsapp', error: 'program_disabled' }, { channel: 'sms', error: 'program_disabled' }] })
    expect(await run({ ...base, order: 'whatsapp' })).toMatchObject({ kind: 'delay', blocked: true, reason: 'program_disabled' })
  })

  it('a phone other than the run’s becomes that contact; a live test needs a test number', async () => {
    h.upsert.mockResolvedValue({ id: 'c2', phone: '+919123456789' })
    await run({ ...base, to: '91234 56789' })
    expect(h.upsert).toHaveBeenCalledWith('+919123456789', { overwrite: false })
    h.testNumber.mockResolvedValue(false)
    expect(await run({ ...base, to: '9123456789' }, {}, { is_test: true, is_dry: false })).toMatchObject({ kind: 'fail' })
  })
})

describe('message.send config', () => {
  it('rejects a bad order and an empty text', async () => {
    expect(await run({ ...base, order: 'fax' })).toEqual({ kind: 'fail', error: 'invalid_order' })
    expect(await run({ ...base, text: ' ' })).toEqual({ kind: 'fail', error: 'empty_message' })
  })

  it('parses orders, lower-cases emails and plans the dry run without a send', () => {
    expect(parseOrder(undefined)).toEqual(['whatsapp', 'sms', 'email'])
    expect(parseOrder('SMS,email')).toEqual(['sms', 'email'])
    expect(parseOrder('sms,')).toBeNull()
    expect(emailOf(' A@B.co ')).toBe('a@b.co')
    expect(emailOf('')).toBe('')
    expect(emailOf('x')).toBeNull()
    expect(channelPlan({ ...base, to: '09876543210' }, null)).toEqual([{ channel: 'whatsapp', to: '+919876543210' }, { channel: 'sms', to: '+919876543210' }, { channel: 'email', to: 'asha@example.com' }])
    expect(channelPlan({ order: 'x' }, null)).toBeNull()
    expect(h.callTool).not.toHaveBeenCalled()
  })
})
