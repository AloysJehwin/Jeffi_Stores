import { describe, it, expect, vi, beforeEach } from 'vitest'

const { queryMany, wonCouponLabels, localizeRows } = vi.hoisted(() => ({ queryMany: vi.fn(), wonCouponLabels: vi.fn(), localizeRows: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany }))
vi.mock('@/lib/loyalty/redeem', () => ({ REWARD_COUPON_CAMPAIGN: 'loyalty_reward' }))
vi.mock('@/lib/rewards/game', () => ({ wonCouponLabels }))
vi.mock('@/lib/i18n/content/overlay', () => ({ localizeRows }))
vi.mock('@/lib/i18n/content/entities/commerce', () => ({ COUPON: [{ entity: 'coupon' }] }))

import { listAccountCoupons } from '@/lib/rewards/account-coupons'

const row = (id: string, extra: Record<string, unknown>) => ({
  id,
  code: id.toUpperCase(),
  description: null,
  prize_label: null,
  campaign: null,
  discount_type: 'fixed',
  value: 100,
  min_purchase: 0,
  max_discount: null,
  valid_until: null,
  created_at: '2026-12-01T00:00:00Z',
  status: 'usable',
  ...extra,
})

beforeEach(() => {
  queryMany.mockReset()
  wonCouponLabels.mockReset()
  localizeRows.mockReset()
})

describe('listAccountCoupons', () => {
  it("shows a game win's prize and a store coupon's description in the shopper's language", async () => {
    queryMany.mockResolvedValueOnce([
      row('w1', { prize_label: '₹100 off', description: 'Rewards game: ₹100 off', campaign: 'reward_game:k' }),
      row('s1', { description: 'Diwali code' }),
    ])
    wonCouponLabels.mockResolvedValueOnce(new Map([['w1', '₹100 की छूट']]))
    localizeRows.mockResolvedValueOnce([{ id: 's1', description: 'दिवाली कोड' }])
    const coupons = await listAccountCoupons('u1', { locale: 'hi' })
    expect(coupons.map(c => [c.source, c.label])).toEqual([
      ['game', '₹100 की छूट'],
      ['store', 'दिवाली कोड'],
    ])
    expect(wonCouponLabels).toHaveBeenCalledWith(['w1'], 'hi')
    expect(localizeRows).toHaveBeenCalledWith([{ id: 's1', description: 'Diwali code' }], 'hi', [{ entity: 'coupon' }])
  })

  it('keeps the stored labels in the content language', async () => {
    queryMany.mockResolvedValueOnce([row('w1', { prize_label: '₹100 off', campaign: 'reward_game:k' })])
    const coupons = await listAccountCoupons('u1')
    expect(coupons[0].label).toBe('₹100 off')
    expect(wonCouponLabels).not.toHaveBeenCalled()
  })
})
