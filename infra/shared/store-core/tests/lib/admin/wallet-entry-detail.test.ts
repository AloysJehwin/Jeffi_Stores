import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)

import { formatAiUnits, walletEntryDetails } from '@/lib/admin/wallet-entry-detail'

const AI_ID = '11111111-1111-4111-8111-111111111111'
// email_logs.message_id: the SES message id the debit is keyed on
const MAIL_ID = '<0100018c-abcd@email.amazonses.com>'
const entry = (o: Record<string, unknown>) => ({ id: 'e1', category: null, entry_type: 'debit', external_ref: null, order_ref: null, awb: null, note: null, ...o }) as any

beforeEach(() => {
  db.queryMany.mockReset().mockResolvedValue([])
})

describe('formatAiUnits', () => {
  it('formats tokens, images, video, audio and characters', () => {
    expect(formatAiUnits([{ type: 'token_1k_in', qty: 28.8 }, { type: 'token_1k_out', qty: 0.051 }])).toBe('28.8k in · 51 out')
    expect(formatAiUnits([{ type: 'image', qty: 1 }])).toBe('1 image')
    expect(formatAiUnits([{ type: 'image', qty: 3 }])).toBe('3 images')
    expect(formatAiUnits([{ type: 'video_second', qty: 8 }])).toBe('8 s video')
    expect(formatAiUnits([{ type: 'audio_minute', qty: 2.5 }])).toBe('2.5 min audio')
    expect(formatAiUnits([{ type: 'tts_1k_chars', qty: 1.2 }])).toBe('1.2k chars')
  })
  it('ignores junk', () => {
    expect(formatAiUnits(null)).toBe('')
    expect(formatAiUnits([{ type: 'weird', qty: 1 }, { type: 'image', qty: 0 }, 'x'])).toBe('')
  })
})

describe('walletEntryDetails', () => {
  it('batches one query per source and describes AI, message and email entries', async () => {
    db.queryMany.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM ai_usage')) return [{ id: AI_ID, feature: 'admin_agent', model: 'claude-sonnet-5-5', units: [{ type: 'token_1k_in', qty: 28.8 }], status: 'ok' }]
      if (sql.includes('FROM message_logs')) return [{ provider_sid: 'SM1', channel: 'whatsapp', kind: 'order_confirmed', status: 'sent', delivery_status: 'delivered' }]
      if (sql.includes('FROM email_logs')) return [{ message_id: MAIL_ID, kind: 'invoice', template_name: null, status: 'sent' }]
      return []
    })
    const m = await walletEntryDetails([
      entry({ id: 'a', category: 'ai', external_ref: `ai:${AI_ID}` }),
      entry({ id: 'b', category: 'whatsapp', external_ref: 'msg:SM1' }),
      entry({ id: 'c', category: 'email', external_ref: `mail:${MAIL_ID}` }),
    ])
    expect(db.queryMany).toHaveBeenCalledTimes(3)
    expect(m.get('a')).toEqual({ kind: 'ai', label: 'Admin agent', feature: 'admin_agent', model: 'claude-sonnet-5-5', units: '28.8k in', unitParts: [{ type: 'token_1k_in', qty: 28.8 }], status: 'ok' })
    expect(m.get('b')).toEqual({ kind: 'message', channel: 'whatsapp', label: 'Order confirmed', named: { from: 'kind', code: 'order_confirmed' }, status: 'delivered' })
    expect(m.get('c')).toMatchObject({ kind: 'email', label: 'Invoice', named: { from: 'kind', code: 'invoice' }, status: 'sent' })
  })

  it('never reads cost_inr', async () => {
    await walletEntryDetails([entry({ category: 'ai', external_ref: `ai:${AI_ID}` })])
    expect(db.queryMany.mock.calls.every(c => !String(c[0]).includes('cost_inr'))).toBe(true)
  })

  it('falls back to the note when the source row is missing or the ref is not a uuid', async () => {
    const m = await walletEntryDetails([
      entry({ id: 'a', category: 'ai', external_ref: `ai:${AI_ID}`, note: 'AI: admin_agent' }),
      entry({ id: 'b', category: 'ai', external_ref: 'ai:not-a-uuid', note: null }),
      entry({ id: 'c', category: 'media', external_ref: 'media:9', note: 'Image 1024px' }),
      entry({ id: 'd', category: 'shipping_forward', order_ref: 'ORD-1', awb: 'A1' }),
    ])
    expect(m.get('a')).toEqual({ kind: 'note', label: 'AI: Admin agent', feature: 'admin_agent', prefixed: true })
    expect(m.get('b')).toEqual({ kind: 'note', label: 'AI usage', labelKey: 'aiUsage' })
    expect(m.get('c')).toEqual({ kind: 'note', label: 'Image 1024px' })
    expect(m.get('d')).toMatchObject({ kind: 'shipping', named: { from: 'category', code: 'shipping_forward' } })
    expect(db.queryMany).toHaveBeenCalledTimes(1)
  })

  it('tolerates a failing source query', async () => {
    db.queryMany.mockRejectedValue(new Error('down'))
    const m = await walletEntryDetails([entry({ category: 'sms', external_ref: 'msg:SM9', note: 'SMS' })])
    expect(m.get('e1')).toEqual({ kind: 'note', label: 'SMS' })
  })
})
