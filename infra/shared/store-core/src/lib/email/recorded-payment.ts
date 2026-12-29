import { factsTable } from '@jeffi/mail-shell'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { moneyText } from '@/lib/orders/store-money'
import { sendAuditedMail, mailShell, currentBrandNameAsync, currentAdminBaseUrlAsync, getAdminNotificationEmails, escapeHtml } from './shared'
import { sendStaffMail } from './recipient'
import { unlinked } from './withdrawal'

export interface RecordedPayment {
  orderId: string
  orderNumber: string
  /** The store's name for the method (PayPal, Wise…). */
  method: string
  /** The order's total, in the order's currency. */
  total: number
  currency: string
  /** As the shopper typed them: the day is YYYY-MM-DD, the reference '' when the method asks for none. */
  amount: number
  paidOn: string
  reference: string
}

/**
 * A shopper says they paid with one of the store's manual methods. The order waits until a member finds the money and
 * approves it, so the staff get a bell (for holders of `scope`) and a mail, each reader in their own language.
 */
export async function sendRecordedPaymentNotification(p: RecordedPayment, scope: string): Promise<void> {
  await createAdminNotification({
    type: 'payment_recorded',
    category: 'orders',
    title: `Payment to confirm — order ${p.orderNumber}`,
    message: `${p.method}: ${moneyText(p.total, p.currency, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    link: `/admin/orders/${p.orderId}`,
    entityType: 'order',
    entityId: p.orderId,
    scope,
  }).catch(() => {})

  const [list, brand, adminBase] = await Promise.all([getAdminNotificationEmails(), currentBrandNameAsync(), currentAdminBaseUrlAsync()])
  const link = `${adminBase}/orders/${encodeURIComponent(p.orderId)}`
  await sendStaffMail(list, 'email.manualPay.staff', async (to, m) => {
    const { t, f } = m
    const rows: [string, string][] = [
      [t('method'), p.method],
      [t('total'), f.money(p.total)],
      [t('sent'), f.money(p.amount)],
      [t('reference'), unlinked(p.reference) || '-'],
      [t('paidOn'), f.date(p.paidOn)],
    ]
    const intro = t('intro', { number: p.orderNumber, method: p.method })
    return sendAuditedMail({
      to,
      subject: t('subject', { number: p.orderNumber }),
      html: mailShell({
        brand,
        ...m.frame,
        title: t('title'),
        content: `<p>${escapeHtml(intro)}</p>${factsTable(rows)}<div class="cta"><a href="${link}" class="button">${escapeHtml(t('open'))}</a></div>`,
      }),
      text: [intro, '', ...rows.map(([k, v]) => `${k}: ${v}`), '', `${t('open')}: ${link}`].join('\n'),
      kind: 'order',
      templateName: 'payment_recorded_admin',
      entityType: 'orders',
      entityId: p.orderId,
      locale: m.locale,
    })
  })
}
