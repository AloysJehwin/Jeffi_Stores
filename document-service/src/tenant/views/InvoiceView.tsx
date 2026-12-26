import { EXPORT_ENDORSEMENT, paperTax } from '@jeffi/gst'
import { INDIA_REGION, ltrText } from '@jeffi/i18n'
import { fmtQty } from '../../lib/number-display'
import { ENGLISH_TEXT, type DocText } from '../../lib/doc-text'
import { localityLine } from '../../lib/address-lines'
import { separateBilling } from '../../lib/billing-address'
import { paymentModeText } from '../../lib/invoice-dispatch'
import { accountWord, addressLine, chargesGst, countryName, documentDay, numberLocale, pageDay, pageMoney, paperPercent, quantityFormat, type DocumentRegion } from '../../lib/doc-region'
import { soldUnitRate } from '../../lib/quotation-line'
import TaxLines from './TaxLines'
import { lineRateLabels } from '../../lib/tax-table'
import { exportAmounts, exportParticulars, exportValue, invoiceExportOf } from '../../lib/export-invoice'
import { invoiceLineOf, invoiceOrderOf } from '../../lib/invoice-order'

interface Props {
  order: any
  items: any[]
  settings: Record<string, string>
  token: string
  text?: DocText
  /** The store's: India's when none is given, as on the PDFs. */
  region?: DocumentRegion
}

const PAYMENT_STATUS: Record<string, string> = {
  paid: 'paid', pending: 'pending', unpaid: 'unpaid', partial: 'partial', failed: 'failed', refunded: 'refunded', cancelled: 'cancelled',
  cod_pending: 'codPending', cod_collected: 'codCollected',
}

// i18n-keys: documents.page.paymentStatus.*
export default function InvoiceView({ order, items, settings, token, text = ENGLISH_TEXT, region = INDIA_REGION }: Props) {
  // The day the invoice was made in the store's zone, as its PDF shows it.
  const fmtDate = (d: any) => {
    const day = documentDay(d, region.timeZone)
    return text.date(day, () => pageDay(day, region.timeZone))
  }
  const paymentStatus = (v: string) => (Object.hasOwn(PAYMENT_STATUS, v) ? text.t(`page.paymentStatus.${PAYMENT_STATUS[v]}`) : v)
  const pdfHref = `/${encodeURIComponent(token)}/pdf`

  const gst = chargesGst(region)
  const tax = gst ? null : paperTax(order)
  const rateLabels = lineRateLabels(tax, items.map(it => it.gst_rate), text.locale)
  const india = region.country === INDIA_REGION.country
  const currency = order.currency || region.currency
  const numbers = numberLocale(text.locale, region.country)
  const money = pageMoney(currency, numbers)
  const groupQty = quantityFormat(currency, numbers)
  // As typed in India; elsewhere grouped as the amounts are.
  const showQty = (n: any) => {
    const plain = fmtQty(n)
    return india || !plain ? plain : groupQty(Number(plain))
  }

  const tradeName = settings.business_trade_name || settings.business_legal_name || ''
  const isCashSale = order.source === 'cash_sale'
  const trackingNumber = order.tracking_number || (!india && order.awb_number)
  const isCancelled = order.status === 'cancelled' || order.status === 'returned'

  // Billed to an address of its own where the order has one, as on the PDF: the delivery address then stands beside it.
  const billing = separateBilling(order)
  const billed = billing ?? order

  // An address with no country is where the store is. Outside India the town line follows the address's country, which
  // then closes it unless address and store are both in India.
  const addressLines = (a: any, phone: unknown) => {
    const country = a.country_code || region.country
    const inIndia = country === INDIA_REGION.country
    const town = inIndia ? '' : localityLine(country, a.city, a.state, a.postal_code)
    const addressed = Boolean(a.address_line1 || a.address_line2 || a.city || a.state || a.postal_code)
    return (
      <>
        {a.address_line1 && <p className="text-gray-500 mt-0.5"><bdi>{a.address_line1}</bdi></p>}
        {a.address_line2 && <p className="text-gray-500"><bdi>{a.address_line2}</bdi></p>}
        {inIndia
          ? (a.city || a.state) && (
              <p className="text-gray-500">
                {[a.city, a.state].filter(Boolean).join(', ')}
                {a.postal_code ? ` - ${a.postal_code}` : ''}
              </p>
            )
          : town && <p className="text-gray-500"><bdi>{town}</bdi></p>}
        {addressed && !(inIndia && india) && <p className="text-gray-500">{countryName(country, numbers)}</p>}
        {phone ? <p className="text-gray-500 mt-0.5">{text.t('page.phone', { phone: ltrText(String(phone), text.locale) })}</p> : null}
      </>
    )
  }

  const exported = invoiceExportOf(order)
  const sums = exported ? exportAmounts(invoiceOrderOf(order), items.map(invoiceLineOf)) : null
  const taxable = sums?.own ?? (Number(order.taxable_amount) || 0)
  const cgst = Number(order.cgst_amount) || 0
  const sgst = Number(order.sgst_amount) || 0
  const igst = Number(order.igst_amount) || 0
  const total = Number(order.total_amount) || 0
  const net = total - (tax?.lines.reduce((s, l) => s + l.amount, 0) ?? 0)
  const hasGst = gst && (cgst > 0 || sgst > 0 || igst > 0)

  const discount = sums ? Math.max(-sums.rest, 0) : Number(order.discount_amount) || 0
  const bizDiscount = Number(order.business_discount_amount) || 0
  const shipping = sums ? Math.max(sums.rest, 0) : Number(order.shipping_amount) || 0
  const codFee = Number(order.cod_fee_amount) || 0

  // Prorate business discount across the goods by their share of the goods' subtotal; services carry none
  const itemsSubtotal = items.reduce((s, it) => s + (it.is_addon ? 0 : Number(it.total_price) || 0), 0)

  return (
    <div className="container mx-auto px-4 py-6 sm:py-8">
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
        {/* Header */}
        <div className="bg-[#1a3a4a] text-white px-6 py-5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {isCashSale ? text.t('page.cashReceiptTitle') : gst ? text.both('page.taxInvoiceTitle') : text.t('view.type.invoice')}
            </h1>
            <p className="text-[#7ecde4] font-mono text-sm mt-0.5"><bdi>#{order.invoice_number}</bdi></p>
            <div className="text-sm mt-1 space-y-0.5">
              {!isCashSale && order.order_number && (
                <div className="text-gray-400 text-xs">{text.t('page.orderNumber', { number: order.order_number })}</div>
              )}
              <div className="text-gray-300">
                {text.t('page.dateLabel')} <span className="text-white font-medium">{fmtDate(order.invoice_date || order.created_at)}</span>
              </div>
              {order.corrected_at && <div className="text-gray-400 text-xs">{text.t('correction.correctedOn', { date: fmtDate(order.corrected_at) })}</div>}
              {isCancelled && (
                <span className="inline-block mt-1 px-2 py-0.5 bg-red-500/30 text-red-300 text-xs font-semibold rounded uppercase">
                  {order.status === 'returned' ? text.t('page.returned') : text.t('page.cancelled')}
                </span>
              )}
            </div>
          </div>
          {/* Download PDF button */}
          <a
            href={pdfHref}
            title={text.t('page.download')}
            className="shrink-0 self-start inline-flex items-center gap-2 px-4 py-2 rounded border border-white/30 bg-white/10 text-white text-sm font-semibold hover:bg-white/20 disabled:opacity-60 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
            {text.t('page.download')}
          </a>
        </div>

        <div className="p-5 sm:p-6 space-y-6">
          {/* Seller + Customer */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4${billing ? ' lg:grid-cols-3' : ''}`}>
            {/* From (seller) */}
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-sm">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">{text.t('page.from')}</p>
              <p className="font-semibold text-gray-800">{tradeName}</p>
              {settings.business_legal_name && settings.business_legal_name !== tradeName && (
                <p className="text-gray-500 text-xs">{settings.business_legal_name}</p>
              )}
              {settings.business_address && <p className="text-gray-500 mt-0.5"><bdi>{addressLine(settings.business_address, region.country, numbers)}</bdi></p>}
              {gst && settings.business_gstin && <p className="text-gray-500 mt-0.5">GSTIN: {settings.business_gstin}</p>}
              {!gst && settings.business_vat_id && <p className="text-gray-500 mt-0.5">{text.t('page.taxId', { id: settings.business_vat_id })}</p>}
              {settings.business_phone && <p className="text-gray-500 mt-0.5">{text.t('page.phone', { phone: ltrText(String(settings.business_phone), text.locale) })}</p>}
              {settings.business_email && <p className="text-gray-500 mt-0.5">{settings.business_email}</p>}
            </div>

            {/* Bill To (customer) */}
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-sm">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">
                {isCashSale ? text.t('page.customer') : text.t('page.billTo')}
              </p>
              {order.buyer_company && <p className="font-semibold text-gray-800">{order.buyer_company}</p>}
              <p className={order.buyer_company ? 'text-gray-500 mt-0.5' : 'font-semibold text-gray-800'}>{billed.full_name || order.customer_name || '—'}</p>
              {addressLines(billed, billing ? billing.phone : order.address_phone)}
              {gst && order.buyer_gstin && <p className="text-gray-500 mt-0.5">GSTIN: {order.buyer_gstin}</p>}
              {!india && order.buyer_tax_id && <p className="text-gray-500 mt-0.5">{text.t('page.taxId', { id: order.buyer_tax_id })}</p>}
            </div>

            {/* Ship To, where it is another address */}
            {billing && (
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-sm">
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">{text.t('design.shipTo')}</p>
                <p className="font-semibold text-gray-800">{order.full_name || order.customer_name || '—'}</p>
                {addressLines(order, order.address_phone)}
              </div>
            )}
          </div>

          {exported && (
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-sm text-gray-600">
              <p className="font-semibold text-gray-800">{EXPORT_ENDORSEMENT[exported.type]}</p>
              {[...exportParticulars(exported, text, d => text.date(d, () => pageDay(d, region.timeZone))), exportValue(exported, text, currency)].map(
                p => p && <p key={p} className="mt-0.5"><bdi>{p}</bdi></p>
              )}
            </div>
          )}

          {/* Payment info row */}
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-sm">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">{text.t('page.paymentDetails')}</p>
            <div className="flex flex-wrap gap-x-8 gap-y-1 text-gray-600">
              <span>
                {text.t('page.mode')}{' '}
                <span className="font-medium">
                  {paymentModeText(order, text.t) || (order.payment_status === 'paid' ? text.t('page.online') : text.t('page.pending'))}
                </span>
              </span>
              <span>
                {text.t('page.status')}{' '}
                <span
                  className={`font-medium ${order.payment_status === 'paid' ? 'text-green-600' : 'text-orange-500'}`}
                >
                  {order.payment_status ? paymentStatus(order.payment_status) : text.t('page.pending')}
                </span>
              </span>
              {trackingNumber && (
                <span>
                  {text.t('page.tracking')} <span className="font-medium font-mono">{trackingNumber}</span>
                </span>
              )}
            </div>
          </div>

          {/* Items table */}
          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="w-full text-sm min-w-[600px]">
              <thead>
                <tr className="bg-[#1a3a4a] text-white">
                  <th className="text-start px-4 py-3 font-medium w-8">#</th>
                  <th className="text-start px-4 py-3 font-medium">{text.t('page.item')}</th>
                  {gst && <th className="text-end px-4 py-3 font-medium">HSN</th>}
                  <th className="text-end px-4 py-3 font-medium">{text.t('page.qty')}</th>
                  <th className="text-end px-4 py-3 font-medium">{text.t('page.rate')}</th>
                  <th className="text-end px-4 py-3 font-medium">{text.t('page.discPctDot')}</th>
                  <th className="text-end px-4 py-3 font-medium">{text.t('page.amount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {items.map((item: any, i: number) => {
                  const itemDiscount = Number(item.discount_amount) || 0
                  // Stored per piece; the row names the unit sold, a pack included.
                  const mrpVal = item.mrp != null ? soldUnitRate(item.mrp, item.sold_unit_factor) : null
                  const qty = Number(item.quantity)
                  const itemTotal = Number(item.total_price)
                  // Prorate order-level business discount to this line by its share of subtotal
                  const itemBizDiscount = !item.is_addon && itemsSubtotal > 0 ? bizDiscount * (itemTotal / itemsSubtotal) : 0
                  const netSellingTotal = itemTotal - itemBizDiscount
                  let discPct = 0
                  if (mrpVal != null && mrpVal > 0 && qty > 0) {
                    const mrpTotal = mrpVal * qty
                    discPct = mrpTotal > netSellingTotal ? ((mrpTotal - netSellingTotal) / mrpTotal) * 100 : 0
                  } else {
                    const grossTotal = netSellingTotal + itemDiscount + itemBizDiscount
                    discPct =
                      grossTotal > 0 && itemDiscount + itemBizDiscount > 0
                        ? ((itemDiscount + itemBizDiscount) / grossTotal) * 100
                        : 0
                  }
                  const discLabel = discPct >= 0.01 ? paperPercent(discPct, 2, numbers) : '—'
                  // Rate = MRP incl. GST when available, otherwise unit price incl. GST
                  const unitExclGST =
                    mrpVal != null && mrpVal > 0
                      ? mrpVal
                      : gst && Number(item.taxable_amount) > 0 && qty > 0
                        ? Number(item.taxable_amount) / qty
                        : Number(item.unit_price)
                  return (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="px-4 py-3 text-gray-400 text-xs">{i + 1}</td>
                      <td className="px-4 py-3 text-gray-800 font-medium leading-snug">
                        {item.product_name}
                        {rateLabels[i] && <span className="font-normal text-gray-500">{` (${rateLabels[i]})`}</span>}
                      </td>
                      {gst && <td className="px-4 py-3 text-end text-gray-500 text-xs">{item.hsn_code || '—'}</td>}
                      <td className="px-4 py-3 text-end text-gray-600">
                        {showQty(item.quantity)} {item.unit || ''}
                      </td>
                      <td className="px-4 py-3 text-end text-gray-600">{money(unitExclGST)}</td>
                      <td className="px-4 py-3 text-end text-gray-500 text-xs">{discLabel}</td>
                      <td className="px-4 py-3 text-end text-gray-800 font-semibold">{money(item.total_price)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="flex justify-end">
            <div className="w-64 text-sm divide-y divide-gray-100 border border-gray-200 rounded-lg overflow-hidden">
              {discount > 0 && (
                <div className="flex justify-between px-4 py-2.5 bg-gray-50">
                  <span className="text-gray-500">{text.t('page.discount')}</span>
                  <span className="text-green-600 font-medium">-{money(discount)}</span>
                </div>
              )}
              {bizDiscount > 0 && (
                <div className="flex justify-between px-4 py-2.5 bg-gray-50">
                  <span className="text-gray-500">{text.t('page.businessDiscount')}</span>
                  <span className="text-green-600 font-medium">-{money(bizDiscount)}</span>
                </div>
              )}
              {gst && taxable > 0 && (
                <div className="flex justify-between px-4 py-2.5 bg-gray-50">
                  <span className="text-gray-500">{text.t('page.taxableAmount')}</span>
                  <span className="text-gray-700 font-medium">{money(taxable)}</span>
                </div>
              )}
              {hasGst && cgst > 0 && (
                <div className="flex justify-between px-4 py-2 text-gray-500">
                  <span>CGST</span>
                  <span>{money(cgst)}</span>
                </div>
              )}
              {hasGst && sgst > 0 && (
                <div className="flex justify-between px-4 py-2 text-gray-500">
                  <span>SGST</span>
                  <span>{money(sgst)}</span>
                </div>
              )}
              {hasGst && igst > 0 && (
                <div className="flex justify-between px-4 py-2 text-gray-500">
                  <span>IGST</span>
                  <span>{money(igst)}</span>
                </div>
              )}
              {shipping > 0 && (
                <div className="flex justify-between px-4 py-2 text-gray-500">
                  <span>{text.t('page.shipping')}</span>
                  <span>{money(shipping)}</span>
                </div>
              )}
              {codFee > 0 && (
                <div className="flex justify-between px-4 py-2 text-gray-500">
                  <span>{text.t('page.codFee')}</span>
                  <span>{money(codFee)}</span>
                </div>
              )}
              {tax && !tax.included && <TaxLines tax={tax} net={net} text={text} money={money} />}
              <div className="flex justify-between px-4 py-3 bg-[#1a3a4a] text-white font-bold">
                <span>{text.t('page.total')}</span>
                <span>{money(total)}</span>
              </div>
              {tax?.included && <TaxLines tax={tax} net={net} text={text} money={money} />}
            </div>
          </div>

          {/* Bank details (non-cash); outside India only with an account number */}
          {(india ? settings.bank_account || settings.bank_name : settings.bank_account) && !isCashSale && (
            <div className="p-4 bg-gray-50 border border-gray-200 rounded-lg text-sm">
              <p className="font-semibold text-gray-600 mb-2">{text.t('page.bankDetails')}</p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-gray-500">
                {(settings.bank_holder_name || settings.business_legal_name) && (
                  <>
                    <span className="text-gray-400">{text.t(india ? 'page.accountHolder' : 'page.holder')}</span>
                    <span>{settings.bank_holder_name || settings.business_legal_name}</span>
                  </>
                )}
                {settings.bank_name && (
                  <>
                    <span className="text-gray-400">{text.t('page.bank')}</span>
                    <span>{settings.bank_name}</span>
                  </>
                )}
                {settings.bank_account && (
                  <>
                    <span className="text-gray-400">{india ? text.t('page.accountNo') : accountWord(settings.bank_account, text.t)}</span>
                    <span className="font-mono">{settings.bank_account}</span>
                  </>
                )}
                {settings.bank_ifsc && (
                  <>
                    <span className="text-gray-400">{india ? 'IFSC' : 'BIC'}</span>
                    <span className="font-mono">{settings.bank_ifsc}</span>
                  </>
                )}
                {settings.bank_branch && (
                  <>
                    <span className="text-gray-400">{text.t('page.branch')}</span>
                    <span>{settings.bank_branch}</span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="text-center text-xs text-gray-400 pt-2 border-t border-gray-100">
            {text.t(isCashSale ? 'page.footerReceipt' : 'page.footerInvoice', { contact: settings.business_email || tradeName })}
          </div>
        </div>
      </div>
    </div>
  )
}
