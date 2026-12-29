import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), emit: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ emitWorkflowEvent: (...a: unknown[]) => h.emit(...a) }))

import { cloudErrorText } from '@jeffi/api-contracts'
import { failedData, failureOf, noteOutreachDelivery, sweepUndelivered, UNDELIVERED_MINUTES } from '@controller/lib/outreach/delivery'

const NOW = new Date('2026-12-29T06:00:00.000Z')
const sent = (o: Record<string, unknown> = {}) => ({
  id: 'om-1',
  contact_id: 'c-1',
  template_slug: 'showcase_preview',
  workflow_run_id: 'r-1',
  created_at: '2026-12-29T04:30:00.000Z',
  provider_message_id: 'wamid.TEST1',
  ...o,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.query.mockResolvedValue({ rows: [] })
  h.emit.mockResolvedValue({ resumed: 0 })
})

describe('why a message did not arrive, in words', () => {
  it.each([
    [cloudErrorText({ code: 131026 }), 'not_on_whatsapp', 'not on WhatsApp'],
    [cloudErrorText({ code: 131047 }), 'window_closed', 'the 24-hour window is closed'],
    [cloudErrorText({ code: 131050 }), 'opted_out', 'they turned off our messages'],
    [cloudErrorText({ code: 368 }), 'account', 'a problem with our WhatsApp account'],
    [cloudErrorText({ code: 132001 }), 'template', 'WhatsApp refused the template'],
    ['WhatsApp error 131049', 'held_back', 'held back by WhatsApp: too many business messages'],
    ['Error 63003', 'not_on_whatsapp', 'not on WhatsApp'],
    ['Error 30004', 'blocked', 'blocked us'],
    ['Message filtered by the carrier (30007)', 'spam', 'stopped as spam by the phone network'],
    ['30003', 'unreachable', 'phone off or out of reach'],
    ['The user has blocked this sender', 'blocked', 'blocked us'],
    ['Destination handset unreachable', 'unreachable', 'phone off or out of reach'],
    ['Invalid destination number', 'invalid_number', 'not a working number'],
  ])('%s', (error, key, words) => {
    expect(failureOf(error)).toEqual({ key, words })
  })

  it('an unknown reason keeps the provider words, cut short; none at all is plain "not delivered"', () => {
    expect(failureOf('Error 99999')).toEqual({ key: 'not_delivered', words: 'not delivered: Error 99999' })
    expect(failureOf(`Something odd ${'x'.repeat(200)}`).words).toHaveLength('not delivered: '.length + 120)
    expect(failureOf('')).toEqual({ key: 'not_delivered', words: 'not delivered' })
    expect(failureOf(null)).toEqual({ key: 'not_delivered', words: 'not delivered' })
  })

  it('the event data names the message, its channel and template, and keeps the provider text short', () => {
    expect(failedData(sent(), failureOf('Error 63003'), 'Error 63003')).toEqual({
      contactId: 'c-1',
      messageId: 'om-1',
      providerMessageId: 'wamid.TEST1',
      channel: 'whatsapp',
      template: 'showcase_preview',
      kind: 'template',
      reason: 'not on WhatsApp',
      reasonKey: 'not_on_whatsapp',
      providerError: 'Error 63003',
      runId: 'r-1',
      sentAt: '2026-12-29T04:30:00.000Z',
    })
    const sms = failedData(sent({ template_slug: 'sms:preview_link', workflow_run_id: null }), failureOf(null), 'x'.repeat(400), true)
    expect(sms).toMatchObject({ channel: 'sms', template: 'preview_link', kind: 'template', runId: null, undelivered: true })
    expect(sms.providerError).toHaveLength(300)
    expect(failedData(sent({ template_slug: null }), failureOf(null), null)).toMatchObject({ channel: 'whatsapp', template: null, kind: 'text', providerError: null })
  })
})

describe('a provider receipt for an outreach message', () => {
  it('delivered or read moves the message forward and raises nothing', async () => {
    await noteOutreachDelivery({ providerSid: 'wamid.TEST1', status: 'READ' })
    expect(h.query).toHaveBeenCalledTimes(1)
    expect(h.query.mock.calls[0][0]).toContain('UPDATE outreach_messages SET status = $2')
    expect(h.query.mock.calls[0][1]).toEqual(['wamid.TEST1', 'read'])
    expect(h.emit).not.toHaveBeenCalled()
  })

  it('a failure raises one message.failed for the contact, keyed to the message so a second receipt changes nothing', async () => {
    h.query.mockResolvedValueOnce({ rows: [sent()] })
    await noteOutreachDelivery({ providerSid: 'wamid.TEST1', status: 'failed', error: cloudErrorText({ code: 131026 }) })
    expect(h.query.mock.calls[0][1]).toEqual(['wamid.TEST1'])
    expect(h.emit).toHaveBeenCalledTimes(1)
    expect(h.emit).toHaveBeenCalledWith({
      kind: 'message.failed',
      subjectType: 'contact',
      subjectId: 'c-1',
      dedupeKey: 'message.failed:om-1',
      data: expect.objectContaining({ messageId: 'om-1', reason: 'not on WhatsApp', reasonKey: 'not_on_whatsapp', channel: 'whatsapp', runId: 'r-1' }),
    })
  })

  it('a receipt for a message outreach did not send, or a status that says nothing, raises nothing', async () => {
    await noteOutreachDelivery({ providerSid: 'wamid.OTHER', status: 'undelivered', error: 'Error 30003' })
    await noteOutreachDelivery({ providerSid: 'wamid.TEST1', status: 'sent' })
    await noteOutreachDelivery({ providerSid: '', status: 'failed' })
    expect(h.query).toHaveBeenCalledTimes(1)
    expect(h.emit).not.toHaveBeenCalled()
  })

  it('never throws: a database or engine fault is logged and the webhook goes on', async () => {
    h.query.mockRejectedValueOnce(new Error('db down'))
    await expect(noteOutreachDelivery({ providerSid: 'wamid.TEST1', status: 'failed' })).resolves.toBeUndefined()
    h.query.mockResolvedValueOnce({ rows: [sent()] })
    h.emit.mockRejectedValueOnce(new Error('engine down'))
    await expect(noteOutreachDelivery({ providerSid: 'wamid.TEST1', status: 'failed' })).resolves.toBeUndefined()
    expect(console.error).toHaveBeenCalledTimes(2)
  })
})

describe('the undelivered check', () => {
  it('reports failures only messaging-service heard of, then WhatsApp still only "sent" an hour on, each once', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ ...sent({ id: 'om-2' }), error: 'Error 63016' }] }).mockResolvedValueOnce({ rows: [sent({ id: 'om-3', template_slug: null })] })
    expect(await sweepUndelivered(NOW)).toEqual({ reported: 1, undelivered: 1, checked: 2 })
    const [first, second] = h.emit.mock.calls.map(c => c[0])
    expect(first).toMatchObject({ dedupeKey: 'message.failed:om-2', data: { reason: 'the 24-hour window is closed', reasonKey: 'window_closed' } })
    expect(second).toMatchObject({ dedupeKey: 'message.failed:om-3', data: { reason: 'not delivered: phone off or no WhatsApp', reasonKey: 'undelivered', undelivered: true, kind: 'text' } })
    // Messages of the last day, at least an hour old, while receipts of their kind reached us in the last two days.
    expect(h.query.mock.calls[0][1]).toEqual([new Date('2026-12-28T06:00:00.000Z'), 50])
    expect(h.query.mock.calls[1][1]).toEqual([new Date('2026-12-27T06:00:00.000Z'), new Date('2026-12-28T06:00:00.000Z'), new Date(NOW.getTime() - UNDELIVERED_MINUTES * 60_000), 50])
    expect(h.query.mock.calls[1][0]).toContain("e.dedupe_key = 'message.failed:' || r.id::text")
  })

  it("a receipt kept by messaging-service or the message log counts as arrived; without those tables only our own receipts count", async () => {
    h.query
      .mockRejectedValueOnce(new Error('relation "messages" does not exist'))
      .mockRejectedValueOnce(new Error('relation "messages" does not exist'))
      .mockResolvedValueOnce({ rows: [sent({ id: 'om-4' })] })
    expect(await sweepUndelivered(NOW)).toEqual({ reported: 0, undelivered: 1, checked: 1 })
    expect(h.query.mock.calls[1][0]).toContain('FROM messages')
    expect(h.query.mock.calls[1][0]).toContain('FROM message_logs')
    expect(h.query.mock.calls[2][0]).not.toContain('FROM messages')
    expect(h.query.mock.calls[2][0]).not.toContain('message_logs')
    // The next sweep finds the same tables missing and says nothing more.
    h.query
      .mockRejectedValueOnce(new Error('relation "messages" does not exist'))
      .mockRejectedValueOnce(new Error('relation "messages" does not exist'))
      .mockResolvedValueOnce({ rows: [] })
    await sweepUndelivered(NOW)
    const said = (what: string) => vi.mocked(console.error).mock.calls.filter(c => String(c[0]).includes(what)).length
    expect(said('failures not read')).toBe(1)
    expect(said('falls back')).toBe(1)
  })

  it('stops between messages when its time is up, and never throws', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ ...sent({ id: 'om-5' }), error: null }, { ...sent({ id: 'om-6' }), error: null }] })
    let asked = 0
    expect(await sweepUndelivered(NOW, { stop: () => ++asked > 1 })).toEqual({ reported: 1, undelivered: 0, checked: 1 })
    h.query.mockResolvedValueOnce({ rows: [] }).mockRejectedValueOnce(new Error('a')).mockRejectedValueOnce(new Error('b'))
    expect(await sweepUndelivered(NOW)).toEqual({ reported: 0, undelivered: 0, checked: 0 })
  })
})
