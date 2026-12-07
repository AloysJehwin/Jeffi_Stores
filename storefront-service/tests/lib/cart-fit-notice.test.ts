import { describe, it, expect, vi } from 'vitest'

const t = vi.hoisted(() => vi.fn((key: string, values: Record<string, unknown>) => `${key}:${JSON.stringify(values)}`))
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => t) }))

import { cartFitNotice } from '@storefront/lib/cart-fit-notice'

describe('cartFitNotice', () => {
  it('says nothing when everything fit or there is no limit', async () => {
    expect(await cartFitNotice(null)).toBeNull()
    expect(await cartFitNotice({ max: null, total: 2, fit: 2, skip: new Set(), names: [] })).toBeNull()
    expect(await cartFitNotice({ max: 3, total: 2, fit: 2, skip: new Set(), names: [] })).toBeNull()
  })

  it('names how many fit and which were left out', async () => {
    const msg = await cartFitNotice({ max: 2, total: 4, fit: 1, skip: new Set(['b', 'c']), names: ['Bowl', 'Cups'] })
    expect(msg).toBe('errors.cart.fitLimit:{"max":2,"fit":1,"total":4,"left":"Bowl, Cups"}')
  })
})
