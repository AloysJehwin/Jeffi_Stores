import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn() }))
vi.mock('@/lib/support/messages', () => ({ postMessage: vi.fn() }))
vi.mock('@/lib/support/inbox-settings', () => ({ getInboxSettings: vi.fn(), withinHours: vi.fn() }))
vi.mock('@/lib/support/wa-ai/insights', () => ({ claimInsight: vi.fn(), updateInsight: vi.fn() }))

import { decide, type AutoReplyContext } from '@/lib/support/wa-ai/auto-reply'
import type { AiInsight, CatalogMatch } from '@/lib/support/inbox-types'

const match = (over: Partial<CatalogMatch> = {}): CatalogMatch => ({
  productId: 'p1', variantId: null, name: 'Hammer', sku: null, price: 250, mrp: null, stockStatus: 'In Stock', stockQty: 5, unit: null, imageUrl: null, url: null, score: 0.9, ...over,
})
const insight = (over: Partial<AiInsight> = {}): AiInsight => ({
  id: 'i1', sessionId: 's1', messageId: 'm1', kind: 'message', intent: 'product_enquiry', confidence: 0.95, lang: 'en', transcript: null, imageText: null,
  items: [{ text: 'hammer', name: 'hammer', qty: 1, unit: null, specs: {}, matches: [match()] }],
  payment: null, reply: 'Yes, ₹250.', replyProducts: [], entity: null, status: 'ready', error: null, createdAt: '2026-12-01T10:00:00Z', ...over,
})
const settings = { autoReply: true, threshold: 0.85 }
const now = new Date('2026-12-01T10:00:00Z')
const ctx = (over: Partial<AutoReplyContext> = {}): AutoReplyContext => ({ waProvider: 'meta', hasMedia: false, inHours: true, lastStaffAt: null, now, ...over })

describe('auto-reply decide()', () => {
  it('is off unless the store turned it on', () => {
    expect(decide(insight(), { ...settings, autoReply: false }, ctx())).toBe(false)
    expect(decide(insight(), settings, ctx())).toBe(true)
  })

  it('answers an in-stock product enquiry with every item matched well', () => {
    expect(decide(insight(), settings, ctx())).toBe(true)
    expect(decide(insight({ items: [{ text: 'a', name: 'a', qty: 1, unit: null, specs: {}, matches: [match({ score: 0.79 })] }] }), settings, ctx())).toBe(false)
    expect(decide(insight({ items: [{ text: 'a', name: 'a', qty: 1, unit: null, specs: {}, matches: [match({ stockStatus: 'Out of Stock' })] }] }), settings, ctx())).toBe(false)
    expect(decide(insight({ items: [{ text: 'a', name: 'a', qty: 1, unit: null, specs: {}, matches: [] }] }), settings, ctx())).toBe(false)
    expect(decide(insight({ items: [] }), settings, ctx())).toBe(false)
  })

  it('answers a plain greeting', () => {
    expect(decide(insight({ intent: 'greeting', items: [], reply: 'Hello! How can we help?' }), settings, ctx())).toBe(true)
  })

  it('never answers quotes, payments, complaints or order status', () => {
    for (const intent of ['quote_request', 'payment_proof', 'complaint', 'order_status', 'other'] as const) {
      expect(decide(insight({ intent }), settings, ctx())).toBe(false)
    }
  })

  it('never answers a message with media', () => {
    expect(decide(insight(), settings, ctx({ hasMedia: true }))).toBe(false)
  })

  it('needs the store\'s own Meta number and business hours', () => {
    expect(decide(insight(), settings, ctx({ waProvider: 'twilio' }))).toBe(false)
    expect(decide(insight(), settings, ctx({ inHours: false }))).toBe(false)
  })

  it('stays quiet for 15 minutes after a person wrote', () => {
    expect(decide(insight(), settings, ctx({ lastStaffAt: new Date(now.getTime() - 14 * 60_000) }))).toBe(false)
    expect(decide(insight(), settings, ctx({ lastStaffAt: new Date(now.getTime() - 16 * 60_000) }))).toBe(true)
  })

  it('needs confidence at the threshold and a reply to send', () => {
    expect(decide(insight({ confidence: 0.84 }), settings, ctx())).toBe(false)
    expect(decide(insight({ confidence: null }), settings, ctx())).toBe(false)
    expect(decide(insight({ reply: null }), settings, ctx())).toBe(false)
    expect(decide(insight({ status: 'failed' }), settings, ctx())).toBe(false)
  })
})
