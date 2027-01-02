import 'server-only'
import {
  sendAuditedMail,
  mailShell,
  customerMailFromAsync,
  currentBrandNameAsync,
  storeContactLine,
  storeAddressLine,
  escapeHtml,
} from './shared'
import { orderUrlById } from '@/lib/shared/customer-links'
import { orderParcel } from '@/lib/shipping/parcel'
import { mailFor } from './recipient'
import { poweredByEmailLine } from '@/lib/branding/powered-by-server'
import { storeFileName } from '@/lib/documents/file-name'

// Shipping and delivery updates carry the "Made with Jeffi Commerce" line; the rest stay clean.
const SHIPPING_STATES = new Set(['shipped', 'out_for_delivery', 'delivered', 'granted'])

export async function sendOrderStatusUpdate(
  customerEmail: string,
  customerName: string,
  orderNumber: string,
  orderId: string,
  newStatus: string,
  previousStatus?: string,
  invoicePdfBuffer?: Buffer | null,
  cancellationNote?: string
) {
  // The order's own page, on the business portal for a business customer.
  const orderPage = await orderUrlById(orderId)
  const contactLine = await storeContactLine()
  const brand = await currentBrandNameAsync()
  const address = await storeAddressLine()
  const m = await mailFor('email', { kind: 'customer', email: customerEmail })
  const { t, f } = m
  const orderLink = await m.url(orderPage)
  const colors: Record<string, string> = {
    pending: '#ffc107',
    confirmed: '#2563eb',
    processing: '#2563eb',
    shipped: '#8b5cf6',
    out_for_delivery: '#6366f1',
    granted: '#10b981',
    delivered: '#10b981',
    cancelled: '#ef4444',
    cancel_requested: '#f97316',
    cancel_rejected: '#6b7280',
  }
  const known = newStatus in colors
  const statusInfo = {
    title: known ? t(`orderStatus.states.${newStatus}.title`) : t('orderStatus.kicker'),
    message: known ? t(`orderStatus.states.${newStatus}.message`) : t('orderStatus.updatedTo', { status: newStatus }),
    color: known ? colors[newStatus] : '#6b7280',
  }
  const statusWord = (status: string) => (t.has(`orderStatus.badge.${status}`) ? t(`orderStatus.badge.${status}`) : status)

  // On its way: who carries it and its number, with the carrier's own page behind it.
  const parcel = newStatus === 'shipped' || newStatus === 'out_for_delivery' ? await orderParcel(orderId) : null
  const vaultLink = newStatus === 'granted' ? await import('@/lib/vault/links').then(m => m.vaultLibraryUrl()) : null

  const from = await customerMailFromAsync()
  const subject = t('orderStatus.subject', { title: statusInfo.title, number: orderNumber })
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('orderStatus.kicker'),
    title: statusInfo.title,
    preheader: t('orderStatus.preheader', { title: statusInfo.title, number: orderNumber, message: statusInfo.message }),
    extraCss: `
      .status-badge { background-color: ${statusInfo.color}; color: white; font-size: 18px; font-weight: bold; text-align: center; padding: 15px 20px; border-radius: 8px; margin: 20px 0; text-transform: uppercase; }
    `,
    content: `
      <p>${t('core.hello', { name: customerName ?? '' })}</p>
      <p>${statusInfo.message}</p>

      ${
        cancellationNote
          ? `
      <div class="danger">
        <h4 style="margin-top: 0; color: #b91c1c;">${t('orderStatus.reason')}</h4>
        <p style="margin: 0;">${cancellationNote}</p>
      </div>
      `
          : ''
      }

      <div class="status-badge">${statusWord(newStatus)}</div>

      <div class="card">
        <h3 style="margin-top: 0;">${t('core.orderDetails')}</h3>
        <p><strong>${t('core.orderNumber')}</strong> ${orderNumber}</p>
        ${parcel?.carrier ? `<p><strong>${t('orderStatus.carrier')}</strong> ${escapeHtml(parcel.carrier)}</p>` : ''}
        ${
          parcel
            ? `<p><strong>${t('orderStatus.trackingNumber')}</strong> ${parcel.page ? `<a href="${escapeHtml(parcel.page)}">${escapeHtml(parcel.number)}</a>` : escapeHtml(parcel.number)}</p>`
            : ''
        }
        ${previousStatus ? `<p><strong>${t('orderStatus.previousStatus')}</strong> ${statusWord(previousStatus)}</p>` : ''}
        <p><strong>${t('core.updated')}</strong> ${f.date(new Date(), { dateStyle: 'long', timeStyle: 'short' })}</p>
      </div>

      ${
        newStatus === 'shipped'
          ? `
        <div class="info">
          <h4 style="margin-top: 0; color: #1e40af;">${t('orderStatus.shippedTitle')}</h4>
          <p>${t('orderStatus.shippedText')}</p>
          <p style="text-align: center; margin: 0;">
            <a href="${orderLink}" class="button" style="padding: 10px 24px; font-size: 14px;">
              ${t('orderStatus.track')}
            </a>
          </p>
        </div>
      `
          : ''
      }

      ${
        vaultLink
          ? `
        <div class="info">
          <h4 style="margin-top: 0;">${t('orderStatus.vaultTitle')}</h4>
          <p style="text-align: center; margin: 0;">
            <a href="${vaultLink}" class="button" style="padding: 10px 24px; font-size: 14px; color:#ffffff;">
              ${t('core.openVault')}
            </a>
          </p>
        </div>
      `
          : ''
      }

      ${
        newStatus === 'delivered'
          ? `
        <div class="info">
          <h4 style="margin-top: 0;">${t('orderStatus.deliveredTitle')}</h4>
          <p>${t('orderStatus.deliveredText')}</p>
        </div>
      `
          : ''
      }

      <div class="cta">
        <a href="${orderLink}" class="button" style="color:#ffffff;">
          ${t('core.viewOrderDetails')}
        </a>
      </div>

      <p>${t('orderStatus.questions')}</p>
    `,
    footerLines: [address, contactLine, SHIPPING_STATES.has(newStatus) ? await poweredByEmailLine(m) : ''],
  })
  const attachments = invoicePdfBuffer
    ? [
        {
          filename: await storeFileName('invoice', { number: orderNumber }),
          content: invoicePdfBuffer,
          contentType: 'application/pdf',
        },
      ]
    : []

  try {
    const info = await sendAuditedMail({
      from,
      to: customerEmail,
      subject,
      html,
      attachments,
      kind: 'order',
      templateName: 'order_status_update',
      entityType: 'orders',
      entityId: orderId ?? null,
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendPaymentStatusUpdate(
  customerEmail: string,
  customerName: string,
  orderNumber: string,
  orderId: string,
  newPaymentStatus: string,
  orderTotal: number,
  /** Why a transfer proof was not accepted. */
  note?: string,
  /** A manual-method payment (PayPal, Wise…): its name replaces "bank transfer" in the proof messages. Partial: a
   *  refund of part of the payment (an order change's), `orderTotal` being what went back. */
  opts?: { method?: string; partial?: boolean }
) {
  const orderPage = await orderUrlById(orderId)
  const contactLine = await storeContactLine()
  const brand = await currentBrandNameAsync()
  const address = await storeAddressLine()
  const m = await mailFor('email', { kind: 'customer', email: customerEmail })
  const { t, f } = m
  const orderLink = await m.url(orderPage)
  const colors: Record<string, string> = { paid: '#10b981', pending: '#ffc107', failed: '#ef4444', refunded: '#8b5cf6', proof_received: '#ffc107', proof_rejected: '#ef4444' }
  const known = newPaymentStatus in colors
  const manualMessage =
    opts?.method && (newPaymentStatus === 'proof_received' || newPaymentStatus === 'proof_rejected')
      ? t(newPaymentStatus === 'proof_received' ? 'manualPay.proofReceived' : 'manualPay.proofRejected', { method: opts.method })
      : null
  const partial = !!opts?.partial && newPaymentStatus === 'refunded'
  const paymentInfo = {
    title: partial ? t('paymentStatus.partialRefund.title') : known ? t(`paymentStatus.states.${newPaymentStatus}.title`) : t('paymentStatus.kicker'),
    message: partial
      ? t('paymentStatus.partialRefund.message')
      : manualMessage ?? (known ? t(`paymentStatus.states.${newPaymentStatus}.message`) : t('paymentStatus.updatedTo', { status: newPaymentStatus })),
    color: known ? colors[newPaymentStatus] : '#6b7280',
  }
  const statusWord = known ? t(`paymentStatus.badge.${newPaymentStatus}`) : newPaymentStatus
  // A refund mail's sum is what went back, in part or in full.
  const amountLabel = t(newPaymentStatus === 'refunded' ? 'paymentStatus.partialRefund.amount' : 'paymentStatus.orderAmount')

  const from = await customerMailFromAsync()
  const subject = t('orderStatus.subject', { title: paymentInfo.title, number: orderNumber })
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('paymentStatus.kicker'),
    title: paymentInfo.title,
    preheader: t('orderStatus.preheader', { title: paymentInfo.title, number: orderNumber, message: paymentInfo.message }),
    extraCss: `
      .payment-badge { background-color: ${paymentInfo.color}; color: white; font-size: 18px; font-weight: bold; text-align: center; padding: 15px 20px; border-radius: 8px; margin: 20px 0; text-transform: uppercase; }
      .amount-box { background-color: white; padding: 20px; border-radius: 8px; margin: 20px 0; text-align: center; }
      .amount { font-size: 32px; font-weight: bold; color: #2563eb; }
    `,
    content: `
      <p>${t('core.hello', { name: customerName ?? '' })}</p>
      <p>${paymentInfo.message}</p>

      <div class="payment-badge">${statusWord}</div>
      ${
        note
          ? `
      <div class="danger">
        <h4 style="margin-top: 0; color: #b91c1c;">${t('orderStatus.reason')}</h4>
        <p style="margin: 0;">${escapeHtml(note)}</p>
      </div>
      `
          : ''
      }

      <div class="amount-box">
        <p style="margin: 0; color: #666;">${amountLabel}</p>
        <div class="amount">${f.money(Number(orderTotal || 0))}</div>
      </div>

      <div class="card">
        <h3 style="margin-top: 0;">${t('core.orderDetails')}</h3>
        <p><strong>${t('core.orderNumber')}</strong> ${orderNumber}</p>
        <p><strong>${t('paymentStatus.statusLabel')}</strong> ${statusWord}</p>
        <p><strong>${t('core.updated')}</strong> ${f.date(new Date(), { dateStyle: 'long', timeStyle: 'short' })}</p>
      </div>

      ${
        newPaymentStatus === 'paid'
          ? `
        <div class="info">
          <h4 style="margin-top: 0;">${t('paymentStatus.paidTitle')}</h4>
          <p>${t('paymentStatus.paidText')}</p>
        </div>
      `
          : ''
      }

      ${
        newPaymentStatus === 'pending'
          ? `
        <div class="info">
          <h4 style="margin-top: 0;">${t('core.actionRequired')}</h4>
          <p>${t('paymentStatus.pendingText')}</p>
        </div>
      `
          : ''
      }

      ${
        newPaymentStatus === 'refunded'
          ? `
        <div class="info">
          <h4 style="margin-top: 0;">${t('paymentStatus.refundedTitle')}</h4>
          <p>${t('paymentStatus.refundedText')}</p>
        </div>
      `
          : ''
      }

      ${
        newPaymentStatus === 'failed'
          ? `
        <div class="danger">
          <h4 style="margin-top: 0; color: #ef4444;">${t('paymentStatus.failedTitle')}</h4>
          <p>${t.markup('paymentStatus.failedText', { strong: chunks => `<strong>${chunks}</strong>` })}</p>
          <p>${t('paymentStatus.retry')}</p>
        </div>
      `
          : ''
      }

      <div class="cta">
        <a href="${orderLink}" class="button" style="color:#ffffff;">
          ${t('core.viewOrderDetails')}
        </a>
      </div>

      <p>${t('paymentStatus.questions')}</p>
    `,
    footerLines: [address, contactLine],
  })

  try {
    const info = await sendAuditedMail({
      from,
      to: customerEmail,
      subject,
      html,
      kind: 'order',
      templateName: 'payment_status',
      entityType: 'orders',
      entityId: orderId ?? null,
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}
