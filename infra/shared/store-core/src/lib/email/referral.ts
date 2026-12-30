import 'server-only'
import { createFormatters, localizeHref, resolveRecipientLocale } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { queryOne } from '@/lib/shared/db'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import {
  sendAuditedMail,
  mailShell,
  customerMailFromAsync,
  currentBrandNameAsync,
  storeContactLine,
  storeAddressLine,
  storeBaseUrlAsync,
  escapeHtml,
} from './shared'

// Transactional: it reports a change to the customer's own points balance, so like an order-status
// email it is not subject to the marketing opt-out.
// The reference for a message in the recipient's language (infra/docs/plans/I18N.md, Sending messages).
export async function sendReferralRewardEmail(userId: string, points: number) {
  const user = await queryOne<{ email: string; first_name: string | null; preferred_locale: string | null }>(
    `SELECT email, first_name, preferred_locale FROM users WHERE id = $1 AND is_active = TRUE AND is_guest = FALSE`,
    [userId]
  )
  if (!user?.email) return { success: false, error: 'no_recipient' }

  const [baseUrl, contactLine, from, brand, address, store, region] = await Promise.all([
    storeBaseUrlAsync(),
    storeContactLine(),
    customerMailFromAsync(),
    currentBrandNameAsync(),
    storeAddressLine(),
    getStoreLocales(),
    getStoreRegion().catch(() => INDIA_REGION),
  ])
  const locale = resolveRecipientLocale({ preferred: user.preferred_locale, storeDefault: store.defaultLocale })
  const t = await getTranslator(locale, 'email.referralReward')
  const shell = await getTranslator(locale, 'email.shell')
  const values = { count: points, points: createFormatters(locale, { currency: region.currency, timeZone: region.timeZone }).number(points) }
  const subject = t('subject', values)
  const greeting = user.first_name ? t('greeting', { name: escapeHtml(user.first_name) }) : t('greetingNoName')
  const body = t.markup('body', { ...values, store: escapeHtml(brand), strong: chunks => `<strong>${chunks}</strong>` })
  const html = mailShell({
    brand,
    lang: locale,
    replyHintText: shell('replyHint'),
    kicker: t('kicker'),
    title: t('title', values),
    preheader: t('preheader', values),
    content: `
      <p>${greeting}</p>
      <p>${body}</p>
      <p>${t('keepSharing')}</p>

      <div class="cta">
        <a href="${baseUrl}${localizeHref('/account/referrals', locale, store.defaultLocale)}" class="button" style="color:#ffffff;">
          ${t('cta')}
        </a>
      </div>
    `,
    footerLines: [address, contactLine],
  })

  try {
    const info = await sendAuditedMail({
      from,
      to: user.email,
      subject,
      html,
      kind: 'referral_reward',
      templateName: 'referral_reward',
      userId,
      locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}
