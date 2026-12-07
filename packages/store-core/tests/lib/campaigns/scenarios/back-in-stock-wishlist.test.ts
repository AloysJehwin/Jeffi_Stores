import { vi, describe, it, expect, beforeEach } from 'vitest'

// Store content goes through the overlay now; an English-only store reads no translations.
vi.mock('@/lib/i18n/store-locales', async importOriginal => ({ ...(await importOriginal<object>()), getStoreLocales: async () => ({ defaultLocale: 'en', enabled: ['en'] }) }))
import { days } from '@/lib/campaigns/duration'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), query: vi.fn().mockResolvedValue({ rows: [] }) }))
vi.mock('@/lib/shared/automation-emails', () => ({
  APP_URL: 'https://jeffistores.com',
  fetchUserContext: vi.fn(),
  resolveCoupon: vi.fn().mockResolvedValue({ couponCode: '', discountPercent: '' }),
  sendCampaignEmail: vi.fn().mockResolvedValue({ ok: true, sentId: 's1' }),
  fetchProductImageUrl: vi.fn().mockResolvedValue('img.jpg'),
  renderHeroProduct: vi.fn().mockReturnValue('<hero/>'),
}))
vi.mock('@/lib/campaigns/whatsapp-dispatch', () => ({
  sendCampaignWhatsApp: vi.fn().mockResolvedValue({ ok: true }),
}))

import { backInStockWishlist } from '@/lib/campaigns/scenarios/back-in-stock-wishlist'
import { queryMany, query } from '@/lib/shared/db'
import { fetchUserContext, sendCampaignEmail } from '@/lib/shared/automation-emails'
import { sendCampaignWhatsApp } from '@/lib/campaigns/whatsapp-dispatch'

const mockQueryMany = queryMany as ReturnType<typeof vi.fn>
const mockQuery = query as ReturnType<typeof vi.fn>
const mockFetchUser = fetchUserContext as ReturnType<typeof vi.fn>
const mockSendEmail = sendCampaignEmail as ReturnType<typeof vi.fn>
const mockSendWa = sendCampaignWhatsApp as ReturnType<typeof vi.fn>

const campaign = {
  kind: 'back_in_stock_wishlist',
  enabled: true,
  name: 'Back in Stock (Wishlist)',
  coupon_id: null,
  discount_percent: 0,
  delay_hours: 1,
  parameters: {},
} as any

const defaultParams = backInStockWishlist.defaultParams as any
const row = {
  user_id: 'u1',
  product_id: 'p1',
  product_name: 'Widget',
  product_slug: 'widget',
  out_of_stock_since: '1700000000',
}

describe('backInStockWishlist scenario', () => {
  beforeEach(() => vi.clearAllMocks())

  it('has kind back_in_stock_wishlist', () => {
    expect(backInStockWishlist.kind).toBe('back_in_stock_wishlist')
  })

  describe('findEligible', () => {
    it('scans rows snapshotted out of stock whose product is in stock again by status', async () => {
      mockQueryMany.mockResolvedValue([row])
      const rows = await backInStockWishlist.findEligible({ campaign, params: defaultParams })
      expect(rows).toHaveLength(1)
      const [sql, args] = mockQueryMany.mock.calls[0]
      expect(sql).toContain('wi.snapshot_in_stock = FALSE')
      expect(sql).toContain("stock_status IS DISTINCT FROM 'Out of Stock'")
      expect(sql).not.toContain('inventory_quantity')
      expect(sql).toContain('p.is_active = TRUE')
      expect(args).toEqual(['back_in_stock_wishlist', defaultParams.maxWatchesPerSweep])
    })

    it('syncs the wishlist snapshots first', async () => {
      mockQueryMany.mockResolvedValue([])
      await backInStockWishlist.findEligible({ campaign, params: defaultParams })
      const updates = mockQuery.mock.calls.filter(c => String(c[0]).includes('UPDATE wishlist_items'))
      expect(updates).toHaveLength(2)
      expect(mockQuery.mock.invocationCallOrder[0]).toBeLessThan(mockQueryMany.mock.invocationCallOrder[0])
    })

    it('skips users inside the 72 hour cap and takes the oldest snapshots first', async () => {
      mockQueryMany.mockResolvedValue([])
      await backInStockWishlist.findEligible({ campaign, params: defaultParams })
      const sql = String(mockQueryMany.mock.calls[0][0])
      expect(sql).toContain("INTERVAL '72 hours'")
      expect(sql).toContain('ORDER BY wi.snapshot_taken_at ASC')
    })
  })

  describe('findSuppressed', () => {
    it('runs without bind parameters and uses the status-based stock check', async () => {
      mockQueryMany.mockResolvedValue([])
      await backInStockWishlist.findSuppressed!({ campaign, params: defaultParams })
      const call = mockQueryMany.mock.calls[0]
      expect(call).toHaveLength(1)
      expect(String(call[0])).not.toContain('inventory_quantity')
      expect(String(call[0])).not.toMatch(/\$\d/)
    })
  })

  describe('send', () => {
    beforeEach(() => {
      mockFetchUser.mockResolvedValue({ first_name: 'Sam', baseUrl: 'https://shop.test', unsubscribe_token: 't' })
    })

    it('emails with a per-restock reference and refreshes the snapshot', async () => {
      const res = await backInStockWishlist.send(row, { campaign, params: defaultParams })
      expect(res.ok).toBe(true)
      expect(mockSendEmail.mock.calls[0][0].referenceId).toBe('p1:1700000000')
      const updateCall = mockQuery.mock.calls.find(c => String(c[0]).includes('UPDATE wishlist_items'))
      expect(updateCall).toBeTruthy()
      expect(updateCall![1]).toEqual(['u1', 'p1'])
    })

    it('keeps the snapshot when the email hit the frequency cap, so the restock is retried', async () => {
      mockSendEmail.mockResolvedValueOnce({ ok: false, reason: 'frequency_cap' })
      const res = await backInStockWishlist.send(row, { campaign, params: defaultParams })
      expect(res).toEqual({ ok: false, reason: 'frequency_cap' })
      expect(mockQuery).not.toHaveBeenCalled()
    })

    it('sends WhatsApp with cooldown days when enabled', async () => {
      await backInStockWishlist.send(row, { campaign, params: { ...defaultParams, whatsappEnabled: true } })
      expect(mockSendWa).toHaveBeenCalledOnce()
      const [kind, userId, vars, cd] = mockSendWa.mock.calls[0]
      expect(kind).toBe('back_in_stock_wishlist')
      expect(userId).toBe('u1')
      expect(vars.product).toBe('Widget')
      expect(cd).toBe(days(1))
    })

    it('returns no_user when the user is gone', async () => {
      mockFetchUser.mockResolvedValue(null)
      const res = await backInStockWishlist.send(row, { campaign, params: defaultParams })
      expect(res).toEqual({ ok: false, reason: 'no_user' })
    })
  })
})
