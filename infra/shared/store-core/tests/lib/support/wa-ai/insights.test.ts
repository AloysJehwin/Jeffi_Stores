import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/support/events', () => ({ publishSupportEvent: vi.fn() }))

import { patchColumns, toInsightDto, upsertMessageInsight } from '@/lib/support/wa-ai/insights'
import { queryOne } from '@/lib/shared/db'
import { publishSupportEvent } from '@/lib/support/events'

const row = {
  id: 'i1', session_id: 's1', message_id: 'm1', kind: 'message', intent: 'product_enquiry', confidence: '0.912', lang: 'ta', transcript: 'hello', image_text: null,
  items: [{ text: 'hammer', name: 'hammer', qty: 2, unit: 'pcs', specs: { weight: '110 g' }, matches: [] }], payment: { utr: 'U1', amount: 250, payer: null, paidAt: null, app: null, intent: null },
  reply: 'Yes', reply_products: [], entity_type: 'quotation', entity_id: 'q1', status: 'ready', error: null, created_at: '2026-12-01T10:00:00.000Z',
}

describe('toInsightDto', () => {
  it('maps the row', () => {
    expect(toInsightDto(row)).toEqual({
      id: 'i1', sessionId: 's1', messageId: 'm1', kind: 'message', intent: 'product_enquiry', confidence: 0.912, lang: 'ta', transcript: 'hello', imageText: null,
      items: row.items, payment: row.payment, reply: 'Yes', replyProducts: [], entity: { type: 'quotation', id: 'q1' }, status: 'ready', error: null, createdAt: '2026-12-01T10:00:00.000Z',
    })
  })

  it('defaults the empty bits', () => {
    const d = toInsightDto({ ...row, confidence: null, items: null, reply_products: null, entity_type: null, entity_id: null, payment: null })
    expect(d).toMatchObject({ confidence: null, items: [], replyProducts: [], entity: null, payment: null })
  })
})

describe('patchColumns', () => {
  it('skips undefined, casts json, expands the entity', () => {
    const p = patchColumns({ status: 'ready', items: [], reply: undefined, entity: { type: 'quotation', id: 'q1' }, error: null })
    expect(p.cols).toEqual(['status', 'items', 'entity_type', 'entity_id', 'error'])
    expect(p.casts).toEqual(['', '::jsonb', '', '::uuid', ''])
    expect(p.vals).toEqual(['ready', '[]', 'quotation', 'q1', null])
  })
})

describe('upsertMessageInsight', () => {
  it('upserts on the message and publishes an insight event', async () => {
    vi.mocked(queryOne).mockResolvedValue(row)
    const out = await upsertMessageInsight('s1', 'm1', { status: 'pending' })
    const [sql, params] = vi.mocked(queryOne).mock.calls[0]
    expect(sql).toContain("ON CONFLICT (message_id) WHERE message_id IS NOT NULL AND kind = 'message'")
    expect(params).toEqual(['s1', 'm1', 'pending'])
    expect(publishSupportEvent).toHaveBeenCalledWith({ kind: 'insight', sessionId: 's1', insight: out })
  })
})
