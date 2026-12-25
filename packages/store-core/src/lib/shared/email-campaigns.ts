import nodemailer from 'nodemailer'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { createTemplateVariableResolver, renderTemplate } from '@/lib/templates/variables'
import { platformBrandName } from '@/lib/catalog/brand'
import { getEmailLayout } from '@/lib/templates/email-layouts'
import type { PushChannel } from '@/lib/push/copy'
import type { MessagingEmail } from '@/lib/messaging/broadcast-shared'
import type { LibraryTemplate } from '@/lib/messaging/library'
import { sesConnections } from '@jeffi/mail-shell'
import { buyerContactSql } from '@/lib/marketplace/buyer-contact'
import type { Translate } from '@jeffi/i18n'
import { mailFor } from '@/lib/email/recipient'
import { moneyText } from '@/lib/orders/store-money'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'

const transporter = nodemailer.createTransport({
  host: 'email-smtp.us-east-1.amazonaws.com',
  port: 465,
  secure: true,
  auth: {
    user: process.env.SES_SMTP_USER,
    pass: process.env.SES_SMTP_PASSWORD,
  },
})

const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || 'https://jeffistores.in'

type TemplateData = Record<string, string>

function baseLayout(title: string, body: string, baseUrl: string = BASE_URL, layoutKey?: string | null, preheader?: string, lang?: string) {
  return getEmailLayout(layoutKey).render({
    title,
    preheader,
    lang,
    bodyHtml: body,
    footerLines: [
      `&copy; ${new Date().getFullYear()} {store_name} &bull; <a href="${baseUrl}" style="color:#666;">{store_web}</a>`,
    ],
  })
}

function ctaButton(text: string, url: string) {
  return `<a href="${url}" style="display:inline-block;background:#e07b3f;color:#ffffff;text-decoration:none;padding:12px 28px;border-radius:6px;font-weight:600;font-size:15px;margin:16px 0;">${text}</a>`
}

export { baseLayout, ctaButton }

/** The recipient's language for the built-in words of the legacy templates (email.campaign). Left out: English. */
export type CampaignWords = { t: Translate; lang: string }

export function renderCampaignEmail(
  templateKey: string,
  data: TemplateData,
  recipientName?: string,
  baseUrl?: string,
  storeName?: string,
  vars?: Record<string, string>,
  words?: CampaignWords
): { subject: string; html: string; ampHtml?: string } {
  const out = renderCampaignEmailRaw(templateKey, data, recipientName, baseUrl, storeName, words)
  if (!vars) return out
  return {
    subject: renderTemplate(out.subject, vars),
    html: renderTemplate(out.html, vars, { escape: true }),
    ...(out.ampHtml ? { ampHtml: renderTemplate(out.ampHtml, vars, { escape: true }) } : {}),
  }
}

// Leaves {store_name} / {store_web} and any composer tokens for the caller's variables.
function renderCampaignEmailRaw(
  templateKey: string,
  data: TemplateData,
  recipientName?: string,
  baseUrl?: string,
  storeName?: string,
  words?: CampaignWords
): { subject: string; html: string; ampHtml?: string } {
  // i18n-keys: email.campaign.*
  const say = (key: string, english: string, values?: Record<string, string>) => (words ? words.t(key, values) : english)
  const hello = (name?: string) => (name ? say('greeting', `Hi ${name},`, { name }) : say('greetingNoName', 'Hi there,'))
  const attr = (text: string) => text.replace(/"/g, '&quot;')
  const greeting = hello(recipientName)
  const url = baseUrl || BASE_URL
  const brand = storeName?.trim() || platformBrandName()
  const page = (title: string, body: string) => baseLayout(title, body, url, undefined, undefined, words?.lang)

  switch (templateKey) {
    case 'review_request': {
      const subject = data.subject || say('reviewSubject', 'How was your order? Share your thoughts ⭐')
      // Senders pass 'there' for a customer with no name.
      const reviewHello = hello(data.firstName === 'there' ? '' : data.firstName)
      const reviewTitle = say('reviewTitle', 'How did we do?')
      const couponThanks = say('couponThanks', 'As a thank-you, use this code on your next order:')
      const couponOff = data.discountPercent
        ? say('couponOff', `${data.discountPercent}% off your next purchase`, { discount: `${data.discountPercent}%` })
        : ''
      const items: Array<{
        name: string
        imageUrl: string | null
        starLinks: string[]
        reviewUrl?: string
        productUrl?: string
      }> = JSON.parse(data.itemsJson || '[]')
      const appUrl = url
      const ampBaseUrl = url
      // The AMP form posts to the sending store's API, so a tenant's reviews reach its own database.
      const apiBase = data.apiBaseUrl || url

      // Fallback HTML (non-Gmail clients): each product opens its own review page.
      const fallbackLinks = items
        .map(item => {
          // Older item data has no reviewUrl: use its review link without a preselected rating.
          const legacyReview = item.starLinks?.find(Boolean)?.replace(/&rating=\d+$/, '')
          const url = item.reviewUrl || legacyReview || item.productUrl || `${appUrl}/products`
          const img = item.imageUrl
            ? `<img src="${item.imageUrl}" width="48" height="48" style="object-fit:cover;border-radius:6px;display:inline-block;vertical-align:middle;margin-right:10px;" alt="">`
            : ''
          return `<tr><td style="padding:10px 0;border-bottom:1px solid #f0f0f0;">
          <a href="${url}" style="color:#1a3a4a;text-decoration:none;font-size:14px;font-weight:600;display:flex;align-items:center;">
            ${img}<span>${item.name}</span>
          </a>
        </td></tr>`
        })
        .join('')

      const couponBlock = data.couponCode
        ? `
        <p style="margin:20px 0 8px;font-size:14px;color:#555;">${couponThanks}</p>
        <p style="font-size:18px;font-weight:700;color:#e07b3f;letter-spacing:2px;">${data.couponCode}</p>
        ${data.discountPercent ? `<p style="font-size:13px;color:#888;">${couponOff}</p>` : ''}`
        : ''

      const html = page(
        subject,
        `
        <p style="font-size:16px;color:#333;margin:0 0 12px;">${reviewHello}</p>
        <h2 style="font-size:22px;color:#1a3a4a;margin:0 0 8px;">${reviewTitle}</h2>
        <p style="color:#555;line-height:1.6;margin:0 0 20px;">${say('reviewTap', 'We hope you love your recent purchase! Tap a product below to review it.')}</p>
        <table cellpadding="0" cellspacing="0" width="100%">${fallbackLinks}</table>
        ${couponBlock}
      `
      )

      // AMP HTML: inline form per product (Gmail only)
      const placeholder = attr(say('commentPlaceholder', 'Tell us what you think…'))
      const submit = attr(say('submitReview', 'Submit Review'))
      const thanks = say('reviewThanks', 'Thanks for your review!')
      const reviewError = (href: string) => {
        const link = (chunks: unknown) => `<a href="${href}">${chunks}</a>`
        return words ? words.t.markup('reviewError', { link }) : `Something went wrong. ${link('Open in browser')}`
      }
      const ampProductForms = items
        .map((item, idx) => {
          const token = item.starLinks[0]?.match(/token=([^&]+)/)?.[1] ?? ''
          const img = item.imageUrl
            ? `<img src="${item.imageUrl}" width="56" height="56" style="object-fit:cover;border-radius:6px;display:block;" alt="">`
            : ''
          return `
        <div style="padding:16px 0;border-bottom:1px solid #f0f0f0;">
          <table cellpadding="0" cellspacing="0" width="100%"><tr>
            ${img ? `<td width="68" style="vertical-align:top;padding-right:12px;">${img}</td>` : ''}
            <td style="vertical-align:top;">
              <p style="margin:0 0 10px;font-size:14px;font-weight:600;color:#1a3a4a;">${item.name}</p>
              <form method="POST"
                action-xhr="${apiBase}/api/reviews/amp"
                id="review-form-${idx}">
                <input type="hidden" name="token" value="${token}">
                <div style="margin-bottom:10px;">
                  <amp-selector name="rating" layout="container">
                    <span option="1">★</span>
                    <span option="2">★</span>
                    <span option="3">★</span>
                    <span option="4">★</span>
                    <span option="5">★</span>
                  </amp-selector>
                </div>
                <textarea name="comment" placeholder="${placeholder}" rows="3"
                  style="width:100%;padding:8px;border:1px solid #ddd;border-radius:6px;font-size:13px;resize:none;box-sizing:border-box;"
                  required></textarea>
                <div style="margin-top:8px;">
                  <input type="submit" value="${submit}"
                    style="background:#e07b3f;color:#fff;border:none;padding:10px 20px;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;">
                </div>
                <div submit-success>
                  <template type="amp-mustache"><p style="color:#22863a;font-size:14px;font-weight:600;margin:8px 0;">${thanks}</p></template>
                </div>
                <div submit-error>
                  <template type="amp-mustache">${reviewError(item.reviewUrl || item.productUrl || ampBaseUrl + '/products')}</template>
                </div>
              </form>
            </td>
          </tr></table>
        </div>`
        })
        .join('')

      const ampCoupon = data.couponCode
        ? `
        <p style="margin:20px 0 8px;font-size:14px;color:#555;">${couponThanks}</p>
        <p style="font-size:18px;font-weight:700;color:#e07b3f;letter-spacing:2px;">${data.couponCode}</p>
        ${data.discountPercent ? `<p style="font-size:13px;color:#888;">${couponOff}</p>` : ''}`
        : ''

      const ampLang = words && words.lang !== 'en' ? ` lang="${words.lang}"` : ''
      const ampHtml = `<!doctype html>
<html amp4email data-css-strict${ampLang}>
<head>
  <meta charset="utf-8">
  <script async src="https://cdn.ampproject.org/v0.js"></script>
  <script async custom-element="amp-form" src="https://cdn.ampproject.org/v0/amp-form-0.1.js"></script>
  <script async custom-element="amp-selector" src="https://cdn.ampproject.org/v0/amp-selector-0.1.js"></script>
  <script async custom-template="amp-mustache" src="https://cdn.ampproject.org/v0/amp-mustache-0.2.js"></script>
  <style amp4email-boilerplate>body{visibility:hidden}</style>
  <style amp-custom>
    body { margin:0; padding:0; background:#f5f5f5; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; }
    .wrap { max-width:600px; margin:0 auto; background:#fff; }
    .header { background:#1a3a4a; padding:20px 32px; }
    .header a { color:#fff; font-size:20px; font-weight:700; text-decoration:none; }
    .body { padding:28px 32px; }
    amp-selector [option] { cursor:pointer; color:#ddd; font-size:28px; }
    amp-selector [selected] { color:#e07b3f; }
    amp-selector [option]:focus { outline:none; }
  </style>
</head>
<body>
<div class="wrap">
  <div class="header"><a href="${ampBaseUrl}">{store_name}</a></div>
  <div class="body">
    <p style="font-size:16px;color:#333;margin:0 0 12px;">${reviewHello}</p>
    <h2 style="font-size:22px;color:#1a3a4a;margin:0 0 8px;">${reviewTitle}</h2>
    <p style="color:#555;line-height:1.6;margin:0 0 20px;">${say('reviewHere', 'We hope you love your recent purchase! Leave a quick review right here.')}</p>
    ${ampProductForms}
    ${ampCoupon}
  </div>
  <div style="padding:16px;text-align:center;font-size:12px;color:#999;">&copy; ${new Date().getFullYear()} {store_name}</div>
</div>
</body>
</html>`

      return { subject, html, ampHtml }
    }

    case 'review_form_share': {
      const subject =
        data.subject ||
        (data.couponCode
          ? say('formSubjectCode', `Share your experience — get ${data.couponCode}!`, { code: data.couponCode })
          : say('formSubjectReward', 'Share your experience — get a reward!'))
      const formLink = `<a href="${data.formUrl}" style="color:#e07b3f;">${data.formUrl}</a>`
      const html = page(
        subject,
        `
        <p style="font-size:16px;color:#333;margin:0 0 12px;">${greeting}</p>
        <h2 style="font-size:22px;color:#1a3a4a;margin:0 0 16px;">${data.formTitle || say('formTitle', 'Leave Us a Google Review')}</h2>
        <p style="color:#555;line-height:1.6;margin:0 0 20px;">
          ${say('formBody', "We'd love to hear what you think! Leave us a Google review and we'll send you a special discount as a thank-you.")}
        </p>
        ${ctaButton(say('formCta', 'Leave a Review & Claim Reward'), data.formUrl || url)}
        <p style="color:#999;font-size:13px;margin:20px 0 0;">${say('formPaste', `Or paste this link: ${formLink}`, { link: formLink })}</p>
      `
      )
      return { subject, html }
    }

    case 'promotion': {
      const subject = data.subject || data.headline || say('promoSubject', 'Special offer just for you')
      const html = page(
        subject,
        `
        <p style="font-size:16px;color:#333;margin:0 0 12px;">${greeting}</p>
        <h2 style="font-size:24px;color:#1a3a4a;margin:0 0 16px;">${data.headline}</h2>
        <p style="color:#555;line-height:1.6;margin:0 0 20px;">${(data.body || '').replace(/\n/g, '<br>')}</p>
        ${data.ctaUrl ? ctaButton(data.ctaText || say('shopNow', 'Shop Now'), data.ctaUrl) : ''}
      `
      )
      return { subject, html }
    }

    case 'event': {
      const subject = data.subject || say('eventSubject', `You're invited: ${data.eventName}`, { event: String(data.eventName) })
      const html = page(
        subject,
        `
        <p style="font-size:16px;color:#333;margin:0 0 12px;">${greeting}</p>
        <h2 style="font-size:24px;color:#1a3a4a;margin:0 0 8px;">${data.eventName}</h2>
        ${data.eventDate ? `<p style="color:#e07b3f;font-weight:600;margin:0 0 16px;">${data.eventDate}</p>` : ''}
        <p style="color:#555;line-height:1.6;margin:0 0 20px;">${(data.eventDetails || '').replace(/\n/g, '<br>')}</p>
        ${data.ctaUrl ? ctaButton(say('learnMore', 'Learn More'), data.ctaUrl) : ''}
      `
      )
      return { subject, html }
    }

    case 'announcement': {
      const subject = data.subject || data.headline || say('announcementSubject', `An update from ${brand}`, { store: brand })
      const html = page(
        subject,
        `
        <p style="font-size:16px;color:#333;margin:0 0 12px;">${greeting}</p>
        <h2 style="font-size:24px;color:#1a3a4a;margin:0 0 16px;">${data.headline}</h2>
        <p style="color:#555;line-height:1.6;margin:0 0 20px;">${(data.body || '').replace(/\n/g, '<br>')}</p>
        ${ctaButton(say('visitStore', 'Visit Our Store'), url)}
      `
      )
      return { subject, html }
    }

    case 'custom': {
      const subject = data.subject || say('customSubject', `Message from ${brand}`, { store: brand })
      const body = data.htmlBody || ''
      const isFullDoc = /<html[\s>]/i.test(body) || /<!DOCTYPE/i.test(body)
      const html = isFullDoc
        ? body
        : page(subject, `<p style="font-size:16px;color:#333;margin:0 0 12px;">${greeting}</p>${body}`)
      return { subject, html }
    }

    default:
      throw new Error(`Unknown template key: ${templateKey}`)
  }
}

export interface Recipient {
  user_id: string
  /** Null for a customer known only by phone or app; each channel sends to whoever it can reach. */
  email: string | null
  phone?: string | null
  first_name: string | null
  last_name?: string | null
  unsubscribe_token?: string | null
  preferred_locale?: string | null
}

export type MessagingChannels = {
  email?: MessagingEmail
  sms?: { slug: string; vars?: Record<string, string> }
  whatsapp?: { slug: string; vars?: Record<string, string>; media_url?: string; button_url?: string }
  push?: PushChannel
}

// A customer signed in on the app: an install attached to them, or a live app session (an install with
// no push token, e.g. notifications never set up, still counts). App sessions: this build's agent, or
// okhttp / CFNetwork from older builds.
const SIGNED_IN_ON_APP = `(
  EXISTS (SELECT 1 FROM push_devices d WHERE d.user_id = u.id AND d.disabled_at IS NULL)
  OR EXISTS (SELECT 1 FROM auth_sessions s WHERE s.principal_id = u.id AND s.principal_type IN ('customer', 'business')
               AND s.revoked_at IS NULL AND s.expires_at > now()
               AND (s.user_agent LIKE 'JeffiStoresApp/%' OR s.user_agent LIKE 'okhttp/%' OR s.user_agent LIKE '%CFNetwork/%')))`

export const isAppAudience = (audienceType: string) => audienceType === 'app_users' || audienceType === 'app_installs'

// Customers in an audience; each channel then reaches whoever it can (email: an address, SMS and
// WhatsApp: a phone, push: an active app install — see lib/push/broadcast). The app audiences pick
// customers signed in on the app; 'app_installs' also pushes to opted-in signed-out installs. Every
// audience leaves out customers opted out of marketing (an email unsubscribe link, or the app's
// notification settings) — see countAppOptOuts for the composer's hint.
export async function resolveAudience(audienceType: string, audienceFilter: Record<string, unknown>): Promise<Recipient[]> {
  const base = `SELECT u.id AS user_id, u.email, u.phone, u.first_name, u.last_name, u.unsubscribe_token::text AS unsubscribe_token, u.preferred_locale FROM users u`
  const base_cp = `SELECT u.id AS user_id, u.email, u.phone, u.first_name, u.last_name, u.unsubscribe_token::text AS unsubscribe_token, u.preferred_locale FROM users u LEFT JOIN customer_profiles cp ON cp.user_id = u.id`
  const where = `WHERE u.is_active = true AND u.is_guest = false AND u.marketing_opt_out = false`

  if (isAppAudience(audienceType)) {
    return queryMany<Recipient>(`${base} ${where} AND ${SIGNED_IN_ON_APP}`)
  }

  if (audienceType === 'customer_type') {
    const types = audienceFilter.customerTypes as string[]
    return queryMany<Recipient>(`${base_cp} ${where} AND cp.customer_type = ANY($1)`, [types])
  }

  if (audienceType === 'order_history') {
    const days = (audienceFilter.daysSinceOrder as number) || 30
    return queryMany<Recipient>(
      `${base} ${where} AND u.id IN (SELECT DISTINCT user_id FROM orders WHERE created_at > NOW() - INTERVAL '${days} days' AND user_id IS NOT NULL AND ${buyerContactSql('orders')})`
    )
  }

  if (audienceType === 'specific_user') {
    const userId = audienceFilter.userId as string
    return queryMany<Recipient>(
      `SELECT u.id AS user_id, u.email, u.phone, u.first_name, u.last_name, u.unsubscribe_token::text AS unsubscribe_token, u.preferred_locale FROM users u WHERE u.id = $1 AND u.marketing_opt_out = false`,
      [userId]
    )
  }

  if (audienceType === 'tag') {
    const tags = (audienceFilter.tags as string[])?.filter(Boolean) ?? []
    if (!tags.length) return []
    return queryMany<Recipient>(
      `${base} ${where} AND u.id IN (SELECT user_id FROM customer_tags WHERE tag = ANY($1))`,
      [tags]
    )
  }

  if (audienceType === 'segment') {
    const seg = audienceFilter.segment as string
    const segConditions: Record<string, string> = {
      vip: `COALESCE(o.lifetime_value,0)>=50000`,
      loyal: `COALESCE(o.paid_orders,0)>=5 AND COALESCE(o.lifetime_value,0)>=25000`,
      b2b: `(cp.gst_number IS NOT NULL OR cp.company_name IS NOT NULL)`,
      repeat: `COALESCE(o.order_count,0)>=3`,
      one_time: `COALESCE(o.order_count,0)=1`,
      new: `u.created_at>=NOW()-INTERVAL'30 days'`,
      at_risk: `o.last_order_at IS NOT NULL AND o.last_order_at<NOW()-INTERVAL'90 days' AND o.last_order_at>=NOW()-INTERVAL'180 days'`,
      dormant: `o.last_order_at IS NOT NULL AND o.last_order_at<NOW()-INTERVAL'180 days'`,
      lead: `COALESCE(o.order_count,0)=0`,
    }
    const cond = segConditions[seg]
    if (cond) {
      const from = `SELECT u.id AS user_id, u.email, u.phone, u.first_name, u.last_name, u.unsubscribe_token::text AS unsubscribe_token, u.preferred_locale FROM users u LEFT JOIN (SELECT user_id, COUNT(*) AS order_count, SUM(total_amount) AS lifetime_value, MAX(created_at) AS last_order_at, COUNT(*) FILTER (WHERE payment_status='paid') AS paid_orders FROM orders WHERE ${buyerContactSql('orders')} GROUP BY user_id) o ON o.user_id=u.id LEFT JOIN customer_profiles cp ON cp.user_id=u.id`
      return queryMany<Recipient>(`${from} ${where} AND ${cond}`)
    }
  }

  return queryMany<Recipient>(`${base} ${where}`)
}

/** Customers signed in on the app that an app audience leaves out because they opted out of marketing. */
export async function appOptOuts(): Promise<Recipient[]> {
  return queryMany<Recipient>(
    `SELECT u.id AS user_id, u.email, u.phone, u.first_name, u.last_name FROM users u
      WHERE u.is_active = true AND u.is_guest = false AND u.marketing_opt_out = true AND ${SIGNED_IN_ON_APP}
      ORDER BY u.first_name NULLS LAST`
  )
}

/** Of these users, those who already had the day's offer pushes (DAILY_CAP in 24h); a push now is skipped. */
export async function pushCooldownUsers(userIds: string[], cap: number): Promise<Set<string>> {
  if (!userIds.length) return new Set()
  const rows = await queryMany<{ user_id: string }>(
    `SELECT user_id::text FROM push_sends WHERE user_id = ANY($1::uuid[]) AND sent_at > now() - interval '24 hours'
      GROUP BY user_id HAVING count(*) >= $2`,
    [userIds, cap]
  )
  return new Set(rows.map(r => r.user_id))
}

// Sends run a few at a time; SES pacing (lib/shared/ses-pace) keeps email inside the account's rate.
const sendConcurrency = () => sesConnections() + 2

async function eachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<unknown>) {
  let next = 0
  const worker = async () => {
    while (next < items.length) await fn(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

export async function sendCampaign(
  campaignId: string,
  opts?: { concurrency?: number }
): Promise<{ sent: number; failed: number }> {
  const concurrency = opts?.concurrency ?? sendConcurrency()
  const campaign = await queryOne<{
    id: string
    title: string
    template_key: string
    subject: string
    template_data: Record<string, string>
    channels: MessagingChannels | null
    audience_type: string
    audience_filter: Record<string, unknown>
    status: string
  }>('SELECT * FROM email_campaigns WHERE id = $1', [campaignId])

  if (!campaign) throw new Error('Campaign not found')
  if (campaign.status === 'sent') throw new Error('Campaign already sent')

  await query(`UPDATE email_campaigns SET status = 'sending' WHERE id = $1`, [campaignId])

  const recipients = await resolveAudience(campaign.audience_type, campaign.audience_filter)

  // Store identity + custom variables load once; From sender and base URL are tenant-aware.
  const resolveVars = await createTemplateVariableResolver()
  const { campaignMailFromAsync, storeBaseUrlAsync } = await import('@/lib/catalog/brand')
  const fromAddr = await campaignMailFromAsync()
  const baseUrl = await storeBaseUrlAsync()

  // Resolve coupon once
  const sourceCouponId = campaign.audience_filter.couponId as string | undefined
  let sourceCoupon: { id: string; code: string; discount_type: string; discount_value: number } | null = null
  if (sourceCouponId) {
    sourceCoupon = await queryOne(`SELECT id, code, discount_type, discount_value FROM coupons WHERE id = $1`, [
      sourceCouponId,
    ])
  }

  if (campaign.template_key === 'library') {
    const channels = campaign.channels ?? {}
    const r = await sendLibraryMessaging(campaign.id, channels, campaign.subject, recipients, {
      resolveVars, fromAddr, baseUrl, sourceCoupon, concurrency,
    })
    // Push: one log row per install, then drained now (quiet-hours rows wait for the dispatch cron).
    // Dropped when the store has no app or push is off in Site Controls.
    let installs = 0
    const { marketingPushOn } = await import('@/lib/push/marketing')
    if (channels.push && (await marketingPushOn())) {
      const { enqueueCampaignPush, drainCampaignPush, includesSignedOut, pushReach } = await import('@/lib/push/broadcast')
      const signedOut = includesSignedOut(campaign.audience_type)
      const ids = recipients.map(x => x.user_id)
      if (signedOut) installs = (await pushReach([], true)).signedOut
      await enqueueCampaignPush(campaign.id, ids, signedOut)
      const t = await drainCampaignPush({ campaignId: campaign.id, budgetMs: 5 * 60_000 })
      r.sent += t.sent
      r.failed += t.failed
    }
    await query(`UPDATE email_campaigns SET status = 'sent', sent_at = NOW(), recipient_count = $2 WHERE id = $1`, [
      campaignId, recipients.length + installs,
    ])
    return r
  }

  let sent = 0
  let failed = 0

  // Legacy templates are email-only.
  const emailable = recipients.filter((x): x is Recipient & { email: string } => !!x.email)
  const subjects = new Map<string, Promise<string>>()
  const subjectIn = (locale: string) => {
    if (!subjects.has(locale)) {
      subjects.set(locale, (async () => {
        const [{ oneForRecipient }, { BROADCAST_COPY }] = await Promise.all([import('@/lib/messaging/content'), import('@/lib/i18n/content/entities/messaging')])
        return (await oneForRecipient({ id: campaign.id, subject: campaign.subject }, locale, BROADCAST_COPY)).subject
      })())
    }
    return subjects.get(locale)!
  }

  await eachLimited(emailable, concurrency, async recipient => {
    try {
      const m = await mailFor('email.campaign', {
        kind: 'customer', userId: recipient.user_id, email: recipient.email, preferred: recipient.preferred_locale ?? null,
      })
      let templateData: Record<string, string> = { ...campaign.template_data, subject: await subjectIn(m.locale) }

      if (sourceCoupon) {
        await query(
          `INSERT INTO coupon_eligible_users (coupon_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [sourceCoupon.id, recipient.user_id]
        )
        const discount =
          sourceCoupon.discount_type === 'percentage'
            ? `${sourceCoupon.discount_value}%`
            : moneyText(sourceCoupon.discount_value, m.region?.currency)
        const couponLine = m.t.markup('couponLine', { code: sourceCoupon.code, discount, strong: chunks => `<strong>${chunks}</strong>` })
        templateData = {
          ...templateData,
          body: [
            templateData.body,
            `\n${couponLine}`,
          ]
            .filter(Boolean)
            .join('\n'),
        }
      }

      const vars = resolveVars({
        recipient: { email: recipient.email, first_name: recipient.first_name, last_name: recipient.last_name },
      })
      const { subject: finalSubject, html: finalHtml } = renderCampaignEmail(
        campaign.template_key,
        templateData,
        recipient.first_name || undefined,
        baseUrl,
        vars.store_name,
        vars,
        { t: m.t, lang: m.locale }
      )
      await sendAuditedMail({
        from: fromAddr,
        to: recipient.email,
        subject: finalSubject,
        html: finalHtml,
        kind: 'campaign',
        templateName: campaign.template_key,
        entityType: 'email_campaigns',
        entityId: campaignId,
        userId: recipient.user_id,
        locale: m.locale,
      })
      await query(`INSERT INTO email_campaign_logs (campaign_id, email, status) VALUES ($1, $2, 'sent')`, [
        campaignId,
        recipient.email,
      ])
      sent++
    } catch (err) {
      await query(
        `INSERT INTO email_campaign_logs (campaign_id, email, status, error) VALUES ($1, $2, 'failed', $3)`,
        [campaignId, recipient.email, String(err)]
      )
      failed++
    }
  })

  await query(`UPDATE email_campaigns SET status = 'sent', sent_at = NOW(), recipient_count = $2 WHERE id = $1`, [
    campaignId,
    sent + failed,
  ])

  return { sent, failed }
}

type Coupon = { id: string; code: string; discount_type: string; discount_value: number }

// Site Controls WhatsApp toggle (sendByTemplate below doesn't check it).
async function whatsappChannelOn(): Promise<boolean> {
  try {
    const { getFeatureFlags } = await import('@/lib/catalog/site-controls')
    return (await getFeatureFlags()).whatsappEnabled
  } catch {
    return process.env.WHATSAPP_DISABLED !== 'true'
  }
}

async function logSend(campaignId: string, channel: string, to: string, ok: boolean, error?: string, locale?: string | null) {
  await query(
    `INSERT INTO email_campaign_logs (campaign_id, email, channel, to_address, status, error, locale) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [campaignId, channel === 'email' ? to : null, channel, to, ok ? 'sent' : 'failed', error ?? null, locale ?? null]
  )
}

const alreadySent = (campaignId: string, channel: string, to: string) =>
  queryOne(`SELECT 1 FROM email_campaign_logs WHERE campaign_id = $1 AND channel = $2 AND to_address = $3 AND status = 'sent'`, [
    campaignId, channel, to,
  ])

type EmailCopy = { email: MessagingEmail; template: LibraryTemplate | null; subject: string }

// The broadcast's email in a recipient's language, once per language: the store's own subject, preheader
// and composed body (the overlay), and the library template's copy in that language when it has one.
function broadcastEmailIn(campaignId: string, email: MessagingEmail | undefined, english: LibraryTemplate | null, fallbackSubject: string) {
  const byLocale = new Map<string, Promise<EmailCopy>>()
  return (locale: string): Promise<EmailCopy> => {
    if (!email) return Promise.resolve({ email: {} as MessagingEmail, template: english, subject: fallbackSubject })
    let hit = byLocale.get(locale)
    if (!hit) {
      hit = (async () => {
        const [{ oneForRecipient }, { BROADCAST_COPY }, { getLibraryTemplate }] = await Promise.all([
          import('@/lib/messaging/content'), import('@/lib/i18n/content/entities/messaging'), import('@/lib/messaging/library'),
        ])
        const composed = email.mode === 'custom' && email.format !== 'blocks'
        const [own, theirs] = await Promise.all([
          oneForRecipient(
            { id: campaignId, subject: fallbackSubject, email_subject: email.subject ?? '', email_preheader: email.preheader ?? '', ...(composed ? { email_body: email.body ?? '' } : {}) },
            locale, BROADCAST_COPY
          ),
          english && email.slug && locale !== 'en' ? getLibraryTemplate('email', email.slug, locale).catch(() => null) : null,
        ])
        return {
          email: { ...email, subject: own.email_subject || email.subject, preheader: own.email_preheader || email.preheader, ...(composed ? { body: own.email_body } : {}) },
          template: theirs && theirs.locale === locale ? theirs : english,
          subject: own.subject || fallbackSubject,
        }
      })()
      byLocale.set(locale, hit)
    }
    return hit
  }
}

// broadcastScenario's own English words ('there', '20% off') in the recipient's language.
async function scenarioIn(vars: Record<string, string>, coupon: Coupon | null, locale: string | null | undefined, currency?: string | null): Promise<Record<string, string>> {
  if (!locale || locale === 'en') return vars
  const { getTranslator } = await import('@jeffi/i18n/load')
  const t = await getTranslator(locale, 'messaging').catch(() => null)
  if (!t) return vars
  const out = { ...vars }
  if (out.firstName === 'there') out.firstName = t('fallback.name')
  if (coupon && out.discountLabel) {
    const v = Number(coupon.discount_value)
    out.discountLabel = coupon.discount_type === 'percentage'
      ? t('campaignSms.percentOff', { percent: String(v) })
      : t('campaignSms.amountOff', { amount: moneyText(v, currency, {}) })
  }
  return out
}

// Messaging: each picked channel goes to every recipient that has that address. Email is a library template
// or one written in the composer; both render through renderBroadcastEmail, like the preview and test send.
async function sendLibraryMessaging(
  campaignId: string,
  channels: MessagingChannels,
  fallbackSubject: string,
  recipients: Recipient[],
  ctx: {
    resolveVars: Awaited<ReturnType<typeof createTemplateVariableResolver>>
    fromAddr: string
    baseUrl: string
    sourceCoupon: Coupon | null
    concurrency: number
  }
): Promise<{ sent: number; failed: number }> {
  const { getLibraryTemplate } = await import('@/lib/messaging/library')
  const { renderCampaignTemplate } = await import('@/lib/shared/automation-emails')
  const { sendCampaignSMS } = await import('@/lib/shared/sms')
  const { sendByTemplate } = await import('@/lib/shared/send-by-template')
  const { smsTemplate } = await import('@/lib/messaging/sms-template')
  const { recipientLocale } = await import('@/lib/messaging/recipient-locale')
  const { fillActionSlots, plainSlug } = await import('@/lib/messaging/action-slots')
  const { renderBroadcastEmail, loadAttachments } = await import('@/lib/messaging/broadcast-email')
  const { broadcastScenario, isCustomEmail } = await import('@/lib/messaging/broadcast-shared')
  const { buildUnsubscribeUrl } = await import('@/lib/shared/marketing')
  const { apiBaseUrl } = await import('@/lib/shared/customer-links')

  const email = channels.email
  const [emailT, smsT, waT] = await Promise.all([
    email?.slug && !isCustomEmail(email) ? getLibraryTemplate('email', email.slug) : null,
    channels.sms ? getLibraryTemplate('sms', channels.sms.slug) : null,
    channels.whatsapp ? getLibraryTemplate('whatsapp', channels.whatsapp.slug) : null,
  ])
  const waSlots = waT ? [...new Set([...waT.body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map(m => m[1]))] : []
  const waOn = channels.whatsapp ? await whatsappChannelOn() : false
  const waProblem = !channels.whatsapp ? null
    : !waOn ? 'WhatsApp is turned off in Site Controls'
    : !waT ? 'WhatsApp template not found'
    : waT.approval_status !== 'approved' ? 'WhatsApp template is not approved by Meta'
    : waSlots.some(n => !channels.whatsapp!.vars?.[n]?.trim()) ? 'WhatsApp template has unfilled slots'
    : null

  // Email problems that hold for every recipient are found once; a spent SES daily quota stops the rest.
  let emailProblem: string | null = !email ? null : !isCustomEmail(email) && !emailT ? 'Email template not found' : null
  const attachments = email && !emailProblem ? await loadAttachments(email.attachments).catch(e => ((emailProblem = String(e?.message ?? e)), [])) : []
  // A fixed discount reads in the store's currency.
  const { currency } = await getStoreRegion().catch(() => INDIA_REGION)
  const apiBase = email ? await apiBaseUrl() : ''
  const emailIn = broadcastEmailIn(campaignId, email, emailT, fallbackSubject)

  let sent = 0
  let failed = 0
  const tally = (ok: boolean) => (ok ? sent++ : failed++)

  async function one(r: Recipient) {
    const registered = ctx.resolveVars({ recipient: { email: r.email ?? '', first_name: r.first_name, last_name: r.last_name } })
    const coupon = ctx.sourceCoupon
    if (coupon) {
      await query(`INSERT INTO coupon_eligible_users (coupon_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [coupon.id, r.user_id])
    }
    const scenario = (own?: Record<string, string>) => broadcastScenario(r.first_name, coupon, own, currency)

    if (email && r.email && !(await alreadySent(campaignId, 'email', r.email))) {
      try {
        if (emailProblem) throw new Error(emailProblem)
        const unsubscribeUrl = r.unsubscribe_token ? buildUnsubscribeUrl(r.unsubscribe_token, 'messaging', apiBase) : null
        const m = await mailFor('email.marketing', { kind: 'customer', userId: r.user_id, email: r.email, preferred: r.preferred_locale ?? null })
        const own = await emailIn(m.locale)
        const { subject, html } = renderBroadcastEmail({
          email: own.email, template: own.template, scenario: await scenarioIn(scenario(email.vars), coupon, m.locale, currency), registered,
          baseUrl: ctx.baseUrl, fallbackSubject: own.subject, unsubscribeUrl,
          words: { t: m.t, lang: m.locale },
        })
        await sendAuditedMail({
          from: ctx.fromAddr, to: r.email, subject, html, kind: 'campaign', templateName: emailT?.slug ?? 'messaging/custom',
          entityType: 'email_campaigns', entityId: campaignId, userId: r.user_id, locale: m.locale,
          ...(email.reply_to ? { replyTo: email.reply_to } : {}),
          ...(attachments.length ? { attachments } : {}),
          ...(unsubscribeUrl ? { headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
        })
        await logSend(campaignId, 'email', r.email, true); tally(true)
      } catch (e: any) {
        if (e?.name === 'SesQuotaError') emailProblem = e.message
        await logSend(campaignId, 'email', r.email, false, String(e?.message ?? e)); tally(false)
      }
    }

    if (channels.sms && r.phone && !(await alreadySent(campaignId, 'sms', r.phone))) {
      const sms = smsT ? await smsTemplate(channels.sms.slug, await recipientLocale({ userId: r.user_id })) : null
      const body = sms?.template ? renderCampaignTemplate(sms.template.body, await scenarioIn(scenario(channels.sms.vars), coupon, sms.locale, currency), registered, false) : ''
      const ok = !!body && (await sendCampaignSMS({ phone: r.phone, body, kind: 'messaging', userId: r.user_id, locale: sms?.locale, template: sms?.template }))
      await logSend(campaignId, 'sms', r.phone, ok, ok ? undefined : smsT ? 'SMS not delivered (channel off or provider error)' : 'SMS template not found', sms?.locale)
      tally(ok)
    }

    if (channels.whatsapp && r.phone && !(await alreadySent(campaignId, 'whatsapp', r.phone))) {
      if (waProblem) {
        await logSend(campaignId, 'whatsapp', r.phone, false, waProblem); tally(false)
      } else {
        const vars = scenario()
        const variables = Object.fromEntries(
          waSlots.map(n => [n, renderCampaignTemplate(channels.whatsapp!.vars![n], vars, registered, false)])
        )
        const extra = await fillActionSlots(waT!, { imageUrl: channels.whatsapp.media_url ?? null, linkUrl: channels.whatsapp.button_url ?? null })
        Object.assign(variables, extra ?? {})
        const res = await sendByTemplate({ channel: 'whatsapp', slug: extra ? waT!.slug : plainSlug(waT!.slug), to: r.phone, recipientId: r.user_id, variables, reference: `messaging:${campaignId}` })
        const ok = res.status !== 'failed' && res.status !== 'skipped'
        await logSend(campaignId, 'whatsapp', r.phone, ok, ok ? undefined : res.error || res.status, res.locale); tally(ok)
      }
    }
  }

  await eachLimited(recipients, ctx.concurrency, r => one(r).catch(() => tally(false)))
  return { sent, failed }
}
