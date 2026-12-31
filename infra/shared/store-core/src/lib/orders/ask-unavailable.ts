import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { sendAuditedMail, mailShell, escapeHtml } from '@/lib/email/shared'
import { currentBrandNameAsync, customerMailFromAsync } from '@/lib/catalog/brand'
import { orderUrlById } from '@/lib/shared/customer-links'
import { askAboutOrder } from '@/lib/replies/ask'
import { whatsappTemplateApproved } from '@/lib/messaging/library'
import { sendItemUnavailableWhatsApp } from '@/lib/shared/whatsapp'
import { mailFor } from '@/lib/email/recipient'
import { packOf, packWords } from './pack-text'
import { orderItemFactorSql, orderItemUnitSql } from './unit-conversion'

// One item in an order can't be supplied: ask the customer what they'd like, by email and (once Meta has
// approved the template) WhatsApp. Their reply (refund it, an alternative, wait, cancel) is read against
// the order as an out_of_stock question.

type Channel = 'email' | 'whatsapp'

export async function askAboutUnavailableItem(
  orderId: string,
  itemId: string
): Promise<{ ok: true; channels: Channel[] } | { ok: false; error: string; status: number }> {
  const o = await queryOne<any>(
    `SELECT o.id, o.order_number, o.status, o.user_id, COALESCE(NULLIF(u.email, ''), o.customer_email) AS email,
            COALESCE(NULLIF(u.phone, ''), o.customer_phone) AS phone,
            COALESCE(NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), o.customer_name) AS name,
            oi.product_name, oi.variant_name, oi.quantity, ${orderItemUnitSql('oi')} AS sell_unit, ${orderItemFactorSql('oi')} AS sell_unit_factor
       FROM orders o JOIN order_items oi ON oi.order_id = o.id AND oi.id = $2 LEFT JOIN users u ON u.id = o.user_id
      WHERE o.id = $1`,
    [orderId, itemId]
  )
  if (!o) return { ok: false, error: 'Item not found', status: 404 }
  if (!['pending', 'confirmed', 'processing'].includes(o.status)) return { ok: false, error: 'This order has already shipped or closed', status: 400 }
  const whatsapp = !!o.phone && (await whatsappTemplateApproved('order/out-of-stock'))
  if (!o.email && !whatsapp) return { ok: false, error: 'No customer email or WhatsApp number for this order', status: 400 }

  // The variant only when the product name doesn't already carry it ("M12 - 120 mm", not "… 120 mm (120 mm)").
  const v = (o.variant_name || '').trim()
  const item = v && !String(o.product_name || '').toLowerCase().includes(v.toLowerCase()) ? `${o.product_name} (${v})` : String(o.product_name || '')
  const [brand, from, link] = await Promise.all([currentBrandNameAsync(), customerMailFromAsync(), orderUrlById(orderId)])
  // The customer's email, in their language.
  const theirs = () => mailFor('email.askUnavailable', { kind: 'customer', userId: o.user_id, email: o.email })
  const write = async () => {
    const m = await theirs()
    const packs = (await packWords(m.locale, m.f.number)).sum(packOf(o))
    const strong = (c: string) => `<strong>${c}</strong>`
    const url = link ? await m.url(link) : ''
    const html = mailShell({
      brand,
      ...m.frame,
      kicker: m.t('kicker', { number: o.order_number }),
      title: m.t('title'),
      content: `
      <p>${o.name ? m.t('greeting', { name: escapeHtml(o.name) }) : m.t('greetingNoName')}</p>
      <p>${m.t.markup('outOfStock', { item: escapeHtml(packs ? `${item} (${packs})` : item), quantity: Number(o.quantity), number: escapeHtml(o.order_number), strong })}</p>
      <p>${m.t('question')}</p>
      <ul>
        <li>${m.t.markup('optionRefund', { strong })}</li>
        <li>${m.t.markup('optionAlternative', { strong })}</li>
        <li>${m.t.markup('optionWait', { strong })}</li>
      </ul>
      ${url ? `<div class="cta"><a href="${url}" class="button">${m.t('view')}</a></div>` : ''}`,
    })
    return { html, subject: m.t('subject', { number: o.order_number }), locale: m.locale }
  }
  const sends: Array<[Channel, () => Promise<unknown>]> = []
  if (o.email)
    sends.push([
      'email',
      async () =>
        sendAuditedMail({
          to: o.email,
          from,
          ...(await write()),
          kind: 'order',
          templateName: 'order_item_unavailable',
          entityType: 'orders',
          entityId: orderId,
          userId: o.user_id,
        }),
    ])
  if (whatsapp)
    sends.push([
      'whatsapp',
      async () => {
        const m = await theirs()
        const words = await packWords(m.locale, m.f.number)
        const quantity = words.amount(packOf(o)) ? `${words.amount(packOf(o))} (${words.pieces(packOf(o))})` : Number(o.quantity)
        if (!(await sendItemUnavailableWhatsApp({ phone: o.phone, orderNumber: o.order_number, item: `${item} × ${quantity}` })))
          throw new Error('WhatsApp not sent')
      },
    ])
  const results = await askAboutOrder('out_of_stock', orderId, () => Promise.allSettled(sends.map(([, send]) => send())), { refId: itemId })
  const channels = sends.filter((_, i) => results[i].status === 'fulfilled').map(([c]) => c)
  if (!channels.length) {
    const err = results.find(r => r.status === 'rejected') as PromiseRejectedResult | undefined
    return { ok: false, error: err?.reason instanceof Error ? err.reason.message : 'Could not ask the customer', status: 502 }
  }
  return { ok: true, channels }
}
