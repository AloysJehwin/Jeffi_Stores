import type { Translate } from '@jeffi/i18n'
import { query, queryOne } from '@/lib/shared/db'
import { currentBrandName } from '@/lib/catalog/brand'
import { signClick } from '@/lib/shared/click-links'
import { FREQUENCY_CAP_HOURS, cooldownMinutes, days, hours, readDurationParam } from '@/lib/campaigns/duration'

export type CampaignKind =
  | 'abandoned_cart'
  | 'abandoned_checkout'
  | 'post_purchase'
  | 'review_reminder'
  | 'winback_90'
  | 'winback_180'
  | 'restock'
  | 'price_drop'
  | 'viewed_product'
  | 'viewed_category'
  | 'high_value_cart'
  | 'cart_price_drop'
  | 'wishlist_reminder'
  | 'review_photo_followup'
  | 'back_in_stock_wishlist'
  | 'first_purchase_nudge'
  | 'second_purchase_nudge'
  | 'signup_anniversary'
  | 'replenishment'
  | 'subscription_renewal'
  | 'loyalty_tier_upgrade'
  | 'loyalty_points_reminder'
  | 'referral_invite'
  | 'birthday'
  | 'birthday_collect'
  | string

export interface Campaign {
  kind: CampaignKind
  name: string
  description: string | null
  enabled: boolean
  delay_hours: number
  discount_percent: number
  coupon_id: string | null
  subject_template: string
  body_template: string
  last_run_at: string | null
  /** Email layout preset key (email-layouts.ts). Defaults to 'classic'. */
  template_layout?: string | null
  /** 'richtext' (body_template) or 'blocks' (blocks JSON). Defaults to 'richtext'. */
  template_mode?: string | null
  /** Block-builder document when template_mode === 'blocks'. */
  blocks?: unknown
  /** Plain-text SMS body with variable tokens. */
  sms_template?: string | null
  /** WhatsApp approved Content template SID + filled variables + optional header image. */
  wa_template_sid?: string | null
  wa_variables?: Record<string, string> | null
  wa_header_image_url?: string | null
  /** Linked templates-library slugs (null = legacy inline content above). */
  email_template_slug?: string | null
  sms_template_slug?: string | null
  wa_template_slug?: string | null
}

function resolveAppUrl(): string {
  const isLocalhost = (v: string | undefined) =>
    !!v && /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(v)
  const isProd = process.env.NODE_ENV === 'production'
  const pickFirst = (vals: Array<string | undefined>) => vals.find(v => v && (!isProd || !isLocalhost(v))) || ''
  const candidate =
    pickFirst([
      process.env.NEXT_PUBLIC_APP_URL,
      process.env.APP_URL,
      process.env.NEXT_PUBLIC_BASE_URL,
      process.env.BASE_URL,
    ]) ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
    (isProd ? 'https://jeffistores.in' : 'http://localhost:3000')
  return candidate.replace(/\/$/, '')
}

const APP_URL = resolveAppUrl()

export async function getCampaign(kind: CampaignKind): Promise<Campaign | null> {
  return queryOne<Campaign>(`SELECT * FROM campaigns WHERE kind = $1`, [kind])
}

export async function getAllCampaigns(): Promise<Campaign[]> {
  const result = await query<Campaign>(`SELECT * FROM campaigns ORDER BY name`)
  return result.rows
}

export async function canSendMarketing(
  userId: string,
  campaignKind: CampaignKind,
  // Phone channels (WhatsApp/SMS) ride along with the email the same run just sent and dedup per channel
  // themselves — the email frequency cap would always block them. They also don't need an email address.
  opts: { phoneChannel?: boolean } = {}
): Promise<{ ok: boolean; reason?: string }> {
  const user = await queryOne<{ marketing_opt_out: boolean; email: string | null; is_active: boolean }>(
    `SELECT marketing_opt_out, email, is_active FROM users WHERE id = $1`,
    [userId]
  )
  if (!user) return { ok: false, reason: 'user_not_found' }
  if (!user.email && !opts.phoneChannel) return { ok: false, reason: 'no_email' }
  if (!user.is_active) return { ok: false, reason: 'inactive_user' }
  if (user.marketing_opt_out) return { ok: false, reason: 'opted_out' }

  const campaign = await getCampaign(campaignKind)
  if (!campaign) return { ok: false, reason: 'campaign_not_found' }
  if (!campaign.enabled) return { ok: false, reason: 'campaign_disabled' }
  if (opts.phoneChannel) return { ok: true }

  // Per-campaign anti-spam window: the campaign's own send cooldown is authoritative when configured
  // (so a deliberately short cooldown isn't force-held). Fall back to the global FREQUENCY_CAP_HOURS
  // floor only when the campaign sets no cooldown — the backstop against an unconfigured over-send.
  const params = (campaign as unknown as { parameters?: Record<string, unknown> }).parameters
  const hasCooldown =
    !!params &&
    (params.sendCooldown !== undefined && params.sendCooldown !== null
      ? true
      : typeof params.sendCooldownDays === 'number' && params.sendCooldownDays > 0)
  const windowMinutes = hasCooldown ? cooldownMinutes(params as Record<string, unknown>) : hours(FREQUENCY_CAP_HOURS)

  // Count only real email sends: whatsapp/sms dedup markers live in this same table (channel column)
  // and must not trip the email frequency cap.
  const recent = await queryOne<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM email_campaigns_sent
     WHERE user_id = $1 AND campaign_kind = $2 AND channel = 'email'
       AND sent_at > NOW() - (${Number(windowMinutes)}::text || ' minutes')::interval`,
    [userId, campaignKind]
  )
  if (recent && parseInt(recent.cnt, 10) >= 1) {
    return { ok: false, reason: 'frequency_cap' }
  }

  // Per-person cap (campaign parameter; 0 or unset = no limit). Counted from email_logs, one row per email:
  // email_campaigns_sent keeps one row per reference, which a repeat send overwrites.
  const cap = Number(params?.maxSendsPerPerson) || 0
  if (cap > 0) {
    const capWindow = readDurationParam(params as Record<string, unknown>, 'maxSendsWindow') ?? days(30)
    const sent = await queryOne<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM email_logs
       WHERE user_id = $1 AND template_name = $2 AND status = 'sent'
         AND sent_at > NOW() - (${Number(capWindow)}::text || ' minutes')::interval`,
      [userId, campaignKind]
    )
    if (sent && parseInt(sent.cnt, 10) >= cap) return { ok: false, reason: 'person_cap' }
  }

  return { ok: true }
}

export async function alreadySentForReference(
  campaignKind: CampaignKind,
  userId: string,
  referenceId: string | null,
  // Cooldown window (MINUTES) for a NON-null reference: the same reference re-qualifies after this many
  // minutes, so a recurring campaign resends on the next cycle instead of being blocked forever — and a
  // sub-day cooldown (e.g. a 1-minute test cooldown) is honored exactly, matching the eligibility preview.
  // Omit/undefined keeps the legacy "ever sent → blocked" behavior for one-shot references. A null
  // reference always uses the global FREQUENCY_CAP_HOURS. (#campaign)
  cooldownMinutes?: number | null
): Promise<boolean> {
  const timeFilter =
    referenceId === null
      ? `AND sent_at > NOW() - INTERVAL '${FREQUENCY_CAP_HOURS} hours'`
      : typeof cooldownMinutes === 'number' && cooldownMinutes > 0
        ? `AND sent_at > NOW() - (${Number(cooldownMinutes)}::text || ' minutes')::interval`
        : ''
  const row = await queryOne<{ id: string }>(
    `SELECT id FROM email_campaigns_sent
     WHERE campaign_kind = $1 AND user_id = $2
       AND COALESCE(reference_id, '') = COALESCE($3, '')
       AND unsubscribed_at IS NULL AND bounced_at IS NULL AND complained_at IS NULL
       ${timeFilter}
     LIMIT 1`,
    [campaignKind, userId, referenceId]
  )
  return row !== null
}

export async function recordSent(params: {
  campaignKind: CampaignKind
  userId: string
  referenceId?: string | null
  messageId?: string | null
  metadata?: Record<string, unknown>
  // Which channel this row records. Email reads filter channel='email' so a whatsapp/sms dedup marker
  // can never block an email send (or vice-versa). Defaults to 'email'.
  channel?: 'email' | 'whatsapp' | 'sms' | 'push'
}): Promise<string | null> {
  try {
    // The dedup unique index (campaign_kind,user_id,coalesce(reference_id,'')) is permanent, so a
    // recurring reference (e.g. seq1) can only be inserted once. The time-window gate
    // (alreadySentForReference) already decides WHETHER to resend; on a resend we refresh the existing
    // row's sent_at rather than letting the INSERT fail (which used to abort the send → "Sent 0").
    const result = await query<{ id: string }>(
      `INSERT INTO email_campaigns_sent
         (campaign_kind, user_id, reference_id, message_id, metadata, channel)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (campaign_kind, user_id, COALESCE(reference_id, ''::character varying))
         WHERE unsubscribed_at IS NULL AND bounced_at IS NULL AND complained_at IS NULL
         DO UPDATE SET sent_at = now(),
                       message_id = EXCLUDED.message_id,
                       metadata = EXCLUDED.metadata,
                       channel = EXCLUDED.channel
       RETURNING id`,
      [
        params.campaignKind,
        params.userId,
        params.referenceId ?? null,
        params.messageId ?? null,
        JSON.stringify(params.metadata ?? {}),
        params.channel ?? 'email',
      ]
    )
    const sentId = result.rows[0]?.id ?? null
    if (sentId) {
      await query(
        `INSERT INTO campaign_send_counts (campaign_kind, user_id, send_count, last_sent_at)
         VALUES ($1, $2, 1, NOW())
         ON CONFLICT (campaign_kind, user_id) DO UPDATE
           SET send_count   = campaign_send_counts.send_count + 1,
               last_sent_at = NOW()`,
        [params.campaignKind, params.userId]
      )
    }
    return sentId
  } catch {
    return null
  }
}

export async function generateCouponForCampaign(params: {
  campaignKind: CampaignKind
  discountPercent: number
  expiresInDays: number
  minPurchaseAmount?: number
  maxDiscountAmount?: number
}): Promise<string | null> {
  // Reuse an existing active campaign-level coupon if one exists
  const existing = await queryOne<{ id: string; code: string }>(
    `SELECT id, code FROM coupons
     WHERE auto_generated = TRUE
       AND generated_for_campaign = $1
       AND generated_for_user_id IS NULL
       AND is_active = TRUE
       AND (valid_until IS NULL OR valid_until > NOW())
     ORDER BY created_at DESC LIMIT 1`,
    [params.campaignKind]
  )
  if (existing) {
    // Ensure campaigns.coupon_id is set even if it was cleared
    await query(`UPDATE campaigns SET coupon_id = $1 WHERE kind = $2 AND (coupon_id IS NULL OR coupon_id != $1)`, [
      existing.id,
      params.campaignKind,
    ])
    return existing.code
  }

  const prefix = params.campaignKind.startsWith('winback') ? 'BACK' : 'OFFER'
  const random = Math.random().toString(36).slice(2, 8).toUpperCase()
  const code = `${prefix}-${random}`
  const validUntil = new Date(Date.now() + params.expiresInDays * 86400000)

  try {
    const result = await query<{ id: string }>(
      `INSERT INTO coupons
         (code, description, discount_type, discount_value, min_purchase_amount, max_discount_amount,
          usage_limit, usage_limit_per_user, valid_from, valid_until, is_active,
          auto_generated, generated_for_user_id, generated_for_campaign)
       VALUES ($1, $2, 'percentage', $3, $4, $5, 500, 1, NOW(), $6, TRUE, TRUE, NULL, $7)
       RETURNING id`,
      [
        code,
        `Auto-generated for ${params.campaignKind}`,
        params.discountPercent,
        params.minPurchaseAmount ?? 100,
        params.maxDiscountAmount ?? null,
        validUntil.toISOString(),
        params.campaignKind,
      ]
    )
    const couponId = result.rows[0]?.id
    if (couponId) {
      await query(`UPDATE campaigns SET coupon_id = $1 WHERE kind = $2`, [couponId, params.campaignKind])
    }
    return code
  } catch (err) {
    console.error('[marketing] coupon generation failed', params.campaignKind, err)
    return null
  }
}

export async function getAssignedCouponCode(
  couponId: string
): Promise<{ code: string; discountValue: number; discountType: string } | null> {
  return queryOne<{ code: string; discountValue: number; discountType: string }>(
    `SELECT code, discount_value::float AS "discountValue", discount_type AS "discountType"
     FROM coupons WHERE id = $1 AND is_active = TRUE AND (valid_until IS NULL OR valid_until > NOW())`,
    [couponId]
  )
}

export function buildUnsubscribeUrl(token: string, campaignKind: CampaignKind | 'messaging', baseUrl: string = APP_URL): string {
  return `${baseUrl}/api/unsubscribe?token=${token}&campaign=${campaignKind}`
}

export function buildTrackingPixelUrl(sentId: string, baseUrl: string = APP_URL): string {
  return `${baseUrl}/api/email-events/open?id=${sentId}`
}

/** The signed click link for a destination, or the destination itself when links can't be signed. */
export function buildClickTrackingUrl(sentId: string, destinationUrl: string, baseUrl: string = APP_URL): string {
  const sig = signClick(baseUrl, sentId, destinationUrl)
  if (!sig) return destinationUrl
  // The destination goes last: a chat app can drop a trailing "-" of the signature from a link in plain text.
  return `${baseUrl}/api/email-events/click?id=${sentId}&s=${sig}&url=${encodeURIComponent(destinationUrl)}`
}

export function rewriteLinksForTracking(html: string, sentId: string, baseUrl: string = APP_URL): string {
  return html.replace(/href="(https?:\/\/[^"]+)"/g, (_match, url) => {
    // "&amp;" in the html is "&" in the address.
    return `href="${buildClickTrackingUrl(sentId, url.replace(/&amp;/g, '&'), baseUrl)}"`
  })
}

export function renderTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key) => {
    const v = vars[key]
    return v != null ? String(v) : ''
  })
}

export function wrapWithTracking(
  html: string,
  sentId: string,
  unsubscribeUrl: string,
  baseUrl: string = APP_URL,
  storeName?: string,
  t?: Translate
): string {
  const rewritten = rewriteLinksForTracking(html, sentId, baseUrl)
  const pixel = `<img src="${buildTrackingPixelUrl(sentId, baseUrl)}" width="1" height="1" alt="" style="display:none;"/>`
  return rewritten + pixel + unsubscribeFooter(unsubscribeUrl, storeName, t)
}

/** `t` is the recipient's email.marketing translator; left out, English. i18n-keys: email.marketing.* */
export function unsubscribeFooter(unsubscribeUrl: string, storeName?: string, t?: Translate): string {
  const store = storeName || currentBrandName()
  const link = (chunks: string) => `<a href="${unsubscribeUrl}" style="color: #6b7280; text-decoration: underline;">${chunks}</a>`
  return `
    <div style="margin-top: 32px; padding-top: 16px; border-top: 1px solid #e5e7eb; color: #6b7280; font-size: 12px; text-align: center;">
      <p>${t ? t('receiving', { store }) : `You're receiving this email because you signed up at ${store}.`}<br/>
      ${t ? t.markup('unsubscribe', { link }) : `${link('Unsubscribe')} from marketing emails.`}</p>
    </div>
  `
}

export async function attributeConversion(userId: string, orderId: string): Promise<void> {
  try {
    await query(
      `UPDATE email_campaigns_sent
       SET converted_at = NOW(), conversion_order_id = $2
       WHERE id = (
         SELECT id FROM email_campaigns_sent
         WHERE user_id = $1
           AND clicked_at IS NOT NULL
           AND converted_at IS NULL
           AND clicked_at > NOW() - INTERVAL '7 days'
         ORDER BY clicked_at DESC
         LIMIT 1
       )`,
      [userId, orderId]
    )
  } catch {}
}
