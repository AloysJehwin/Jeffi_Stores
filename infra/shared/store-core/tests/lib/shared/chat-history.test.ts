import { describe, it, expect } from 'vitest'
import { HISTORY_MAX, HISTORY_PAGE, historyParams, olderThanCursor, prependOlder, readHistoryQuery, toHistoryPage } from '@/lib/shared/chat-history'

const ID = '0b5f4a8e-2f7c-4c1e-9a55-3d2b1c0a9f88'
const q = (s: string) => readHistoryQuery(new URLSearchParams(s))

describe('chat history contract', () => {
  it('keeps the old shape when neither limit nor before is sent', () => {
    expect(q('')).toBeNull()
    expect(q('v=2&after=x')).toBeNull()
  })

  it('reads a page request, capping the limit', () => {
    expect(q('limit=20')).toEqual({ before: null, limit: 20 })
    expect(q(`before=${ID}`)).toEqual({ before: ID, limit: HISTORY_PAGE })
    expect(q('limit=5000')).toEqual({ before: null, limit: HISTORY_MAX })
  })

  it('rejects a bad limit or a cursor that is not a message id', () => {
    expect(q('limit=0')).toBe('bad')
    expect(q('limit=abc')).toBe('bad')
    expect(q('limit=10&before=1%27%20OR%201%3D1')).toBe('bad')
    expect(readHistoryQuery(new URLSearchParams('limit=10&before=QVFIUm'), { cursor: 'opaque' })).toEqual({ before: 'QVFIUm', limit: 10 })
  })

  it('turns newest-first rows plus one into an oldest-first page with a cursor', () => {
    const rows = [{ id: 'c' }, { id: 'b' }, { id: 'a' }]
    expect(toHistoryPage(rows, 2, r => r.id)).toEqual({ messages: [{ id: 'b' }, { id: 'c' }], hasMore: true, nextCursor: 'b' })
    expect(toHistoryPage(rows, 3, r => r.id)).toEqual({ messages: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], hasMore: false, nextCursor: null })
  })

  it('keys the cursor on (created_at, id) in the same scope', () => {
    expect(olderThanCursor('rfq_messages', 'm', 2, 'c.rfq_id = $1')).toBe('(m.created_at, m.id) < (SELECT c.created_at, c.id FROM rfq_messages c WHERE c.id = $2 AND c.rfq_id = $1)')
  })

  it('drops rows already held when an older page lands', () => {
    const held = [{ id: 'b' }, { id: 'c' }]
    expect(prependOlder(held, [{ id: 'a' }, { id: 'b' }], m => m.id)).toEqual([{ id: 'a' }, { id: 'b' }, { id: 'c' }])
    expect(prependOlder(held, [{ id: 'b' }], m => m.id)).toBe(held)
  })

  it('builds the query string for a page', () => {
    expect(historyParams(null)).toBe(`limit=${HISTORY_PAGE}`)
    expect(historyParams('x y', 10)).toBe('limit=10&before=x%20y')
  })
})
