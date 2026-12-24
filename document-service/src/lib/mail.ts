import { DEFAULT_LOCALE, type Locale } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { resilientFetch } from '@jeffi/resilience'
import { signServiceToken } from '@jeffi/service-auth'
import { currentTenant, queryOne, PLATFORM_TENANT_ID } from '@jeffi/tenancy'
import { applyMailTheme, mailShell } from './mail-template'
import { recordEmailSend, type ReplyTarget } from './reply-context'
import { documentLocale, localeColumns, type LocaleFields } from './doc-text'
import { currentBrandNameAsync, customerMailFromAsync, storeAddressLine, storeContactLine, storeMailTheme } from './brand'
import { pageMoney } from './doc-region'
import { getStoreRegion } from './store-region'

const MESSAGING_URL = process.env.MESSAGING_URL || 'http://localhost:3101'
/** Amounts in the store's currency, with its sign and digits: a store keeps one currency once it has documents. */
const storeMoney = async () => pageMoney((await getStoreRegion()).currency)
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)

type Result = { success: boolean; messageId?: string; error?: unknown }

async function send(to: string, subject: string, html: string, templateName: string, metadata: Record<string, unknown>, reply?: ReplyTarget | null): Promise<Result> {
  // No tenant in scope is the platform's own request, except in a store's pod, where it fails closed.
  const t = currentTenant() ?? (process.env.SERVICE_TENANT_SLUG ? null : { tenantId: PLATFORM_TENANT_ID, slug: 'platform' })
  if (!t) return { success: false, error: 'no tenant context in this store pod' }
  html = applyMailTheme(html, { ...(await storeMailTheme()), replyHint: !!reply })
  try {
    const res = await resilientFetch('messaging', `${MESSAGING_URL}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${signServiceToken({ service: 'documents', tenantId: t.tenantId, tenantSlug: t.slug, internal: true })}`,
      },
      body: JSON.stringify({ channel: 'email', to, subject, body: html, from: await customerMailFromAsync(), reference: templateName, metadata, reply_to: reply?.replyTo }),
    })
    const d: any = await res.json().catch(() => ({}))
    if (!res.ok) return { success: false, error: d?.message ?? res.statusText }
    if (reply && d.status !== 'failed') await recordEmailSend(reply.contextId, d.provider_ref)
    return { success: d.status !== 'failed', messageId: d.id, error: d.error ?? undefined }
  } catch (error) {
    return { success: false, error }
  }
}

/** The words for whoever the mail is addressed to: their account's language, else the store's. */
async function recipient(email: string) {
  let locale: Locale = DEFAULT_LOCALE
  try {
    locale = documentLocale((await queryOne<LocaleFields>(`SELECT ${localeColumns('LOWER(email) = LOWER($1)')}`, [email])) ?? {})
  } catch {
    // A mail is never lost over its language.
  }
  const [t, footer] = await Promise.all([getTranslator(locale, 'documents'), getTranslator(locale, 'email.shell')])
  return { locale, t, lang: { lang: locale, replyHintText: footer('replyHint') } }
}

type Recipient = Awaited<ReturnType<typeof recipient>>

/** `phone` adds the store's phone to the contact line: a supplier's mail has it, a shopper's never does. */
async function shell(to: Recipient, kicker: string, title: string, content: string, { phone = false } = {}) {
  const brand = await currentBrandNameAsync()
  const contact = await storeContactLine({ phone })
  const address = await storeAddressLine()
  return { brand, html: mailShell({ brand, ...to.lang, kicker, title, content: content + (contact ? `<p>${contact}</p>` : ''), footerLines: [address] }) }
}

export async function sendInvoiceFinalizedEmail(toEmail: string, customerName: string, invoiceNumber: string, totalAmount: number, orderNumber?: string, viewUrl?: string, reply?: ReplyTarget | null): Promise<Result> {
  const to = await recipient(toEmail)
  const { t, locale } = to
  const money = await storeMoney()
  const { brand, html } = await shell(to, t('mail.invoice.kicker'), t('mail.invoice.title', { number: invoiceNumber }), `
    <p>${t('mail.dear', { name: esc(customerName) })}</p>
    <p>${t('mail.invoice.thanks')}</p>
    <div class="success">
      <p style="margin:0 0 6px"><strong>${t('mail.invoiceNo')}</strong> ${invoiceNumber}</p>
      ${orderNumber ? `<p style="margin:0 0 6px"><strong>${t('mail.orderNo')}</strong> ${orderNumber}</p>` : ''}
      <p style="margin:0"><strong>${t('mail.totalAmount')}</strong> ${money(totalAmount)}</p>
    </div>
    ${viewUrl ? `<div class="cta"><a href="${viewUrl}" class="button" style="color:#ffffff;">${t('mail.viewInvoice')}</a></div>` : ''}
    <p>${reply ? t('mail.replyToPay') : t('mail.invoice.contactUs')}</p>`)
  return send(toEmail, t('mail.invoice.subject', { number: invoiceNumber, brand }), html, 'invoice_finalized', { invoiceNumber, orderNumber: orderNumber ?? null, totalAmount, locale }, reply)
}

export async function sendQuotationFinalizedEmail(toEmail: string, consigneeName: string, quoteNumber: string, totalAmount: number, viewUrl: string, reply?: ReplyTarget | null): Promise<Result> {
  const brandName = await currentBrandNameAsync()
  const to = await recipient(toEmail)
  const { t, locale } = to
  const money = await storeMoney()
  const { brand, html } = await shell(to, t('mail.quotation.kicker'), t('mail.quotation.title', { number: quoteNumber }), `
    <p>${t('mail.dear', { name: esc(consigneeName) })}</p>
    <p>${t('mail.quotation.intro', { brand: esc(brandName) })}</p>
    <div class="info">
      <p style="margin:0 0 6px"><strong>${t('mail.quotationNo')}</strong> ${quoteNumber}</p>
      <p style="margin:0"><strong>${t('mail.totalAmount')}</strong> ${money(totalAmount)}</p>
    </div>
    <div class="cta"><a href="${viewUrl}" class="button" style="color:#ffffff;">${t('mail.viewQuotation')}</a></div>
    <p>${reply ? t('mail.quotation.reply') : t('mail.quotation.contactUs')}</p>`)
  return send(toEmail, t('mail.quotation.subject', { number: quoteNumber, brand }), html, 'quotation_finalized', { quoteNumber, totalAmount, locale }, reply)
}

export async function sendPurchaseOrderEmail(
  toEmail: string, contactName: string, supplierName: string, poNumber: string, totalAmount: number,
  items: Array<{ product_name: string; variant_name?: string | null; quantity: number; unit_cost: number; supplier_sku?: string | null }>, viewUrl?: string
): Promise<Result> {
  const to = await recipient(toEmail)
  const { t, locale } = to
  const money = await storeMoney()
  const code = (sku?: string | null) => sku ? `<br><span style="color:#6b7280;font-size:12px">${esc(t('mail.supplierCode', { code: sku }))}</span>` : ''
  const rows = items.map(it => `<tr>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">${esc(it.product_name)}${it.variant_name ? ` / ${esc(it.variant_name)}` : ''}${code(it.supplier_sku)}</td>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right">${it.quantity}</td>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right">${money(it.unit_cost)}</td></tr>`).join('')
  const { brand, html } = await shell(to, t('mail.po.kicker'), t('mail.po.title', { number: poNumber }), `
    <p>${t('mail.dear', { name: esc(contactName || supplierName) })}</p>
    <p>${t('mail.po.intro')}</p>
    <div class="info">
      <p style="margin:0 0 6px"><strong>${t('mail.poNumber')}</strong> ${poNumber}</p>
      <p style="margin:0"><strong>${t('mail.totalAmount')}</strong> ${money(totalAmount)}</p>
    </div>
    ${viewUrl ? `<div class="cta"><a href="${viewUrl}" class="button" style="color:#ffffff;">${t('mail.viewPurchaseOrder')}</a></div>` : ''}
    <table class="rows"><thead><tr><th>${t('mail.product')}</th><th style="text-align:right">${t('mail.qty')}</th><th style="text-align:right">${t('mail.unitCost')}</th></tr></thead><tbody>${rows}</tbody></table>
    <p style="margin-top:20px">${t('mail.po.questions')}</p>`, { phone: true })
  return send(toEmail, t('mail.po.subject', { number: poNumber, brand }), html, 'purchase_order', { poNumber, supplierName, totalAmount, locale })
}

export async function sendBusinessInvoiceGeneratedEmail(toEmail: string, name: string, invoiceNumber: string, orderNumber: string, totalAmount: number, viewUrl: string, reply?: ReplyTarget | null): Promise<Result> {
  const to = await recipient(toEmail)
  const { t, locale } = to
  const money = await storeMoney()
  const { brand, html } = await shell(to, t('mail.invoice.kicker'), t('mail.invoice.title', { number: invoiceNumber }), `
    <p>${t('mail.dear', { name: esc(name) })}</p>
    <p>${t('mail.businessInvoice.intro')}</p>
    <div class="info">
      <p style="margin:0 0 6px"><strong>${t('mail.invoiceNo')}</strong> ${invoiceNumber}</p>
      <p style="margin:0 0 6px"><strong>${t('mail.orderNo')}</strong> ${orderNumber}</p>
      <p style="margin:0"><strong>${t('mail.amountDue')}</strong> ${money(totalAmount)}</p>
    </div>
    <div class="cta"><a href="${viewUrl}" class="button" style="color:#ffffff;">${t('mail.viewInvoice')}</a></div>
    ${reply ? `<p>${t('mail.replyToPay')}</p>` : ''}`)
  return send(toEmail, t('mail.businessInvoice.subject', { number: invoiceNumber, brand }), html, 'business_invoice_generated', { invoiceNumber, orderNumber, totalAmount, locale }, reply)
}

export async function sendPOReceiveNotificationEmail(
  toEmail: string, contactName: string, supplierName: string, poNumber: string, grnNumber: string, newStatus: string,
  items: Array<{ product_name: string; variant_name?: string | null; quantity_received: number; unit_cost: number }>
): Promise<Result> {
  const to = await recipient(toEmail)
  const { t, locale } = to
  const statusLabel = newStatus === 'received' ? t('mail.poReceive.fully') : t('mail.poReceive.partially')
  const money = await storeMoney()
  const rows = items.map(it => `<tr>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">${esc(it.product_name)}${it.variant_name ? ` / ${esc(it.variant_name)}` : ''}</td>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right">${it.quantity_received}</td>
      <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right">${money(it.unit_cost)}</td></tr>`).join('')
  const { html } = await shell(to, t('mail.po.kicker'), t('mail.poReceive.title'), `
    <p>${t('mail.dear', { name: esc(contactName || supplierName) })}</p>
    <p>${t('mail.poReceive.intro')}</p>
    <div class="success">
      <p style="margin:0 0 6px"><strong>${t('mail.poNumber')}</strong> ${poNumber}</p>
      <p style="margin:0 0 6px"><strong>${t('mail.grnNumber')}</strong> ${grnNumber}</p>
      <p style="margin:0"><strong>${t('mail.status')}</strong> ${statusLabel}</p>
    </div>
    <table class="rows"><thead><tr><th>${t('mail.product')}</th><th style="text-align:right">${t('mail.qtyReceived')}</th><th style="text-align:right">${t('mail.unitCost')}</th></tr></thead><tbody>${rows}</tbody></table>
    <p style="margin-top:20px">${t('mail.poReceive.thanks')}</p>`, { phone: true })
  return send(toEmail, t('mail.poReceive.subject', { number: poNumber, status: statusLabel }), html, 'po_receive', { poNumber, grnNumber, newStatus, supplierName, locale })
}

export async function sendRfqConvertedToQuotationEmail(toEmail: string, name: string, rfqNumber: string, quoteNumber: string, totalAmount: number, viewUrl: string): Promise<Result> {
  const brand = await currentBrandNameAsync()
  const contact = await storeContactLine()
  const { t, locale, lang } = await recipient(toEmail)
  const money = await storeMoney()
  const html = mailShell({ brand, ...lang, kicker: t('mail.rfq.kicker'), title: t('mail.rfq.title', { number: quoteNumber }), content: `
    <p>${t('mail.dear', { name: esc(name) })}</p>
    <p>${t('mail.rfq.intro', { rfq: `<strong>${rfqNumber}</strong>` })}</p>
    <div class="info">
      <p style="margin:0 0 6px"><strong>${t('mail.quotationNo')}</strong> ${quoteNumber}</p>
      <p style="margin:0"><strong>${t('mail.totalAmount')}</strong> ${money(totalAmount)}</p>
    </div>
    <div class="cta"><a href="${viewUrl}" class="button" style="color:#ffffff;">${t('mail.viewQuotation')}</a></div>
    <p>${t('mail.rfq.review')}</p>`, footerLines: [contact] })
  return send(toEmail, t('mail.rfq.subject', { number: quoteNumber, brand }), html, 'rfq_converted_to_quotation', { rfqNumber, quoteNumber, totalAmount, locale })
}
