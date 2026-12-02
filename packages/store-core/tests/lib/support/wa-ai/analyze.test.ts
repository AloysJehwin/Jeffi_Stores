import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: vi.fn(), aiOcr: vi.fn(), aiTranscribe: vi.fn(), aiVision: vi.fn() }))
vi.mock('@/lib/shared/storefront-ai', () => ({ storefrontAiAllowed: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({ currentBrandNameAsync: vi.fn() }))
vi.mock('@/lib/drive/files', () => ({ getFileRow: vi.fn(), readFileBytes: vi.fn() }))
vi.mock('@/lib/orders/by-phone', () => ({ phone10: (p: string | null) => String(p ?? '').replace(/\D/g, '').slice(-10), phoneMatchSql: () => 'true' }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn() }))
vi.mock('@/lib/support/messages', () => ({ getMessage: vi.fn(), listMessages: vi.fn() }))
vi.mock('@/lib/support/wa-ai/insights', () => ({ upsertMessageInsight: vi.fn() }))
vi.mock('@/lib/support/wa-ai/catalog-match', () => ({ matchItems: vi.fn() }))
vi.mock('@/lib/support/wa-ai/payment', () => ({ matchPaymentIntent: vi.fn() }))
vi.mock('@/lib/support/wa-ai/reply', () => ({ suggestReply: vi.fn() }))

import { parseLooseJson, normaliseClassification, normaliseVision } from '@/lib/support/wa-ai/analyze'

describe('parseLooseJson', () => {
  it('reads plain, fenced and chatty JSON', () => {
    expect(parseLooseJson('{"a":1}')).toEqual({ a: 1 })
    expect(parseLooseJson('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(parseLooseJson('Here you go: {"a":{"b":2}} hope that helps')).toEqual({ a: { b: 2 } })
  })

  it('closes up a cut-off answer', () => {
    expect(parseLooseJson('{"kind":"handwritten_list","items":[{"text":"nails","qty":2},{"text":"scr')).toEqual({ kind: 'handwritten_list', items: [{ text: 'nails', qty: 2 }] })
  })

  it('gives null for no JSON', () => {
    expect(parseLooseJson('sorry, no')).toBeNull()
    expect(parseLooseJson('')).toBeNull()
  })
})

describe('normaliseClassification', () => {
  it('cleans the model output', () => {
    const c = normaliseClassification({
      intent: 'product_enquiry', confidence: 1.4, lang: 'TA-IN',
      items: [{ text: 'சுத்தியல் 110 கிராம்', name: 'hammer', qty: '2', unit: 'pcs', specs: { weight: '110 g', empty: '' } }, { name: '' }, 'junk'],
      order_ref: '#A12',
    })
    expect(c).toEqual({
      intent: 'product_enquiry', confidence: 1, lang: 'ta',
      items: [{ text: 'சுத்தியல் 110 கிராம்', name: 'hammer', qty: 2, unit: 'pcs', specs: { weight: '110 g' } }],
      orderRef: '#A12',
    })
  })

  it('falls back to other for an unknown intent', () => {
    expect(normaliseClassification({ intent: 'dance' })).toMatchObject({ intent: 'other', items: [] })
    expect(normaliseClassification(null)).toBeNull()
  })
})

describe('normaliseVision', () => {
  it('reads a payment screenshot', () => {
    const v = normaliseVision({ kind: 'payment_screenshot', description: 'PhonePe success', payment: { utr: '4123 4567 8901', amount: '₹1,250', app: 'PhonePe' } })
    expect(v?.kind).toBe('payment_screenshot')
    expect(v?.payment).toMatchObject({ utr: '412345678901', amount: 1250, app: 'PhonePe' })
  })

  it('drops an empty payment and bad kinds', () => {
    expect(normaliseVision({ kind: 'selfie', payment: { utr: null, amount: null } })).toMatchObject({ kind: 'other', payment: null })
  })
})
