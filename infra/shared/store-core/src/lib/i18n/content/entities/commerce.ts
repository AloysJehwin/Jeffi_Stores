// Commerce text a store types for shoppers: coupon descriptions, offer pages, payment offer titles.
// Codes, amounts and dates stay out. Per-buyer B2B notes (RFQ replies, quotation notes) are written to one person
// and are not registered: translating them into every store language is the wrong tool.
import type { ContentEntity, ContentField } from '../registry'
import type { LocalizeSpec } from '../overlay'

const translate: ContentField = { policy: 'translate', kind: 'short' }

export const COMMERCE_ENTITIES = {
  coupon: {
    table: 'coupons',
    // No updated_at on coupons: the sweep catches new rows, the edit routes queue the rest.
    changedColumn: 'created_at',
    // Generated per-shopper coupons carry code-written descriptions shown through catalog keys instead.
    liveWhere: 'is_draft = false AND auto_generated = false',
    scopes: { read: 'coupons:read', write: 'coupons:write' },
    context: 'A discount coupon of an Indian online store: the line shoppers see next to its code.',
    fields: { description: translate, code: { policy: 'keep', kind: 'short' } },
  },
  offer: {
    table: 'product_offers',
    changedColumn: 'updated_at',
    liveWhere: 'is_active = true',
    scopes: { read: 'coupons:read', write: 'coupons:write' },
    context: 'A promotion of an Indian online store: its banner title, subtitle, badge and button label.',
    fields: { title: translate, subtitle: translate, badge_text: translate, cta_label: translate },
  },
  payment_offer: {
    table: 'offer_display_settings',
    idColumn: 'offer_id',
    changedColumn: 'updated_at',
    liveWhere: 'is_visible = true',
    scopes: { read: 'coupons:read', write: 'coupons:write' },
    context: 'The title of a bank or card payment offer shown at checkout of an Indian online store.',
    fields: { title_override: translate },
  },
} satisfies Record<string, ContentEntity>

/** A product_offers row (title, subtitle, badge_text, cta_label). */
export const OFFER: LocalizeSpec[] = [{ entity: 'offer' }]
/** A coupon row with its description. */
export const COUPON: LocalizeSpec[] = [{ entity: 'coupon' }]
