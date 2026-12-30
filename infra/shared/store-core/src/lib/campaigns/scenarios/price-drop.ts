import { queryMany } from '@/lib/shared/db'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { unitSymbol } from '@jeffi/api-contracts/src/unit-symbol'
import { moneyText } from '@/lib/orders/store-money'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { cooldownMinutes } from '../duration'
import { PRICE_VARIES_SQL, PRODUCT_IN_STOCK_SQL, SAVED_PRICE_SQL, SOLD_PACK_SQL, SOLD_PRICE_SQL, SOLD_PRIOR_PRICE_SQL } from '@/lib/queries/shared'
import {
  fetchUserContext,
  fetchProductImageUrl,
  resolveCoupon,
  sendCampaignEmail,
  renderHeroProduct,
} from '@/lib/shared/automation-emails'
import { sendCampaignWhatsApp } from '@/lib/campaigns/whatsapp-dispatch'
import { sendCampaignPush } from '@/lib/campaigns/push-dispatch'
import { customerLines } from '@/lib/messaging/content'
import { PRODUCT_LINE } from '@/lib/i18n/content/entities/messaging'
import {
  NOT_RECENTLY_EMAILED_SQL,
  SAVED_ITEMS_SQL,
  settleWishlistEvent,
  syncWishlistSnapshots,
} from './_wishlist-base'
import type { ScenarioModule } from '../types'
import { PRODUCT_CONTENT_SQL, productContentVars } from '@/lib/campaigns/product-content'

interface Params extends Record<string, unknown> {
  priceDropThresholdPct: number
  maxWatchesPerSweep: number
  whatsappEnabled: boolean
  smsEnabled: boolean
  pushEnabled?: boolean
}

interface Row {
  user_id: string
  product_id: string
  product_name: string
  product_slug: string
  /** What the shop sells it for, when saved and today: the lowest option's price, a whole pack's where only packs are sold. */
  snapshot_price: string
  current_price: string
  prior_price?: number | null
  price_varies?: boolean
  pack?: string | null
}

export const priceDrop: ScenarioModule<Params, Row> = {
  kind: 'price_drop',
  name: 'Price Drop',
  description: 'Saved product price dropped',
  trigger:
    "Fires when a product on the wishlist or saved for later in the cart costs at least the configured threshold % less than when it was saved (with options: its lowest price). Only for active products that are in stock. The wishlist snapshot is refreshed once the email is sent, so a further drop notifies again.",
  defaultParams: { priceDropThresholdPct: 5, maxWatchesPerSweep: 100, whatsappEnabled: false, smsEnabled: false, pushEnabled: false },
  paramSchema: {
    priceDropThresholdPct: {
      type: 'integer',
      min: 1,
      max: 90,
      label: 'Price drop threshold %',
      description: 'Email only when the new price is at least this % cheaper than the snapshot',
    },
    maxWatchesPerSweep: {
      type: 'integer',
      min: 1,
      max: 1000,
      label: 'Max watches per run',
      description: 'Hard limit on wishlist rows scanned',
    },
    whatsappEnabled: {
      type: 'boolean',
      label: 'Also send via WhatsApp',
      description: "Additionally send this campaign to the customer's WhatsApp when a phone number is on file",
    },
    smsEnabled: {
      type: 'boolean',
      label: 'Also send via SMS',
      description: "Additionally send this campaign as a text SMS when a phone number is on file (off by default)",
    },
    pushEnabled: {
      type: 'boolean',
      label: 'Also send as an app push',
      description: 'Additionally notify the customer in the store app (quiet hours and the 2-a-day push limit apply)',
    },
  },

  async findEligible({ campaign, params }) {
    await syncWishlistSnapshots()
    const factor = (100 - params.priceDropThresholdPct) / 100
    return queryMany<Row>(
      `
      SELECT wi.user_id, wi.product_id, p.name AS product_name, p.slug AS product_slug, ${PRODUCT_CONTENT_SQL},
             cost.saved::numeric(12,2)::text AS snapshot_price,
             cost.today::numeric(12,2)::text AS current_price,
             ${SOLD_PRIOR_PRICE_SQL}::float AS prior_price, ${PRICE_VARIES_SQL} AS price_varies, ${SOLD_PACK_SQL} AS pack
      FROM ${SAVED_ITEMS_SQL} wi
      JOIN products p ON p.id = wi.product_id
      JOIN users u ON u.id = wi.user_id
      CROSS JOIN LATERAL (SELECT ${SAVED_PRICE_SQL} AS saved, ${SOLD_PRICE_SQL} AS today) cost
      WHERE u.marketing_opt_out = FALSE AND u.is_active = TRUE AND u.is_guest = FALSE
        AND p.is_active = TRUE
        AND wi.snapshot_taken_at IS NOT NULL
        AND cost.today < cost.saved * $2
        AND ${PRODUCT_IN_STOCK_SQL}
        AND ${NOT_RECENTLY_EMAILED_SQL}
      ORDER BY wi.snapshot_taken_at ASC
      LIMIT $3
    `,
      [campaign.kind, factor, params.maxWatchesPerSweep]
    )
  },

  async send(row, { campaign, params }) {
    const user = await fetchUserContext(row.user_id)
    if (!user) return { ok: false, reason: 'no_user' }
    const line = await customerLines([row], user, PRODUCT_LINE)
    const mine = line.items[0]
    const name = line.one(0, 'product_name')

    const oldPrice = parseFloat(row.snapshot_price)
    const newPrice = parseFloat(row.current_price)

    const { couponCode, discountPercent } = await resolveCoupon(campaign, row.user_id)
    const productImageUrl = await fetchProductImageUrl(row.product_id)
    const productUrl = `${user.baseUrl}/products/${row.product_slug}`
    const prior = row.prior_price ?? newPrice
    const productCard = renderHeroProduct({
      name: mine.product_name,
      imageUrl: productImageUrl,
      productUrl,
      oldPrice,
      newPrice,
      from: row.price_varies,
      pack: row.pack,
      priorPrice: prior,
    })

    const result = await sendCampaignEmail({
      campaign,
      user,
      referenceId: `${row.product_id}:${row.snapshot_price}`,
      vars: {
        firstName: user.first_name || 'there',
        productName: mine.product_name,
        ...productContentVars(mine),
        productImageUrl,
        productCard,
        oldPrice: Math.round(oldPrice).toString(),
        newPrice: Math.round(newPrice).toString(),
        priorPrice: Math.round(prior).toString(),
        couponCode,
        discountPercent,
        ctaUrl: productUrl,
      },
    })

    await settleWishlistEvent(result, row.user_id, row.product_id)
    // India's headline keeps whole rupees; a store abroad shows its own currency with cents.
    const { currency } = await getStoreRegion().catch(() => INDIA_REGION)
    const price = moneyText(currency === DEFAULT_CURRENCY ? Math.round(newPrice) : newPrice, currency, {})
    const headline = `${name.value} is now ${row.price_varies ? 'from ' : ''}${price}${row.pack ? ` / ${unitSymbol(row.pack)}` : ''}`
    if ((params.whatsappEnabled || (params as any).smsEnabled) && result.ok) {
      sendCampaignWhatsApp(campaign.kind, row.user_id, {
        headline,
        localized: { product: name.localized },
        code: couponCode || '',
        discount: discountPercent ? String(discountPercent) : '',
      }, cooldownMinutes(params)).catch(() => {})
    }
    if (params.pushEnabled && result.ok) {
      sendCampaignPush(
        campaign.kind,
        row.user_id,
        { headline, product: name.value, localized: { product: name.localized }, imageUrl: productImageUrl ?? undefined, url: productUrl, code: couponCode || '', discount: discountPercent ? String(discountPercent) : '' },
        cooldownMinutes(params)
      ).catch(() => {})
    }

    return result
  },
}
