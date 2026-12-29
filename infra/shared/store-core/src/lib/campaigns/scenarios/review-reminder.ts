import { queryMany } from '@/lib/shared/db'
import { FULFILLED_SQL } from '@/lib/orders/fulfilled-status'
import { generateReviewToken } from '@/lib/auth/jwt'
import { apiBaseUrl } from '@/lib/shared/customer-links'
import { fetchUserContext, resolveCoupon, sendCampaignEmail, renderItemRows } from '@/lib/shared/automation-emails'
import { customerLines } from '@/lib/messaging/content'
import { sendCampaignWhatsApp } from '@/lib/campaigns/whatsapp-dispatch'
import { sendCampaignPush } from '@/lib/campaigns/push-dispatch'
import { days, minutes, readDurationParam, cooldownMinutes } from '../duration'
import type { ScenarioModule } from '../types'
import { buyerContactSql } from '@/lib/marketplace/buyer-contact'

interface Params extends Record<string, unknown> {
  lookbackDays: number
  maxRecipientsPerSweep: number
  whatsappEnabled: boolean
  smsEnabled: boolean
  pushEnabled?: boolean
}

interface Row {
  id: string
  user_id: string
  order_number: string
}

export const reviewReminder: ScenarioModule<Params, Row> = {
  kind: 'review_reminder',
  name: 'Review Reminder',
  description: 'Sent N hours after delivery if no review left',
  trigger:
    "Fires after delivery + the campaign's delay, but only if the customer hasn't already reviewed any product from that order. One send per order. Stops if a review is left after the email goes out.",
  defaultParams: {
    lookbackDays: days(30),
    maxRecipientsPerSweep: 50,
    whatsappEnabled: false,
    smsEnabled: false,
    pushEnabled: false,
  },
  paramSchema: {
    lookbackDays: {
      type: 'duration',
      min: minutes(1),
      max: days(90),
      recommendedUnit: 'days',
      label: 'Lookback',
      description: 'Only consider orders delivered in the last N days',
    },
    maxRecipientsPerSweep: {
      type: 'integer',
      min: 1,
      max: 500,
      label: 'Max recipients per run',
      description: 'Hard limit per sweep',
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
    const lookbackMin = readDurationParam(params, 'lookbackDays') ?? days(30)
    return queryMany<Row>(
      `
      SELECT o.id, o.user_id, o.order_number
      FROM orders o
      JOIN users u ON u.id = o.user_id
      LEFT JOIN business_profiles bp ON bp.user_id = u.id
      WHERE ${FULFILLED_SQL}
        AND ${buyerContactSql()}
        AND o.delivered_at < NOW() - ($2 || ' hours')::interval
        AND o.delivered_at > NOW() - ($3 || ' minutes')::interval
        AND u.marketing_opt_out = FALSE AND u.is_active = TRUE
        AND (bp.user_id IS NULL OR bp.approval_status != 'approved')
        AND NOT EXISTS (
          SELECT 1 FROM product_reviews pr
          JOIN order_items oi ON oi.product_id = pr.product_id
          WHERE oi.order_id = o.id AND pr.user_id = o.user_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM email_campaigns_sent ecs
          WHERE ecs.campaign_kind = $1
            AND ecs.channel = 'email'
            AND ecs.reference_id = o.id::text
        )
        -- review_request and review_reminder target the same orders; one review email per order.
        AND NOT EXISTS (
          SELECT 1 FROM email_campaigns_sent ecs
          WHERE ecs.campaign_kind = 'review_request'
            AND ecs.channel = 'email'
            AND ecs.reference_id = o.id::text
        )
      LIMIT $4
    `,
      [campaign.kind, campaign.delay_hours, String(lookbackMin), params.maxRecipientsPerSweep]
    )
  },

  async send(row, { campaign, params }) {
    const user = await fetchUserContext(row.user_id)
    if (!user) return { ok: false, reason: 'no_user' }

    const items = await queryMany<{
      name: string
      product_id: string
      product_slug: string | null
      image_url: string | null
    }>(
      `
      SELECT oi.product_name AS name,
             oi.product_id::text AS product_id,
             p.slug AS product_slug,
             (SELECT image_url FROM product_images WHERE product_id = oi.product_id ORDER BY display_order ASC LIMIT 1) AS image_url
      FROM order_items oi
      LEFT JOIN products p ON p.id = oi.product_id
      WHERE oi.order_id = $1::uuid
      LIMIT 8
    `,
      [row.id]
    )

    // Each item opens its own review page (storefront only), signed for this order and customer.
    const storeBase = await apiBaseUrl()
    const lines = await customerLines(items, user)
    const itemsHtml = renderItemRows(
      await Promise.all(
        lines.items.map(async i => ({
          name: i.name,
          imageUrl: i.image_url,
          productUrl: i.product_id
            ? `${storeBase}/review?token=${encodeURIComponent(
                await generateReviewToken({ orderId: row.id, productId: i.product_id, userId: row.user_id })
              )}`
            : null,
        }))
      )
    )

    const { couponCode, discountPercent } = await resolveCoupon(campaign, row.user_id)

    const ctaUrl = `${user.baseUrl}/account/orders/${encodeURIComponent(row.id)}`
    const emailResult = await sendCampaignEmail({
      campaign,
      user,
      referenceId: row.id,
      vars: {
        firstName: user.first_name || 'there',
        orderNumber: row.order_number,
        itemsHtml,
        couponCode,
        discountPercent,
        ctaUrl,
      },
    })
    if ((params as any).whatsappEnabled || (params as any).smsEnabled || params.pushEnabled) {
      const msgVars = {
        orderNumber: row.order_number,
        url: ctaUrl,
      }
      if ((params as any).whatsappEnabled || (params as any).smsEnabled) sendCampaignWhatsApp(campaign.kind, row.user_id, msgVars, cooldownMinutes(params)).catch(() => {})
      if (params.pushEnabled) sendCampaignPush(campaign.kind, row.user_id, msgVars, cooldownMinutes(params)).catch(() => {})
    }
    return emailResult
  },
}
