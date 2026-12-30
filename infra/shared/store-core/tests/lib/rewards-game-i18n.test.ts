import { describe, it, expect, vi, beforeEach } from 'vitest'

const { queryMany, withTransaction, localizeSectionRows, insertUserCoupon } = vi.hoisted(() => ({
  queryMany: vi.fn(),
  withTransaction: vi.fn(),
  localizeSectionRows: vi.fn(),
  insertUserCoupon: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryMany, queryOne: vi.fn(), withTransaction }))
vi.mock('@/lib/i18n/content/site-content', () => ({ localizeSectionRows }))
vi.mock('@/lib/i18n/content/source', () => ({ getContentLocales: async () => ({ source: 'en', targets: ['hi'] }) }))
vi.mock('@/lib/loyalty/coupons', () => ({ insertUserCoupon }))

import { rewardsGameConfig } from '@/lib/catalog/homepage-sections'
import {
  localizeGameState,
  playGame,
  prizeTranslations,
  rewardCouponDescription,
  translatePlay,
  wonCouponDescriptions,
  wonCouponLabels,
} from '@/lib/rewards/game'

const KEY = '7f3c2b1a-1111-4222-8333-444455556666'
const section = (labels: Record<string, string>) => ({
  id: 's1',
  type: 'rewards_game',
  config: { gameKey: KEY, prizes: Object.entries(labels).map(([id, label]) => ({ id, label, kind: 'fixed', value: 100 })) },
})

beforeEach(() => {
  queryMany.mockReset()
  localizeSectionRows.mockReset()
  insertUserCoupon.mockReset()
  withTransaction.mockReset()
})

describe('prizeTranslations', () => {
  it('maps prize ids to the translated labels that differ from the source', async () => {
    queryMany.mockResolvedValueOnce([section({ a: '₹100 off', b: 'Free gift' })])
    localizeSectionRows.mockResolvedValueOnce([section({ a: '₹100 की छूट', b: 'Free gift' })])
    const labels = await prizeTranslations(KEY, 'hi')
    expect([...labels]).toEqual([['a', { source: '₹100 off', text: '₹100 की छूट' }]])
    expect(localizeSectionRows).toHaveBeenCalledWith(expect.any(Array), 'hi')
  })

  it('reads nothing in the content language', async () => {
    expect((await prizeTranslations(KEY, null)).size).toBe(0)
    expect(queryMany).not.toHaveBeenCalled()
  })
})

describe('translatePlay', () => {
  const labels = new Map([['a', { source: '₹100 off', text: '₹100 की छूट' }]])

  it('translates a play won with the current label', () => {
    expect(translatePlay({ prizeId: 'a', prizeLabel: '₹100 off' }, labels).prizeLabel).toBe('₹100 की छूट')
  })

  it('keeps the label of a prize renamed since, an unknown prize and no play', () => {
    expect(translatePlay({ prizeId: 'a', prizeLabel: '₹50 off' }, labels).prizeLabel).toBe('₹50 off')
    expect(translatePlay({ prizeId: 'z', prizeLabel: 'Other' }, labels).prizeLabel).toBe('Other')
    expect(translatePlay(null, labels)).toBeNull()
  })

  it('leaves a state without a play untouched', async () => {
    const state = { canPlay: true, nextPlayAt: null, lastPlay: null }
    expect(await localizeGameState(state, KEY, 'hi')).toBe(state)
    expect(queryMany).not.toHaveBeenCalled()
  })
})

describe('won coupons', () => {
  it('builds the description from the catalog key', () => {
    const t = (key: string, v?: Record<string, string>) => `${key}:${v?.prize}`
    expect(rewardCouponDescription('X', t)).toBe('couponDescription:X')
    expect(rewardCouponDescription('X')).toBe('Rewards game: X')
  })

  it('translates the prize a coupon was won with, by coupon id', async () => {
    queryMany
      .mockResolvedValueOnce([{ coupon_id: 'c1', game_key: KEY, prize_id: 'a', prize_label: '₹100 off' }])
      .mockResolvedValueOnce([section({ a: '₹100 off' })])
    localizeSectionRows.mockResolvedValueOnce([section({ a: '₹100 की छूट' })])
    const out = await wonCouponDescriptions(['c1'], 'hi')
    // The global next-intl mock serves the English catalog.
    expect(out.get('c1')).toBe('Rewards game: ₹100 की छूट')
  })

  it('reads nothing in the content language', async () => {
    expect((await wonCouponLabels(['c1'], null)).size).toBe(0)
    expect(queryMany).not.toHaveBeenCalled()
  })

  it("writes a new coupon's description from the catalog in the store's language", async () => {
    const game = rewardsGameConfig(section({ a: '₹100 off' }))
    const client = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [{ id: 'p1' }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ prize_id: 'a', prize_label: '₹100 off', played_at: '2026-12-06T00:00:00Z', coupon_id: null, code: null }] }),
    }
    withTransaction.mockImplementation((fn: (c: typeof client) => unknown) => fn(client))
    insertUserCoupon.mockResolvedValue({ id: 'c1', code: 'WIN1' })
    await playGame(game, 'user-1')
    expect(insertUserCoupon).toHaveBeenCalledWith(client, expect.objectContaining({ description: 'Rewards game: ₹100 off' }))
  })
})
