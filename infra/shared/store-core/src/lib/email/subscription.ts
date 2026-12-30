import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { customerBaseUrl } from '@/lib/shared/customer-links'
import { isSubscriptionInterval } from '@/lib/subscriptions/intervals'
import {
  sendAuditedMail,
  mailShell,
  escapeHtml,
  customerMailFromAsync,
  currentBrandNameAsync,
  storeContactLine,
  storeAddressLine,
} from './shared'
import { mailFor, type Mail } from './recipient'
import { oneForRecipient } from '@/lib/messaging/content'
import { LINE_NAME } from '@/lib/i18n/content/entities/messaging'

interface SubMailRow {
  id: string
  user_id: string
  status: string
  interval: string | null
  quantity: string
  unit_price_paise: string | null
  shipping_paise: string
  current_end: string | null
  access_expires_at: string | null
  cancel_at_cycle_end: boolean
  is_digital: boolean
  email: string | null
  first_name: string | null
  preferred_locale?: string | null
  product_id?: string
  product_name: string
}

async function loadSub(subscriptionId: string): Promise<SubMailRow | null> {
  return queryOne<SubMailRow>(
    `SELECT s.id::text, s.user_id::text, s.status, s.interval, s.quantity::text,
            s.unit_price_paise::text, s.shipping_paise::text, s.current_end::text,
            s.access_expires_at::text, s.cancel_at_cycle_end, s.is_digital,
            u.email, u.first_name, u.preferred_locale, s.product_id::text AS product_id, p.name AS product_name
       FROM subscriptions s
       JOIN users u ON u.id = s.user_id
       JOIN products p ON p.id = s.product_id
      WHERE s.id = $1`,
    [subscriptionId]
  )
}

const cycleDate = (m: Mail, iso: string | null) =>
  iso ? m.f.date(iso, { day: 'numeric', month: 'short', year: 'numeric' }) : null

function cycleAmount(s: SubMailRow): number {
  return Math.round(Number(s.unit_price_paise || 0) * Number(s.quantity || 1) + Number(s.shipping_paise || 0))
}

const intervalKey = (s: SubMailRow): string => (isSubscriptionInterval(s.interval) ? s.interval : 'other')

const strong = (chunks: string) => `<strong>${chunks}</strong>`

async function send(
  subscriptionId: string,
  templateName: string,
  build: (s: SubMailRow, m: Mail, brand: string) => { subject: string; title: string; content: string }
): Promise<void> {
  try {
    const sub = await loadSub(subscriptionId)
    if (!sub?.email) return
    const [brand, from, contactLine, address, base, m] = await Promise.all([
      currentBrandNameAsync(),
      customerMailFromAsync(),
      storeContactLine(),
      storeAddressLine(),
      customerBaseUrl(sub.user_id),
      mailFor('email.subscription', { kind: 'customer', userId: sub.user_id, preferred: sub.preferred_locale ?? null }),
    ])
    const manageUrl = await m.url(`${base}/account/subscriptions`)
    const mail = build(await oneForRecipient(sub, m.locale, LINE_NAME), m, brand)
    const html = mailShell({
      brand,
      ...m.frame,
      kicker: m.t('kicker'),
      title: mail.title,
      preheader: mail.subject,
      content: `<p>${m.t('greeting', { name: escapeHtml(sub.first_name || m.t('customer')) })}</p>${mail.content}
        <div class="cta"><a href="${manageUrl}" class="button" style="color:#ffffff;">${m.t('manage')}</a></div>`,
      footerLines: [address, contactLine],
    })
    await sendAuditedMail({
      from,
      to: sub.email,
      subject: mail.subject,
      html,
      kind: 'subscription',
      templateName,
      entityType: 'subscriptions',
      entityId: sub.id,
      userId: sub.user_id,
      locale: m.locale,
    })
  } catch {
    // Notifications must never break the subscription flow.
  }
}

export async function sendSubscriptionStartedEmail(subscriptionId: string): Promise<void> {
  await send(subscriptionId, 'subscription_started', (s, m, brand) => {
    const next = cycleDate(m, s.current_end)
    const billing = m.t('started.billing', {
      interval: m.t(`interval.${intervalKey(s)}`),
      amount: m.f.money(cycleAmount(s) / 100),
    })
    return {
      subject: m.t('started.subject', { product: s.product_name, brand }),
      title: m.t('started.title'),
      content: `
        <p>${m.t.markup('started.intro', { product: escapeHtml(s.product_name), strong })}</p>
        <ul>
          <li>${billing}</li>
          ${next ? `<li>${m.t('started.nextCharge', { date: next })}</li>` : ''}
        </ul>
        <p>${m.t('started.mandate')}</p>`,
    }
  })
}

export async function sendSubscriptionPaymentFailedEmail(subscriptionId: string): Promise<void> {
  await send(subscriptionId, 'subscription_payment_failed', (s, m, brand) => {
    const until = cycleDate(m, s.access_expires_at || s.current_end)
    const warning = m.t('failed.warning', {
      interval: m.t(`intervalInText.${intervalKey(s)}`),
      amount: m.f.money(cycleAmount(s) / 100),
      product: escapeHtml(s.product_name),
    })
    return {
      subject: m.t('failed.subject', { product: s.product_name, brand }),
      title: m.t('failed.title'),
      content: `
        <div class="warning"><strong>${warning}</strong></div>
        <p>${s.is_digital && until ? `${m.t('failed.accessUntil', { date: until })} ` : ''}${m.t('failed.next')}</p>`,
    }
  })
}

export async function sendSubscriptionCancelledEmail(subscriptionId: string): Promise<void> {
  await send(subscriptionId, 'subscription_cancelled', (s, m, brand) => {
    const end = cycleDate(m, s.access_expires_at || s.current_end)
    const pending = s.cancel_at_cycle_end && s.status !== 'cancelled'
    const values = { product: escapeHtml(s.product_name), strong }
    const body = !pending
      ? m.t.markup('cancelled.done', values)
      : end
        ? m.t.markup('cancelled.willEndOn', { ...values, date: end })
        : m.t.markup('cancelled.willEnd', values)
    return {
      subject: m.t(pending ? 'cancelled.subjectPending' : 'cancelled.subject', { product: s.product_name, brand }),
      title: m.t(pending ? 'cancelled.titlePending' : 'cancelled.title'),
      content: `
        <p>${body}</p>
        ${s.is_digital && end ? `<p>${m.t('cancelled.keepAccess', { date: end })}</p>` : ''}`,
    }
  })
}
