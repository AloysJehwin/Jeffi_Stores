import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn() }))
vi.mock('@/lib/i18n/content/source', () => ({ getContentLocales: vi.fn() }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: vi.fn() }))

import { CONTENT_ENTITY_NAMES, contentEntity, fieldOf, idColumnOf, queuedFields } from '@/lib/i18n/content/registry'
import { applyTranslations } from '@/lib/i18n/content/overlay'
import { OFFER } from '@/lib/i18n/content/entities/commerce'

describe('commerce entities', () => {
  it('registers coupons, offers and payment offer titles under the coupons scopes', () => {
    expect(CONTENT_ENTITY_NAMES).toEqual(expect.arrayContaining(['coupon', 'offer', 'payment_offer']))
    for (const e of ['coupon', 'offer', 'payment_offer'] as const) {
      expect(contentEntity(e).scopes).toEqual({ read: 'coupons:read', write: 'coupons:write' })
    }
    expect(contentEntity('coupon').table).toBe('coupons')
    expect(contentEntity('offer').table).toBe('product_offers')
    expect(idColumnOf('payment_offer')).toBe('offer_id')
  })

  it('never queues codes, amounts or dates', () => {
    expect(queuedFields('coupon')).toEqual(['description'])
    expect(fieldOf('coupon', 'code')).toEqual({ policy: 'keep', kind: 'short' })
    expect(queuedFields('offer')).toEqual(['title', 'subtitle', 'badge_text', 'cta_label'])
    for (const f of ['slug', 'starts_at', 'ends_at', 'badge_color', 'image_url']) expect(queuedFields('offer')).not.toContain(f)
    expect(queuedFields('payment_offer')).toEqual(['title_override'])
  })

  it('skips generated per-shopper coupons', () => {
    expect(contentEntity('coupon').liveWhere).toContain('auto_generated = false')
  })

  it('lays offer translations over a row', () => {
    const found = new Map([[['offer', 'o1', 'title'].join('\u0000'), 'दिवाली सेल']])
    const [row] = applyTranslations([{ id: 'o1', title: 'Diwali sale', subtitle: 'Up to 50% off' }], OFFER, found)
    expect(row).toEqual({ id: 'o1', title: 'दिवाली सेल', subtitle: 'Up to 50% off' })
  })
})
