import { DEFAULT_LOCALE, type Locale } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { resilientFetch } from '@jeffi/resilience'
import { signServiceToken } from '@jeffi/service-auth'
import { currentTenant, queryOne, PLATFORM_TENANT_ID } from '@jeffi/tenancy'
import { applyMailTheme, mailShell } from './mail-template'
import { dropUnasked, recordEmailSend, type ReplyTarget } from './reply-context'
import { documentLocale, localeColumns, type LocaleFields } from './doc-text'
import { currentBrandNameAsync, customerMailFromAsync, storeAddressLine, storeContactLine, storeMailTheme } from './brand'
import { addressLine, numberLocale, pageMoney, quantityFormat } from './doc-region'
import { poLineName, poLineUnits, poPackNote, type PoNames, type PoUnits } from './po-paper'
import { getStoreRegion } from './store-region'

const MESSAGING_URL = process.env.MESSAGING_URL || 'http://localhost:3101'
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)

/** `status` is the message service's when it refused (402: the store's wallet can't pay for the mail). */
type Result = { success: boolean; messageId?: string; error?: unknown; status?: number }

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
    const went = res.ok && d.status !== 'failed'
    if (reply) await (went ? recordEmailSend(reply.contextId, d.provider_ref) : dropUnasked(reply))
    if (!res.ok) return { success: false, error: d?.message ?? res.statusText, status: res.status }
    return { success: went, messageId: d.id, error: d.error ?? undefined }
  } catch (error) {
    return { success: false, error }
  }
}

/** The words for whoever the mail is addressed to: their account's language, else the store's. The store's region
 *  gives the amounts (its currency, sign and digits) and, abroad, the neutral wording; amounts, units and the store's
 *  country read there as on the paper itself. */
async function recipient(email: string, storeLocale?: string | null) {
  let locale: Locale = DEFAULT_LOCALE
  try {
    locale = storeLocale !== undefined ? documentLocale({ store_locale: storeLocale })
      : documentLocale((await queryOne<LocaleFields>(`SELECT ${localeColumns('LOWER(email) = LOWER($1)')}`, [email])) ?? {})
  } catch {
    // A mail is never lost over its language.
  }
  const region = await getStoreRegion()
  const numbers = numberLocale(locale, region.country)
  const [t, footer, units] = await Promise.all([
    getTranslator(locale, 'documents', region),
    getTranslator(locale, 'email.shell', region),
    numbers === DEFAULT_LOCALE ? null : getTranslator(locale, 'ui.units'),
  ])
  return {
    locale, t, units,
    money: pageMoney(region.currency, numbers),
    quantity: quantityFormat(region.currency, numbers),
    address: (saved: string) => (numbers === DEFAULT_LOCALE ? saved : addressLine(saved, region.country, numbers)),
    lang: { lang: locale, replyHintText: footer('replyHint') },
  }
}

type Recipient = Awaited<ReturnType<typeof recipient>>

/** `phone` adds the store's phone to the contact line: a supplier's mail has it, a shopper's never does. */
async function shell(to: Recipient, kicker: string, title: string, content: string, { phone = false } = {}) {
  const brand = await currentBrandNameAsync()
  const contact = await storeContactLine({ phone })
  const address = to.address(await storeAddressLine())
  return { brand, html: mailShell({ brand, ...to.lang, kicker, title, content: content + (contact ? `<p>${contact}</p>` : ''), footerLines: [address] }) }
}

/** `paid`: the amount is what was paid, and nobody is asked to pay. */
export async function sendInvoiceFinalizedEmail(toEmail: string, customerName: string, invoiceNumber: string, totalAmount: number, orderNumber?: string, viewUrl?: string, reply?: ReplyTarget | null, { paid = false } = {}): Promise<Result> {
  const to = await recipient(toEmail)
  const { t, locale, money } = to
  const { brand, html } = await shell(to, t('mail.invoice.kicker'), t('mail.invoice.title', { number: invoiceNumber }), `
    <p>${t('mail.dear', { name: esc(customerName) })}</p>
    <p>${t('mail.invoice.thanks')}</p>
    <div class="success">
      <p style="margin:0 0 6px"><strong>${t('mail.invoiceNo')}</strong> ${invoiceNumber}</p>
      ${orderNumber ? `<p style="margin:0 0 6px"><strong>${t('mail.orderNo')}</strong> ${orderNumber}</p>` : ''}
      <p style="margin:0"><strong>${t(paid ? 'mail.amountPaid' : 'mail.totalAmount')}</strong> ${money(totalAmount)}</p>
    </div>
    ${viewUrl ? `<div class="cta"><a href="${viewUrl}" class="button" style="color:#ffffff;">${t('mail.viewInvoice')}</a></div>` : ''}
    <p>${reply && !paid ? t('mail.replyToPay') : t('mail.invoice.contactUs')}</p>`)
  return send(toEmail, t('mail.invoice.subject', { number: invoiceNumber, brand }), html, 'invoice_finalized', { invoiceNumber, orderNumber: orderNumber ?? null, totalAmount, locale }, reply)
}

export async function sendQuotationFinalizedEmail(toEmail: string, consigneeName: string, quoteNumber: string, totalAmount: number, viewUrl: string, reply?: ReplyTarget | null): Promise<Result> {
  const brandName = await currentBrandNameAsync()
  const to = await recipient(toEmail)
  const { t, locale, money } = to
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

interface PoMailLine extends PoNames, PoUnits { quantity: number; unit_cost: number; supplier_sku?: string | null }

/** The lines as the paper prints them: the pieces, and under the name the packs and the supplier's own code. */
const poRows = ({ t, units: words, money, quantity }: Recipient, items: PoMailLine[]) => items.map(it => {
  const units = poLineUnits(it, t('page.pieces'), words)
  const small = [poPackNote(units, quantity), it.supplier_sku && t('mail.supplierCode', { code: it.supplier_sku })].filter(Boolean)
  const cell = 'padding:8px 12px;border-bottom:1px solid #e5e7eb'
  return `<tr>
      <td style="${cell}">${esc(poLineName(it))}${small.map(s => `<br><span style="color:#6b7280;font-size:12px">${esc(s)}</span>`).join('')}</td>
      <td style="${cell};text-align:right">${quantity(it.quantity)} ${esc(units.piece)}</td>
      <td style="${cell};text-align:right">${money(it.unit_cost)}</td></tr>`
}).join('')

export async function sendPurchaseOrderEmail(
  toEmail: string, contactName: string, supplierName: string, poNumber: string, totalAmount: number,
  items: PoMailLine[], viewUrl?: string
): Promise<Result> {
  const to = await recipient(toEmail)
  const { t, locale, money } = to
  const rows = poRows(to, items)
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

export async function sendBusinessInvoiceGeneratedEmail(toEmail: string, name: string, invoiceNumber: string, orderNumber: string, totalAmount: number, viewUrl: string, reply?: ReplyTarget | null, { paid = false } = {}): Promise<Result> {
  const to = await recipient(toEmail)
  const { t, locale, money } = to
  const { brand, html } = await shell(to, t('mail.invoice.kicker'), t('mail.invoice.title', { number: invoiceNumber }), `
    <p>${t('mail.dear', { name: esc(name) })}</p>
    <p>${t('mail.businessInvoice.intro')}</p>
    <div class="info">
      <p style="margin:0 0 6px"><strong>${t('mail.invoiceNo')}</strong> ${invoiceNumber}</p>
      <p style="margin:0 0 6px"><strong>${t('mail.orderNo')}</strong> ${orderNumber}</p>
      <p style="margin:0"><strong>${t(paid ? 'mail.amountPaid' : 'mail.amountDue')}</strong> ${money(totalAmount)}</p>
    </div>
    <div class="cta"><a href="${viewUrl}" class="button" style="color:#ffffff;">${t('mail.viewInvoice')}</a></div>
    ${reply && !paid ? `<p>${t('mail.replyToPay')}</p>` : ''}`)
  return send(toEmail, t('mail.businessInvoice.subject', { number: invoiceNumber, brand }), html, 'business_invoice_generated', { invoiceNumber, orderNumber, totalAmount, locale }, reply)
}

export async function sendPOReceiveNotificationEmail(
  toEmail: string, contactName: string, supplierName: string, poNumber: string, grnNumber: string, newStatus: string,
  items: Array<Omit<PoMailLine, 'quantity'> & { quantity_received: number }>
): Promise<Result> {
  const to = await recipient(toEmail)
  const { t, locale } = to
  const statusLabel = newStatus === 'received' ? t('mail.poReceive.fully') : t('mail.poReceive.partially')
  const rows = poRows(to, items.map(it => ({ ...it, quantity: it.quantity_received })))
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

/** A note to the store's own team (a supplier's shipment), in the store's language: what happened and where to look. */
export async function sendStoreMail(
  toEmail: string, storeLocale: string | null, title: string, message: string, link: string, templateName: string, metadata: Record<string, unknown>
): Promise<Result> {
  const to = await recipient(toEmail, storeLocale)
  const { html } = await shell(to, to.t('shipments.mail.kicker'), esc(title), `
    <p>${esc(message)}</p>
    <div class="cta"><a href="${esc(link)}" class="button" style="color:#ffffff;">${to.t('shipments.mail.open')}</a></div>`)
  return send(toEmail, title, html, templateName, { ...metadata, locale: to.locale })
}
