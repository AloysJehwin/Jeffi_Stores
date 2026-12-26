import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { sendAuditedMail, mailShell, escapeHtml } from '@/lib/email/shared'
import { businessBaseUrlAsync, currentBrandNameAsync, customerMailFromAsync } from '@/lib/catalog/brand'
import { openReplyContextSafe } from '@/lib/replies/context'
import { withReplyContext } from '@/lib/replies/scope'
import { mailFor } from '@/lib/email/recipient'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { moneyText } from '@/lib/orders/store-money'

// Our reply on a quote request (an offer or a message) reaches the customer by email; they can
// answer in the portal or just reply to the email.

// An offered price keeps its cents: India's mail reads as it always has, a store abroad's in its own currency.
const offerPrice = (n: number, currency?: string | null) =>
  !currency || currency === DEFAULT_CURRENCY ? `&#8377;${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : moneyText(n, currency)

export async function notifyRfqReply(rfqId: string, messageId: string): Promise<void> {
  const r = await queryOne<any>(
    `SELECT b.id, b.rfq_number, b.user_id, u.email, u.phone, NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), '') AS name
       FROM business_rfqs b JOIN users u ON u.id = b.user_id WHERE b.id = $1`,
    [rfqId]
  )
  const m = await queryOne<{ message: string; counter_items: any }>(`SELECT message, counter_items FROM rfq_messages WHERE id = $1`, [messageId])
  if (!r?.email || !m) return

  const ci: Array<{ rfq_item_id: string; offered_price: number }> = m.counter_items ? (Array.isArray(m.counter_items) ? m.counter_items : JSON.parse(m.counter_items)) : []
  const items = ci.length ? await queryMany<any>(`SELECT id, description, quantity, unit FROM business_rfq_items WHERE rfq_id = $1`, [rfqId]) : []
  const mail = await mailFor('email.rfq', { kind: 'customer', userId: r.user_id, email: r.email })
  const rows = ci
    .map(c => {
      const it = items.find(i => i.id === c.rfq_item_id)
      return `<tr><td style="padding:6px 8px;border-bottom:1px solid #e5e7eb">${escapeHtml(it?.description ?? mail.t('item'))}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right">${it?.quantity ?? ''} ${escapeHtml(it?.unit ?? '')}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right">${offerPrice(Number(c.offered_price), mail.region?.currency)}</td></tr>`
    })
    .join('')
  const [brand, portal, from] = await Promise.all([currentBrandNameAsync(), businessBaseUrlAsync(), customerMailFromAsync()])
  const offer = !!rows
  const th = (align: string, key: string) => `<th style="text-align:${align};padding:6px 8px">${mail.t(key)}</th>`
  const html = mailShell({
    brand,
    ...mail.frame,
    kicker: mail.t('kicker', { number: r.rfq_number }),
    title: mail.t(offer ? 'offerTitle' : 'replyTitle'),
    content: `
      <p>${r.name ? mail.t('greeting', { name: escapeHtml(r.name) }) : mail.t('greetingNoName')}</p>
      <p style="white-space:pre-wrap;">${escapeHtml(m.message)}</p>
      ${offer ? `<table style="width:100%;border-collapse:collapse;margin:12px 0"><tr>${th('left', 'item')}${th('right', 'qty')}${th('right', 'priceEach')}</tr>${rows}</table>` : ''}
      <div class="cta"><a href="${portal}/quotes/${encodeURIComponent(rfqId)}" class="button">${mail.t('view')}</a></div>
      <p class="muted" style="text-align:center;">${mail.t(offer ? 'acceptHint' : 'replyHint')}</p>`,
  })

  // One open question per RFQ: it always reads our latest message and offer.
  const opened = await openReplyContextSafe({ scenario: 'rfq_offer', entityType: 'business_rfqs', entityId: rfqId, userId: r.user_id, email: r.email, phone: r.phone })
  const scope = opened ? { contextId: opened.context.id, replyTo: opened.replyTo, entityType: 'business_rfqs', entityId: rfqId } : null
  await withReplyContext(scope, () =>
    sendAuditedMail({
      to: r.email,
      from,
      subject: mail.t(offer ? 'offerSubject' : 'replySubject', { number: r.rfq_number }),
      locale: mail.locale,
      html,
      kind: 'business',
      templateName: offer ? 'rfq_offer' : 'rfq_message',
      entityType: 'business_rfqs',
      entityId: rfqId,
      userId: r.user_id,
    })
  )
}
