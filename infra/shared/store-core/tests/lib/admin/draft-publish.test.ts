import { describe, it, expect } from 'vitest'
import { draftPublishTarget, isNewEntityDraft } from '@/lib/admin/draft-publish'

describe('draftPublishTarget', () => {
  it('publishes a catalog edit draft as its branch', () => {
    expect(draftPublishTarget('brand', 'd1', 'b1')).toEqual({ path: '/api/admin/brands/b1/publish?draft=d1', method: 'POST' })
    expect(draftPublishTarget('review_form', 'd1', 'f1')?.path).toBe('/api/admin/review-forms/f1/publish?draft=d1')
  })

  it('activates a never-published entity', () => {
    expect(draftPublishTarget('product', 'p1', 'p1')).toEqual({ path: '/api/admin/products/p1/publish', method: 'POST' })
    expect(draftPublishTarget('coupon', 'c1', 'c1')).toEqual({ path: '/api/admin/coupons/c1', method: 'PATCH', body: { is_draft: false, is_active: true } })
    expect(isNewEntityDraft('category', 'c1', 'c1')).toBe(true)
    expect(isNewEntityDraft('category', 'd1', 'c1')).toBe(false)
    expect(isNewEntityDraft('invoice', 'i1', null)).toBe(false)
  })

  it('suppliers, offers, campaigns and the homepage', () => {
    expect(draftPublishTarget('supplier', 'd1', 's1')?.path).toBe('/api/admin/suppliers/s1/publish?draft=d1')
    expect(draftPublishTarget('offer', 'd1', 'o1')?.path).toBe('/api/admin/product-offers/o1/publish?draft=d1')
    expect(draftPublishTarget('supplier', 'd1', null)).toBeNull()
    expect(draftPublishTarget('campaign', 'c1', 'abandoned_cart')?.path).toBe('/api/admin/campaigns/abandoned_cart/publish')
    expect(draftPublishTarget('campaign', 'c1', 'broadcast')).toBeNull()
    expect(draftPublishTarget('homepage', 'h1', null)?.path).toBe('/api/admin/homepage-draft/publish?draft=h1')
  })

  it('leaves what is finished in its editor to the editor', () => {
    for (const t of ['invoice', 'quotation', 'purchase_order', 'po_new', 'po_receive', 'cash_sale', 'scenario', 'google_ads_campaign', 'meta_ads_campaign', 'mailer', 'rfq_reply'] as const)
      expect(draftPublishTarget(t, 'x', null)).toBeNull()
  })
})
