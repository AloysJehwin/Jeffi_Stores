import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn(), queryCount: vi.fn() }))

import { queryOne } from '@/lib/shared/db'
import { brandHeldCount } from '@/lib/channels/product-list'

const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'

beforeEach(() => {
  vi.mocked(queryOne).mockReset().mockResolvedValue({ held: 2 })
})

describe('brandHeldCount', () => {
  it('counts the products whose brand waits or was refused, and where the channel asks for approval, the brands it never saw', async () => {
    expect(await brandHeldCount('amazon', [P1, P2])).toBe(2)
    const [sql, params] = vi.mocked(queryOne).mock.calls[0]
    expect(sql).toContain("a.status IN ('pending', 'not_approved')")
    expect(sql).toContain('p.brand_id IS NOT NULL')
    expect(params).toEqual([[P1, P2], 'amazon', true])
    // Google takes every brand it was not told about.
    await brandHeldCount('gmc', [P1])
    expect(vi.mocked(queryOne).mock.calls[1][1]).toEqual([[P1], 'gmc', false])
  })

  it('asks nothing for no products, and counts none when there is no answer', async () => {
    expect(await brandHeldCount('amazon', [])).toBe(0)
    expect(queryOne).not.toHaveBeenCalled()
    vi.mocked(queryOne).mockResolvedValue(null)
    expect(await brandHeldCount('flipkart', [P1])).toBe(0)
  })
})
