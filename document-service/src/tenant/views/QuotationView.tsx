import { paperTax } from '@jeffi/gst'
import { INDIA_REGION, ltrText } from '@jeffi/i18n'
import { ENGLISH_TEXT, type DocText } from '../../lib/doc-text'
import { localityLine } from '../../lib/address-lines'
import { accountWord, addressLine, chargesGst, columnDay, countryName, numberLocale, pageDay, pageMoney, paperPercent, quantityFormat, unitIn, type DocumentRegion } from '../../lib/doc-region'
import { soldUnitRate } from '../../lib/quotation-line'
import TaxLines from './TaxLines'

interface Props {
  qt: any
  items: any[]
  settings: Record<string, string>
  token: string
  text?: DocText
  /** The store's: India's when none is given, as on the PDFs. */
  region?: DocumentRegion
}

export default function QuotationView({ qt, items, settings, token, text = ENGLISH_TEXT, region = INDIA_REGION }: Props) {
  // A quotation's dates are DATE columns: their own day, the same in every zone.
  const fmtDate = (d: any) => {
    const day = columnDay(d)
    return text.date(day, () => pageDay(day, region.timeZone))
  }
  const pdfHref = `/${encodeURIComponent(token)}/pdf`

  const gst = chargesGst(region)
  const tax = gst ? null : paperTax(qt)
  const india = region.country === INDIA_REGION.country
  const currency = qt.currency || region.currency
  const numbers = numberLocale(text.locale, region.country)
  const units = numbers === 'en' ? null : text.units
  const money = pageMoney(currency, numbers)
  const groupQty = quantityFormat(currency, numbers)
  // As typed in India; elsewhere grouped as the amounts are.
  const qty = (n: any) => (india ? Number(n) : groupQty(Number(n)))
  // Consignee and buyer carry no country: they are where the store is. Outside India their town line follows that
  // country, whose name then closes the address.
  const town = (city: any, state: any, pincode: any, addressed: boolean) => {
    if (india)
      return (
        (city || state) && (
          <p className="text-gray-500">
            {[city, state].filter(Boolean).join(', ')}
            {pincode ? ` - ${pincode}` : ''}
          </p>
        )
      )
    const line = localityLine(region.country, city, state, pincode)
    return (
      <>
        {line && <p className="text-gray-500"><bdi>{line}</bdi></p>}
        {addressed && <p className="text-gray-500">{countryName(region.country, numbers)}</p>}
      </>
    )
  }

  const tradeName = settings.business_trade_name || settings.business_legal_name || ''

  // Compute from items when DB aggregate columns are NULL
  const itemsSubtotal = items.reduce((s: number, i: any) => s + Number(i.amount), 0)
  const itemsTaxable = items.reduce((s: number, i: any) => {
    return s + Number(i.amount) / (1 + Number(i.gst_rate) / 100)
  }, 0)
  const itemsCgst = items.reduce((s: number, i: any) => {
    const base = Number(i.amount) / (1 + Number(i.gst_rate) / 100)
    return s + (base * (Number(i.gst_rate) / 100)) / 2
  }, 0)
  const itemsSgst = itemsCgst

  const subtotal = Number(qt.subtotal) || itemsTaxable
  // An inter-state quotation's tax is all IGST.
  const igst = Number(qt.igst_amount) || 0
  const cgst = igst ? 0 : Number(qt.cgst_amount) || itemsCgst
  const sgst = igst ? 0 : Number(qt.sgst_amount) || itemsSgst
  const total = Number(qt.total_amount) || itemsSubtotal
  const net = total - (tax?.lines.reduce((s, l) => s + l.amount, 0) ?? 0)
  const hasGst = gst && (cgst > 0 || sgst > 0 || igst > 0)

  const totalDiscount = items.reduce((s: number, i: any) => {
    const d = Number(i.discount_pct)
    if (!d) return s
    return s + soldUnitRate(i.rate, i.sold_unit_factor) * Number(i.quantity) * (d / 100)
  }, 0)

  return (
    <div className="container mx-auto px-4 py-6 sm:py-8">
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
        {/* Header */}
        <div className="bg-[#1a3a4a] text-white px-6 py-5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{text.t('page.quotationTitle')}</h1>
            <p className="text-[#7ecde4] font-mono text-sm mt-0.5"><bdi>#{qt.quote_number}</bdi></p>
            <div className="text-sm mt-1 space-y-0.5">
              <div className="text-gray-300">
                {text.t('page.dateLabel')} <span className="text-white font-medium">{fmtDate(qt.quote_date)}</span>
              </div>
              {qt.valid_until && <div className="text-gray-400 text-xs">{text.t('page.validUntil', { date: fmtDate(qt.valid_until) })}</div>}
              {qt.status === 'draft' && (
                <span className="inline-block mt-1 px-2 py-0.5 bg-yellow-400/20 text-yellow-300 text-xs font-semibold rounded">
                  {text.t('page.draft')}
                </span>
              )}
            </div>
          </div>
          <a
            href={pdfHref}
            className="shrink-0 self-start bg-white text-[#1a3a4a] font-semibold px-4 sm:px-5 py-2 rounded hover:bg-gray-100 disabled:opacity-60 text-sm whitespace-nowrap"
          >
            {text.t('page.download')}
          </a>
        </div>

        <div className="p-5 sm:p-6 space-y-6">
          {/* Seller + Consignee */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

            {/* To (consignee) */}
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-sm">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">{text.t('page.toConsignee')}</p>
              <p className="font-semibold text-gray-800">{qt.consignee_name || '—'}</p>
              {qt.consignee_addr1 && <p className="text-gray-500 mt-0.5"><bdi>{qt.consignee_addr1}</bdi></p>}
              {qt.consignee_addr2 && <p className="text-gray-500"><bdi>{qt.consignee_addr2}</bdi></p>}
              {town(
                qt.consignee_city,
                qt.consignee_state,
                qt.consignee_pincode,
                Boolean(qt.consignee_addr1 || qt.consignee_addr2 || qt.consignee_city || qt.consignee_state || qt.consignee_pincode)
              )}
              {gst && qt.consignee_gstin && <p className="text-gray-500 mt-0.5">GSTIN: {qt.consignee_gstin}</p>}
              {!gst && qt.consignee_gstin && <p className="text-gray-500 mt-0.5">{text.t('page.taxId', { id: qt.consignee_gstin })}</p>}
              {qt.consignee_phone && <p className="text-gray-500 mt-0.5">{text.t('page.phone', { phone: ltrText(String(qt.consignee_phone), text.locale) })}</p>}
              {qt.consignee_email && <p className="text-gray-500 mt-0.5">{qt.consignee_email}</p>}
            </div>

            {/* Buyer (only if different) */}
            {!qt.buyer_same && qt.buyer_name && (
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-sm sm:col-span-2">
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">{text.t('page.buyer')}</p>
                <p className="font-semibold text-gray-800">{qt.buyer_name}</p>
                {qt.buyer_addr1 && <p className="text-gray-500 mt-0.5"><bdi>{qt.buyer_addr1}</bdi></p>}
                {qt.buyer_addr2 && <p className="text-gray-500"><bdi>{qt.buyer_addr2}</bdi></p>}
                {town(
                  qt.buyer_city,
                  qt.buyer_state,
                  qt.buyer_pincode,
                  Boolean(qt.buyer_addr1 || qt.buyer_addr2 || qt.buyer_city || qt.buyer_state || qt.buyer_pincode)
                )}
                {gst && qt.buyer_gstin && <p className="text-gray-500 mt-0.5">GSTIN: {qt.buyer_gstin}</p>}
                {!gst && qt.buyer_gstin && <p className="text-gray-500 mt-0.5">{text.t('page.taxId', { id: qt.buyer_gstin })}</p>}
                {qt.buyer_phone && <p className="text-gray-500 mt-0.5">{text.t('page.phone', { phone: ltrText(String(qt.buyer_phone), text.locale) })}</p>}
                {qt.buyer_email && <p className="text-gray-500 mt-0.5">{qt.buyer_email}</p>}
              </div>
            )}
          </div>

          {/* Items table */}
          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="w-full text-sm min-w-[560px]">
              <thead>
                <tr className="bg-[#1a3a4a] text-white">
                  <th className="text-start px-4 py-3 font-medium w-8">#</th>
                  <th className="text-start px-4 py-3 font-medium">{text.t('page.description')}</th>
                  {gst && <th className="text-end px-4 py-3 font-medium">HSN</th>}
                  <th className="text-end px-4 py-3 font-medium">{text.t('page.qty')}</th>
                  <th className="text-end px-4 py-3 font-medium">{text.t('page.rate')}</th>
                  {items.some(i => Number(i.discount_pct) > 0) && (
                    <th className="text-end px-4 py-3 font-medium">{text.t('page.discPct')}</th>
                  )}
                  {gst && <th className="text-end px-4 py-3 font-medium">GST%</th>}
                  <th className="text-end px-4 py-3 font-medium">{text.t('page.amount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {items.map((item: any, i: number) => (
                  <tr key={i} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-gray-400 text-xs">{i + 1}</td>
                    <td className="px-4 py-3 text-gray-800 font-medium leading-snug">{item.description}</td>
                    {gst && <td className="px-4 py-3 text-end text-gray-500 text-xs">{item.hsn_code || '—'}</td>}
                    <td className="px-4 py-3 text-end text-gray-600">
                      {qty(item.quantity)} {unitIn(item.unit, units)}
                    </td>
                    <td className="px-4 py-3 text-end text-gray-600">{money(soldUnitRate(item.rate, item.sold_unit_factor))}</td>
                    {items.some(i => Number(i.discount_pct) > 0) && (
                      <td className="px-4 py-3 text-end text-gray-500">
                        {Number(item.discount_pct) > 0 ? (units ? paperPercent(Number(item.discount_pct), 2, numbers) : `${Number(item.discount_pct)}%`) : '—'}
                      </td>
                    )}
                    {gst && <td className="px-4 py-3 text-end text-gray-500">{Number(item.gst_rate)}%</td>}
                    <td className="px-4 py-3 text-end text-gray-800 font-semibold">{money(item.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="flex justify-end">
            <div className="w-64 text-sm divide-y divide-gray-100 border border-gray-200 rounded-lg overflow-hidden">
              <div className="flex justify-between px-4 py-2.5 bg-gray-50">
                <span className="text-gray-500">{text.t('page.subtotal')}</span>
                {/* Saved after the discounts; with their row below it is the sum before them. */}
                <span className="text-gray-700 font-medium">{money(subtotal + totalDiscount)}</span>
              </div>
              {totalDiscount > 0 && (
                <div className="flex justify-between px-4 py-2 text-green-600">
                  <span>{text.t('page.discount')}</span>
                  <span>−{money(totalDiscount)}</span>
                </div>
              )}
              {hasGst && igst > 0 && (
                <div className="flex justify-between px-4 py-2 text-gray-500">
                  <span>IGST</span>
                  <span>{money(igst)}</span>
                </div>
              )}
              {hasGst && !igst && (
                <>
                  <div className="flex justify-between px-4 py-2 text-gray-500">
                    <span>CGST</span>
                    <span>{money(cgst)}</span>
                  </div>
                  <div className="flex justify-between px-4 py-2 text-gray-500">
                    <span>SGST</span>
                    <span>{money(sgst)}</span>
                  </div>
                </>
              )}
              {tax && !tax.included && <TaxLines tax={tax} net={net} text={text} money={money} />}
              <div className="flex justify-between px-4 py-3 bg-[#1a3a4a] text-white font-bold">
                <span>{text.t('page.total')}</span>
                <span>{money(total)}</span>
              </div>
              {tax?.included && <TaxLines tax={tax} net={net} text={text} money={money} />}
            </div>
          </div>

          {/* Notes */}
          {qt.notes && (
            <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg text-sm text-gray-700">
              <p className="font-semibold text-gray-600 mb-1">{text.t('page.notes')}</p>
              <p className="whitespace-pre-line">{qt.notes}</p>
            </div>
          )}

          {/* Bank details; outside India only with an account number */}
          {(india ? settings.bank_account || settings.bank_name : settings.bank_account) && (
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
            {text.t('page.footerQuotation', { contact: settings.business_email || tradeName })}
          </div>
        </div>
      </div>
    </div>
  )
}
