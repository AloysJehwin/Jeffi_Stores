import { describe, it, expect, vi } from 'vitest'

const { query } = vi.hoisted(() => ({ query: vi.fn(async (..._a: unknown[]) => ({ rows: [] as unknown[] })) }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query }) }))

import { onOwnerSignIn } from '@controller/lib/referrals/signin'
import { navFor } from '@controller/app/(ecom)/ecom/dashboard/nav'

describe('onOwnerSignIn', () => {
  it('links a partner row with the owner email that has no owner yet', async () => {
    await onOwnerSignIn({ id: 'o1' }, null)
    const link = query.mock.calls.find(c => String(c[0]).startsWith('UPDATE partners'))!
    expect(String(link[0])).toContain('p.owner_id IS NULL')
    expect(String(link[0])).toContain('p.email = lower(o.email)')
    expect(link[1]).toEqual(['o1'])
  })

  it('does not throw when the partner tables are missing', async () => {
    query.mockRejectedValueOnce(new Error('relation "partners" does not exist'))
    await expect(onOwnerSignIn({ id: 'o1' }, null)).resolves.toBeUndefined()
  })
})

describe('the Partner menu item', () => {
  const hrefs = (flags?: string[]) => navFor(['store'], flags).flatMap(g => g.items.map(i => i.href))
  it('shows only to a partner', () => {
    expect(hrefs()).not.toContain('/dashboard/partner')
    expect(hrefs(['compute'])).not.toContain('/dashboard/partner')
    expect(hrefs(['partner'])).toContain('/dashboard/partner')
  })
})

describe('the menu of a store abroad', () => {
  const INDIA_ONLY = ['/dashboard/delivery', '/dashboard/ledger', '/dashboard/payouts', '/dashboard/licences']
  const hrefs = (india?: boolean) => navFor(['store'], [], india).flatMap(g => g.items.map(i => i.href))
  it('has no page that only an Indian store can use, and is the same for the rest', () => {
    expect(hrefs()).toEqual(expect.arrayContaining(INDIA_ONLY))
    expect(hrefs(true)).toEqual(hrefs())
    expect(hrefs(false)).toEqual(hrefs().filter(h => !INDIA_ONLY.includes(h)))
  })
})
