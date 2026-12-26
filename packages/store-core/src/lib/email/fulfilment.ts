import 'server-only'
import {
  sendAuditedMail,
  mailShell,
  customerMailFromAsync,
  currentBrandNameAsync,
  currentAdminBaseUrlAsync,
  storeContactLine,
  storeAddressLine,
  storeBaseUrlAsync,
  type ReturnEmailEvent,
} from './shared'
import { orderUrlById } from '@/lib/shared/customer-links'
import { mailFor, sendStaffMail, type Mail } from './recipient'

// Event codes as the keys of email.returnStatus.
const RETURN_KEYS: Record<ReturnEmailEvent, string> = {
  requested_admin: 'requested',
  approved: 'approved',
  rejected: 'rejected',
  received: 'received',
  replacement_created: 'replacement',
  closed_unpaid: 'closedUnpaid',
}

export async function sendReturnStatusEmail(
  recipientEmail: string | string[],
  recipientName: string,
  orderNumber: string,
  orderId: string,
  event: ReturnEmailEvent,
  extra?: {
    adminNotes?: string
    replacementOrderNumber?: string
    replacementOrderId?: string
    returnType?: string
    reason?: string
  }
): Promise<{ success: boolean; error?: unknown }> {
  // Each order's own page, on the business portal for a business customer.
  const orderPage = await orderUrlById(orderId)
  const replacementPage = extra?.replacementOrderId ? await orderUrlById(extra.replacementOrderId) : null
  const adminBase = await currentAdminBaseUrlAsync()
  const recipients = Array.isArray(recipientEmail) ? recipientEmail.join(', ') : recipientEmail
  const brand = await currentBrandNameAsync()
  const from = await customerMailFromAsync()

  const send = async (to: string, m: Mail) => {
    const { t } = m
    const orderLink = await m.url(orderPage)
    const replacementLink = replacementPage ? await m.url(replacementPage) : null
    const intro = (key: string) =>
      t.markup(`${key}.intro`, {
        number: orderNumber,
        strong: chunks => `<strong>${chunks}</strong>`,
        ok: chunks => `<strong style="color:#16a34a;">${chunks}</strong>`,
      })
    const type = extra?.returnType
    const typeLabel = !type ? t('requested.notAvailable') : t.has(`types.${type}`) ? t(`types.${type}`) : type
    const reason = extra?.reason
    const reasonLabel = !reason ? t('requested.notAvailable') : t.has(`reasons.${reason}`) ? t(`reasons.${reason}`) : reason
    const next = type === 'replacement' ? 'nextReplacement' : 'nextRefund'
    const viewOrder = `<div class="cta"><a href="${orderLink}" class="button">${t('viewOrder')}</a></div>`

    const bodies: Record<ReturnEmailEvent, string> = {
      requested_admin: `
      <p>${intro('requested')}</p>
      <div class="info">
        <p style="margin:0 0 6px"><strong>${t('requested.customer')}</strong> ${recipientName}</p>
        <p style="margin:0 0 6px"><strong>${t('requested.type')}</strong> ${typeLabel}</p>
        <p style="margin:0"><strong>${t('requested.reason')}</strong> ${reasonLabel}</p>
      </div>
      <div class="cta"><a href="${adminBase}/orders/${encodeURIComponent(orderId)}" class="button">${t('requested.review')}</a></div>
    `,
      approved: `
      <p>${intro('approved')}</p>
      <p>${t('approved.ship')}</p>
      <p>${t(`approved.${next}`)}</p>
      ${viewOrder}
    `,
      rejected: `
      <p>${intro('rejected')}</p>
      <p>${t('rejected.declined')}</p>
      ${extra?.adminNotes ? `<div class="danger"><p style="margin:0"><strong>${t('rejected.reason')}</strong> ${extra.adminNotes}</p></div>` : ''}
      <p>${t('rejected.support')}</p>
      ${viewOrder}
    `,
      received: `
      <p>${intro('received')}</p>
      <p>${t(`received.${next}`)}</p>
      ${viewOrder}
    `,
      replacement_created: `
      <p>${intro('replacement')}</p>
      ${extra?.replacementOrderNumber ? `<p>${t.markup('replacement.newNumber', { number: extra.replacementOrderNumber, strong: chunks => `<strong>${chunks}</strong>` })}</p>` : ''}
      <div class="cta">${
        replacementLink
          ? `<a href="${replacementLink}" class="button">${t('replacement.viewReplacement')}</a></div>
      <p class="muted" style="text-align:center;"><a href="${orderLink}">${t('replacement.originalLink')}</a></p>`
          : `<a href="${orderLink}" class="button">${t('replacement.viewOriginal')}</a></div>`
      }
    `,
      closed_unpaid: `
      <p>${intro('closedUnpaid')}</p>
      <p>${t('closedUnpaid.nothingOwed')}</p>
      ${viewOrder}
    `,
    }

    const subject = t(`${RETURN_KEYS[event]}.subject`, { number: orderNumber })
    const title = event === 'requested_admin' ? t('requested.title') : subject

    return sendAuditedMail({
      from,
      to,
      subject,
      html: mailShell({
        brand,
        ...m.frame,
        kicker: t('kicker'),
        title,
        content: `
        ${event !== 'requested_admin' ? `<p>${t('greeting', { name: recipientName })}</p>` : ''}
        ${bodies[event]}
      `,
      }),
      kind: 'order',
      templateName: 'return_status',
      entityType: 'orders',
      entityId: orderId ?? null,
      metadata: { event, orderNumber },
      locale: m.locale,
    })
  }

  try {
    // A new request goes to the staff, one mail per language; the rest to the customer.
    if (event === 'requested_admin') await sendStaffMail(recipients, 'email.returnStatus', send)
    else await send(recipients, await mailFor('email.returnStatus', { kind: 'customer', email: recipients }))
    return { success: true }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendPaymentRetryEmail(
  customerEmail: string,
  customerName: string,
  orderNumber: string,
  orderTotal: number,
  orderId: string
) {
  const BASE_URL = await storeBaseUrlAsync()
  // The order page carries the Retry Payment button for a failed payment.
  const orderPage = await orderUrlById(orderId)
  const brand = await currentBrandNameAsync()
  const m = await mailFor('email.paymentRetry', { kind: 'customer', email: customerEmail })
  const { t, f } = m
  const orderLink = await m.url(orderPage)
  const home = m.locale === m.defaultLocale ? BASE_URL : `${BASE_URL}${m.href('/')}`
  const body = t.markup('body', {
    number: orderNumber,
    amount: f.money(orderTotal),
    strong: chunks => `<strong>${chunks}</strong>`,
  })

  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('kicker'),
    title: t('title'),
    content: `
      <p>${t('greeting', { name: customerName })}</p>
      <p>${body}</p>
      <p>${t('retry')}</p>
      <div class="cta"><a href="${orderLink}" class="button">${t('cta')}</a></div>
      <p class="muted">${t('help')}</p>
    `,
    footerLines: [`© ${new Date().getFullYear()} ${brand} &bull; <a href="${home}">${brand}</a>`],
  })

  try {
    await sendAuditedMail({
      from: await customerMailFromAsync(),
      to: customerEmail,
      subject: t('subject', { number: orderNumber }),
      html,
      kind: 'order',
      templateName: 'payment_retry',
      entityType: 'orders',
      entityId: orderId,
      metadata: { orderNumber, orderTotal },
      locale: m.locale,
    })
    return { success: true }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendInvoiceFinalizedEmail(
  toEmail: string,
  customerName: string,
  invoiceNumber: string,
  totalAmount: number,
  orderNumber?: string,
  viewUrl?: string
) {
  const contactLine = await storeContactLine().then(c => (c ? `<p>${c}</p>` : ''))
  const brand = await currentBrandNameAsync()
  const address = await storeAddressLine()
  const m = await mailFor('email.invoiceFinalized', { kind: 'customer', email: toEmail })
  const { t, f } = m
  const mailOptions = {
    from: await customerMailFromAsync(),
    to: toEmail,
    subject: t('subject', { number: invoiceNumber, store: brand }),
    html: mailShell({
      brand,
      ...m.frame,
      kicker: t('kicker'),
      title: t('title', { number: invoiceNumber }),
      content: `
        <p>${t('greeting', { name: customerName })}</p>
        <p>${t('body')}</p>
        <div class="success">
          <p style="margin:0 0 6px"><strong>${t('invoiceNo')}</strong> ${invoiceNumber}</p>
          ${orderNumber ? `<p style="margin:0 0 6px"><strong>${t('orderNo')}</strong> ${orderNumber}</p>` : ''}
          <p style="margin:0"><strong>${t('total')}</strong> ${f.money(totalAmount)}</p>
        </div>
        ${viewUrl ? `<div class="cta"><a href="${viewUrl}" class="button" style="color:#ffffff;">${t('cta')}</a></div>` : ''}
        <p>${t('queries')}</p>
        ${contactLine}
      `,
      footerLines: [address],
    }),
  }
  try {
    const info = await sendAuditedMail({
      ...mailOptions,
      kind: 'invoice',
      templateName: 'invoice_finalized',
      entityType: 'orders',
      entityId: null,
      metadata: { invoiceNumber, orderNumber: orderNumber ?? null, totalAmount },
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendPurchaseOrderEmail(
  toEmail: string,
  contactName: string,
  supplierName: string,
  poNumber: string,
  totalAmount: number,
  items: Array<{ product_name: string; variant_name?: string | null; quantity: number; unit_cost: number }>,
  viewUrl?: string
) {
  const contactLine = await storeContactLine().then(c => (c ? `<p>${c}</p>` : ''))
  const brand = await currentBrandNameAsync()
  const address = await storeAddressLine()
  // A supplier has no account: the store's default language.
  const m = await mailFor('email.purchaseOrder', { kind: 'address', email: toEmail })
  const { t, f } = m
  const itemRows = items
    .map(
      it =>
        `<tr>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">${it.product_name}${it.variant_name ? ` / ${it.variant_name}` : ''}</td>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right">${it.quantity}</td>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right">${f.money(it.unit_cost)}</td>
    </tr>`
    )
    .join('')
  const mailOptions = {
    from: await customerMailFromAsync(),
    to: toEmail,
    subject: t('subject', { number: poNumber, store: brand }),
    html: mailShell({
      brand,
      ...m.frame,
      kicker: t('kicker'),
      title: t('title', { number: poNumber }),
      content: `
        <p>${t('greeting', { name: contactName || supplierName })}</p>
        <p>${t('body')}</p>
        <div class="info">
          <p style="margin:0 0 6px"><strong>${t('poNumber')}</strong> ${poNumber}</p>
          <p style="margin:0"><strong>${t('total')}</strong> ${f.money(totalAmount)}</p>
        </div>
        ${viewUrl ? `<div class="cta"><a href="${viewUrl}" class="button" style="color:#ffffff;">${t('cta')}</a></div>` : ''}
        <table class="rows">
          <thead><tr>
            <th>${t('product')}</th><th style="text-align:right">${t('qty')}</th><th style="text-align:right">${t('unitCost')}</th>
          </tr></thead>
          <tbody>${itemRows}</tbody>
        </table>
        <p style="margin-top:20px">${t('questions')}</p>
        ${contactLine}
      `,
      footerLines: [address],
    }),
  }
  try {
    const info = await sendAuditedMail({
      ...mailOptions,
      kind: 'purchase_order',
      templateName: 'purchase_order',
      entityType: 'purchase_orders',
      entityId: null,
      metadata: { poNumber, supplierName, totalAmount },
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendPOReceiveNotificationEmail(
  toEmail: string,
  contactName: string,
  supplierName: string,
  poNumber: string,
  grnNumber: string,
  newStatus: string,
  items: Array<{ product_name: string; variant_name?: string | null; quantity_received: number; unit_cost: number }>
) {
  const contactLine = await storeContactLine().then(c => (c ? `<p>${c}</p>` : ''))
  const brand = await currentBrandNameAsync()
  const address = await storeAddressLine()
  // A supplier has no account: the store's default language.
  const m = await mailFor('email.poReceive', { kind: 'address', email: toEmail })
  const { t, f } = m
  const state = newStatus === 'received' ? 'full' : 'partial'
  const itemRows = items
    .map(
      it =>
        `<tr>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">${it.product_name}${it.variant_name ? ` / ${it.variant_name}` : ''}</td>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right">${it.quantity_received}</td>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right">${f.money(it.unit_cost)}</td>
    </tr>`
    )
    .join('')
  const mailOptions = {
    from: await customerMailFromAsync(),
    to: toEmail,
    subject: t(`subject.${state}`, { number: poNumber }),
    html: mailShell({
      brand,
      ...m.frame,
      kicker: t('kicker'),
      title: t('title'),
      content: `
        <p>${t('greeting', { name: contactName || supplierName })}</p>
        <p>${t('body')}</p>
        <div class="success">
          <p style="margin:0 0 6px"><strong>${t('poNumber')}</strong> ${poNumber}</p>
          <p style="margin:0 0 6px"><strong>${t('grnNumber')}</strong> ${grnNumber}</p>
          <p style="margin:0"><strong>${t('status')}</strong> ${t(`state.${state}`)}</p>
        </div>
        <table class="rows">
          <thead><tr>
            <th>${t('product')}</th><th style="text-align:right">${t('qtyReceived')}</th><th style="text-align:right">${t('unitCost')}</th>
          </tr></thead>
          <tbody>${itemRows}</tbody>
        </table>
        <p style="margin-top:20px">${t('thanks')}</p>
        ${contactLine}
      `,
      footerLines: [address],
    }),
  }
  try {
    const info = await sendAuditedMail({
      ...mailOptions,
      kind: 'admin_notification',
      templateName: 'po_receive',
      entityType: 'purchase_orders',
      entityId: null,
      metadata: { poNumber, grnNumber, newStatus, supplierName },
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendQuotationFinalizedEmail(
  toEmail: string,
  consigneeName: string,
  quoteNumber: string,
  totalAmount: number,
  viewUrl: string
) {
  const contactLine = await storeContactLine().then(c => (c ? `<p>${c}</p>` : ''))
  const brand = await currentBrandNameAsync()
  const address = await storeAddressLine()
  const m = await mailFor('email.quotationFinalized', { kind: 'customer', email: toEmail })
  const { t, f } = m
  const mailOptions = {
    from: await customerMailFromAsync(),
    to: toEmail,
    subject: t('subject', { number: quoteNumber, store: brand }),
    html: mailShell({
      brand,
      ...m.frame,
      kicker: t('kicker'),
      title: t('title', { number: quoteNumber }),
      content: `
        <p>${t('greeting', { name: consigneeName })}</p>
        <p>${t('body', { store: brand })}</p>
        <div class="info">
          <p style="margin:0 0 6px"><strong>${t('quoteNo')}</strong> ${quoteNumber}</p>
          <p style="margin:0"><strong>${t('total')}</strong> ${f.money(totalAmount)}</p>
        </div>
        <div class="cta"><a href="${viewUrl}" class="button" style="color:#ffffff;">${t('cta')}</a></div>
        <p>${t('questions')}</p>
        ${contactLine}
      `,
      footerLines: [address],
    }),
  }
  try {
    const info = await sendAuditedMail({
      ...mailOptions,
      kind: 'quotation',
      templateName: 'quotation_finalized',
      entityType: 'quotations',
      entityId: null,
      metadata: { quoteNumber, totalAmount },
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}
