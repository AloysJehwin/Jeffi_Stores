import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  queryOne: vi.fn(), emitSession: vi.fn(), getSessionRow: vi.fn(), getMessage: vi.fn(), postMessage: vi.fn(), settings: vi.fn(),
  claimInsight: vi.fn(), updateInsight: vi.fn(), analyze: vi.fn(), notify: vi.fn(), chatName: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: m.getSessionRow, emitSession: m.emitSession }))
vi.mock('@/lib/support/messages', () => ({ getMessage: m.getMessage, postMessage: m.postMessage }))
vi.mock('@/lib/support/inbox-settings', () => ({ getInboxSettings: m.settings, withinHours: vi.fn() }))
vi.mock('@/lib/support/wa-ai/insights', () => ({ claimInsight: m.claimInsight, updateInsight: m.updateInsight, toInsightDto: (r: any) => r }))
vi.mock('@/lib/support/wa-ai/analyze', () => ({ analyzeMessage: m.analyze }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: m.notify }))
vi.mock('@/lib/whatsapp/reminders', () => ({ chatName: m.chatName }))

import { decide, sendDueAutoReply, timerReason, type AutoReplyContext } from '@/lib/support/wa-ai/auto-reply'

const insight = (over: Record<string, unknown> = {}) => ({ id: 'i1', sessionId: 's1', messageId: 'm1', kind: 'message', intent: 'other', confidence: 0.9, lang: 'ta', items: [], reply: 'Sure, ready tomorrow.', status: 'ready', error: null, ...over }) as any
const ctx = (over: Partial<AutoReplyContext> = {}): AutoReplyContext => ({ waProvider: 'meta', hasMedia: false, inHours: false, lastStaffAt: new Date(), now: new Date(), viaTimer: true, ...over })
const settings = { autoReply: false, threshold: 0.85 }
const session = (over: Record<string, unknown> = {}) => ({ id: 's1', status: 'open', channel: 'whatsapp', wa_provider: 'meta', ai_enabled: true, assigned_admin_id: 'asha', ...over })

describe('decide() on the timer path', () => {
  it('ignores the auto-reply switch, business hours and the quiet period: nobody answered in time', () => {
    expect(decide(insight(), settings, ctx())).toBe(true)
  })

  it('answers any intent but complaints and payment proofs', () => {
    for (const intent of ['greeting', 'product_enquiry', 'quote_request', 'order_status', 'other']) expect(decide(insight({ intent }), settings, ctx())).toBe(true)
    for (const intent of ['complaint', 'payment_proof']) expect(decide(insight({ intent }), settings, ctx())).toBe(false)
  })

  it('needs confidence at the threshold and a reply that survived the guard', () => {
    expect(decide(insight({ confidence: 0.84 }), settings, ctx())).toBe(false)
    expect(decide(insight({ confidence: 0.85 }), settings, ctx())).toBe(true)
    expect(decide(insight({ reply: '  ' }), settings, ctx())).toBe(false)
    expect(decide(insight({ status: 'failed' }), settings, ctx())).toBe(false)
  })

  it('never answers a message that is only media, or a chat off the store\'s Meta number', () => {
    expect(decide(insight(), settings, ctx({ mediaOnly: true }))).toBe(false)
    expect(decide(insight(), settings, ctx({ waProvider: 'twilio' }))).toBe(false)
  })

  it('without the timer flag the old rules still hold', () => {
    expect(decide(insight({ intent: 'other' }), { ...settings, autoReply: true }, ctx({ viaTimer: false, inHours: true, lastStaffAt: null }))).toBe(false)
  })

  it('timerReason names the first reason, or null', () => {
    expect(timerReason(insight(), settings, { waProvider: 'meta' })).toBeNull()
    expect(timerReason(insight({ intent: 'complaint' }), settings, { waProvider: 'meta' })).toContain('unhappy')
    expect(timerReason(insight({ confidence: 0.1 }), settings, { waProvider: 'meta' })).toContain('confident')
  })
})

describe('sendDueAutoReply', () => {
  let last: any
  let row: any
  beforeEach(() => {
    vi.resetAllMocks()
    m.chatName.mockResolvedValue('Priya')
    last = { id: 'm1', sender: 'customer' }
    row = insight()
    m.queryOne.mockImplementation(async (sql: string) => (sql.includes('ai_reply_due_at = NULL') ? { id: 's1' } : sql.includes('FROM support_messages') ? last : sql.includes('support_ai_insights') ? row : null))
    m.getSessionRow.mockResolvedValue(session())
    m.settings.mockResolvedValue({ aiEnabled: true, threshold: 0.85 })
    m.getMessage.mockResolvedValue({ message: { id: 'm1', text: 'when ready?', attachments: [] } })
    m.claimInsight.mockResolvedValue({ id: 'i1' })
    m.postMessage.mockResolvedValue({ id: 'ai-1' })
  })

  it('sends the insight\'s reply as the AI (origin auto), marks the insight auto and clears the due time first', async () => {
    expect(await sendDueAutoReply('s1')).toEqual({ sent: true })
    expect(m.postMessage).toHaveBeenCalledWith({ session: session(), sender: 'ai', origin: 'auto', text: 'Sure, ready tomorrow.', channel: 'whatsapp', lang: 'ta' })
    expect(m.claimInsight).toHaveBeenCalledWith('i1', ['ready'], 'auto')
    expect(m.emitSession).toHaveBeenCalledWith('s1')
    expect(m.notify).not.toHaveBeenCalled()
  })

  it('runs the analysis when the message has no insight yet', async () => {
    row = null
    m.analyze.mockResolvedValue(insight())
    expect((await sendDueAutoReply('s1')).sent).toBe(true)
    expect(m.analyze).toHaveBeenCalledWith('s1', 'm1')
  })

  it('declines and tells the assigned admin why (title names the customer, one row)', async () => {
    row = insight({ intent: 'complaint' })
    const out = await sendDueAutoReply('s1')
    expect(out.sent).toBe(false)
    expect(m.postMessage).not.toHaveBeenCalled()
    expect(m.notify).toHaveBeenCalledTimes(1)
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({
      type: 'whatsapp_ai_declined', title: "The AI didn't answer Priya", message: 'The customer seems unhappy.', link: '/admin/whatsapp?c=s1', entityId: 's1', recipientAdminId: 'asha',
    }))
  })

  it('an unassigned chat notifies everyone with the WhatsApp scope (recipient null)', async () => {
    m.getSessionRow.mockResolvedValue(session({ assigned_admin_id: null }))
    row = insight({ confidence: 0.2 })
    await sendDueAutoReply('s1')
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ recipientAdminId: null, scope: 'whatsapp:read' }))
  })

  it('declines a media-only message, and a failed reading with its reason', async () => {
    m.getMessage.mockResolvedValue({ message: { id: 'm1', text: '', attachments: [{ kind: 'image' }] } })
    expect((await sendDueAutoReply('s1')).sent).toBe(false)
    expect(m.notify.mock.calls[0][0].message).toContain('only media')
    m.getMessage.mockResolvedValue({ message: { id: 'm1', text: 'x', attachments: [] } })
    row = insight({ status: 'failed', error: 'AI credits are used up.' })
    m.analyze.mockResolvedValue(row)
    await sendDueAutoReply('s1')
    expect(m.notify.mock.calls[1][0].message).toBe('AI credits are used up.')
  })

  it('declines when the AI is switched off', async () => {
    m.settings.mockResolvedValue({ aiEnabled: false, threshold: 0.85 })
    expect((await sendDueAutoReply('s1')).sent).toBe(false)
    expect(m.notify).toHaveBeenCalledTimes(1)
  })

  it('stays silent (no answer, no notice) when it is not due any more, a person answered, or the chat closed', async () => {
    m.queryOne.mockImplementationOnce(async () => null)
    expect(await sendDueAutoReply('s1')).toEqual({ sent: false, reason: 'not due' })
    last = { id: 'm2', sender: 'admin' }
    expect((await sendDueAutoReply('s1')).sent).toBe(false)
    last = { id: 'm1', sender: 'customer' }
    m.getSessionRow.mockResolvedValue(session({ status: 'closed' }))
    expect((await sendDueAutoReply('s1')).sent).toBe(false)
    expect(m.postMessage).not.toHaveBeenCalled()
    expect(m.notify).not.toHaveBeenCalled()
  })

  it('never answers twice: an insight already sent or claimed is left alone', async () => {
    row = insight({ status: 'sent' })
    expect((await sendDueAutoReply('s1')).sent).toBe(false)
    row = insight()
    m.claimInsight.mockResolvedValue(null)
    expect((await sendDueAutoReply('s1')).sent).toBe(false)
    expect(m.postMessage).not.toHaveBeenCalled()
  })

  it('puts the insight back and tells staff when the send fails', async () => {
    m.postMessage.mockRejectedValue(new Error('meta down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await sendDueAutoReply('s1')).sent).toBe(false)
    expect(m.updateInsight).toHaveBeenCalledWith('i1', { status: 'ready', error: 'The automatic reply could not be sent.' })
    expect(m.notify).toHaveBeenCalledTimes(1)
  })
})
