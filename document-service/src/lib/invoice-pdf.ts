import { EXPORT_ENDORSEMENT, paperTax } from '@jeffi/gst'
import { INDIA_REGION, taxLineName } from '@jeffi/i18n'
import { numberToWords } from './format'
import { localityLine } from './address-lines'
import { accountWord, amountFormat, chargesGst, columnDay, companyBehind, countryName, documentDay, fittedSize, numberLocale, paperMoney, paperPercent, paperUnit, quantityFormat, tallyDate, withCountry, type DocumentRegion } from './doc-region'
import { docText, documentLocale, type DocText, type LocaleFields } from './doc-text'
import { applyScriptFonts, drawableLocale, scriptFonts, scriptsIn } from './doc-fonts'
import { invoicePoweredBy } from './powered-by'
import { soldUnitRate } from './quotation-line'
import { exportAmounts, exportParticulars, exportValue, type InvoiceExport } from './export-invoice'
import { TAX_ROW_H, drawTaxTable, lineRateLabels, taxTable } from './tax-table'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'

/** The store's WhatsApp number as wa.me digits, else null. An Indian store's bare 10-digit number is Indian; elsewhere
 * the number needs its country code. */
export function whatsappDigitsOf(raw?: string | null, india = true): string | null {
  const t = String(raw ?? '').trim()
  let d = (t.match(/wa\.me\/\+?(\d+)/i)?.[1] ?? t).replace(/\D/g, '')
  if (india && !t.startsWith('+') && d.length === 11 && d.startsWith('0')) d = d.slice(1)
  if (india && !t.startsWith('+') && d.length === 10) d = `91${d}`
  return d.length >= 11 && d.length <= 15 ? d : null
}

/** "Chat on WhatsApp : +919876543210", or null without a usable number. */
export function whatsappLine(raw?: string | null, india = true): string | null {
  const d = whatsappDigitsOf(raw, india)
  return d ? `Chat on WhatsApp : +${d}` : null
}

export interface InvoiceBusinessSettings {
  gstin: string
  legalName: string
  tradeName: string
  address: string
  state: string
  stateCode: string
  phone: string
  email: string
  bankName: string
  bankAccount: string
  bankIfsc: string
  bankBranch: string
  /** Payout account holder; falls back to the legal name. */
  holderName?: string
  /** Seal / signature image printed in the Authorised Signatory box. */
  sealUrl?: string
  /** Jurisdiction line; the state when unset. */
  city?: string
  /** The store's WhatsApp number (site_settings business_whatsapp): a "Chat on WhatsApp" line. */
  whatsapp?: string
  /** The seller's VAT or other tax number: printed outside Indian GST. */
  taxId?: string
  /** The store's country, currency, zone and tax regime; India's when unset. */
  region?: DocumentRegion
}

async function fetchImage(url: string | undefined): Promise<Buffer | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) })
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null
  } catch {
    return null
  }
}

export interface InvoiceOrderItem {
  product_name: string
  hsn_code: string | null
  gst_rate: number
  quantity: number
  unit_price: number
  total_price: number
  discount_amount?: number
  mrp?: number | null
  sold_unit_factor?: number | null
  taxable_amount: number
  cgst_amount: number
  sgst_amount: number
  igst_amount: number
  buy_mode?: string
  buy_unit?: string | null
  /** Digital line: a service (SAC in hsn_code), never shipped. */
  is_digital?: boolean
  /** A service / warranty line: no business discount share. */
  is_addon?: boolean
}

export interface InvoiceOrder extends LocaleFields {
  order_number: string
  invoice_number: string
  invoice_date: string
  /** The order was changed after the invoice was made: the paper shows it as it is now and says when. */
  corrected_at?: string | null
  customer_name: string
  subtotal: number
  tax_amount: number
  total_amount: number
  discount_amount: number
  business_discount_amount?: number
  shipping_amount: number
  cod_fee_amount?: number
  taxable_amount: number
  cgst_amount: number
  sgst_amount: number
  igst_amount: number
  is_igst: boolean
  buyer_gstin: string | null
  /** With a buyer billed apart, the paper's one place of supply (placeOfSupplyOf), printed only in the block it was taken
   *  from (placeOfSupplyBlock); unset, each block prints its own state. */
  place_of_supply?: string
  place_of_supply_block?: 'buyer' | 'consignee'
  /** An Indian store's sale abroad. */
  exported?: InvoiceExport | null
  order_date?: string
  payment_mode?: string
  /** India: the documents key naming how it was paid or is to be paid (invoiceDispatch), printed over payment_mode. */
  payment_terms_key?: string
  tracking_number?: string
  shipped_at?: string
  shipping_method?: string
  destination?: string
  irn?: string | null
  irn_ack_no?: string | null
  irn_ack_dt?: string | null
  signed_qr_code?: string | null
  payment_link_url?: string | null
  eway_bill_no?: string | null
  payment_transaction_id?: string | null
  estimated_delivery_date?: string | null
  /** ISO 4217 code of every amount; the store's currency when unset. */
  currency?: string | null
  /** The order's own columns: the tax of a store abroad that charges one. */
  tax_lines?: unknown
  prices_include_tax?: boolean | null
}

export interface InvoiceBuyerAddress {
  full_name: string
  address_line1: string
  address_line2: string | null
  city: string
  state: string
  postal_code: string
  phone: string
  /** ISO 3166 code; the store's country when unset. */
  country_code?: string | null
  /** The company a business buyer orders for, printed above the name (outside India). */
  company?: string | null
}

function getStateCode(stateName: string): string {
  const map: Record<string, string> = {
    'jammu and kashmir': '01',
    'himachal pradesh': '02',
    punjab: '03',
    chandigarh: '04',
    uttarakhand: '05',
    haryana: '06',
    delhi: '07',
    rajasthan: '08',
    'uttar pradesh': '09',
    bihar: '10',
    sikkim: '11',
    'arunachal pradesh': '12',
    nagaland: '13',
    manipur: '14',
    mizoram: '15',
    tripura: '16',
    meghalaya: '17',
    assam: '18',
    'west bengal': '19',
    jharkhand: '20',
    odisha: '21',
    chhattisgarh: '22',
    'madhya pradesh': '23',
    gujarat: '24',
    'daman and diu': '25',
    'dadra and nagar haveli': '26',
    maharashtra: '27',
    'andhra pradesh': '28',
    karnataka: '29',
    goa: '30',
    lakshadweep: '31',
    kerala: '32',
    'tamil nadu': '33',
    puducherry: '34',
    'andaman and nicobar': '35',
    telangana: '36',
    'andhra pradesh (new)': '37',
    ladakh: '38',
  }
  return map[stateName.toLowerCase().trim()] || ''
}

function drawRect(doc: any, x: number, y: number, w: number, h: number) {
  doc.rect(x, y, w, h).stroke()
}

function drawHLine(doc: any, x1: number, x2: number, y: number) {
  doc.moveTo(x1, y).lineTo(x2, y).stroke()
}

function drawVLine(doc: any, x: number, y1: number, y2: number) {
  doc.moveTo(x, y1).lineTo(x, y2).stroke()
}

/** English lines its colons up with padding; other scripts have their own widths. */
const field = (text: DocText, label: string, pad: string, value: string) =>
  `${label}${text.local ? ' ' : pad}: ${value}`

// Outside Indian GST the block has no GSTIN, state code or place of supply; an address abroad ends with its country.
function renderAddressBlock(
  doc: any,
  text: DocText,
  label: string,
  addr: InvoiceBuyerAddress,
  buyerGstin: string | null,
  LM: number,
  pw: number,
  startY: number,
  gst = true,
  home: string = INDIA_REGION.country,
  place: string | null = ''
): number {
  let y = startY
  doc
    .font('Helvetica')
    .fontSize(6)
    .text(label, LM + 3, y + 2, { width: pw - 6 })
  y += 10
  doc.font('Helvetica-Bold').fontSize(7)
  const country = addr.country_code || home
  const town =
    country === INDIA_REGION.country
      ? [addr.city, `${addr.state} - ${addr.postal_code}, India`]
      : [localityLine(country, addr.city, addr.state, addr.postal_code), countryName(country, numberLocale(text.locale, home))]
  const fullAddr = [addr.company, addr.full_name, addr.address_line1, addr.address_line2, ...town]
    .filter(Boolean)
    .join('\n')
  doc.text(fullAddr, LM + 3, y, { width: pw * 0.55 - 6 })
  y += doc.heightOfString(fullAddr, { width: pw * 0.55 - 6 }) + 2

  if (!gst) {
    doc.font('Helvetica').fontSize(7)
    // The column holds a buyer's GSTIN in India and their tax ID elsewhere.
    if (buyerGstin && home !== INDIA_REGION.country) {
      doc.text(field(text, text.t('tally.taxId'), '            ', buyerGstin), LM + 3, y, { width: pw * 0.55 - 6 })
      y += text.local ? 11 : 9
    }
    if (addr.phone) {
      doc.text(field(text, text.t('tally.phone'), '            ', addr.phone), LM + 3, y, { width: pw * 0.55 - 6 })
      y += text.local ? 11 : 9
    }
    y += 2
    drawRect(doc, LM, startY, pw, y - startY)
    return y
  }

  const stateCode = getStateCode(addr.state)
  if (buyerGstin) {
    doc
      .font('Helvetica')
      .fontSize(7)
      .text(field(text, 'GSTIN/UIN', '      ', buyerGstin), LM + 3, y, { width: pw * 0.55 - 6 })
    y += 9
    const pan = buyerGstin.substring(2, 12)
    doc.text(field(text, text.t('tally.panNo'), '       ', pan), LM + 3, y, { width: pw * 0.55 - 6 })
    y += text.local ? 11 : 9
  }
  doc.font('Helvetica').fontSize(7)
  const code = stateCode ? `, ${text.t('tally.code')} : ${stateCode}` : ''
  doc.text(field(text, text.t('tally.stateName'), '      ', `${addr.state}${code}`), LM + 3, y, {
    width: pw * 0.55 - 6,
  })
  y += text.local ? 11 : 9
  if (addr.phone) {
    doc.text(field(text, text.t('tally.phone'), '            ', addr.phone), LM + 3, y, { width: pw * 0.55 - 6 })
    y += text.local ? 11 : 9
  }
  // Its own state, the paper's one place of supply, or none (null) where the other block names it.
  if (place !== null) {
    doc.text(field(text, text.both('tally.placeOfSupply'), '  ', place || addr.state), LM + 3, y, { width: pw * 0.55 - 6 })
    y += text.local ? 11 : 9
  }
  y += 2
  drawRect(doc, LM, startY, pw, y - startY)
  return y
}

async function buildQRBuffer(data: string, size: number): Promise<Buffer | null> {
  try {
    return await QRCode.toBuffer(data, { type: 'png', width: size, margin: 1 })
  } catch {
    return null
  }
}

export async function generateInvoicePDF(
  order: InvoiceOrder,
  items: InvoiceOrderItem[],
  business: InvoiceBusinessSettings,
  buyerAddress: InvoiceBuyerAddress,
  billingAddress?: InvoiceBuyerAddress,
  isCancelled?: boolean,
  voidLabel?: string,
  taxFree?: boolean
): Promise<Buffer> {
  const nicQRBuf = order.signed_qr_code ? await buildQRBuffer(order.signed_qr_code, 80) : null
  const payQRBuf = order.payment_link_url ? await buildQRBuffer(order.payment_link_url, 80) : null
  const sealBuf = await fetchImage(business.sealUrl)
  const allDigital = items.length > 0 && items.every(i => i.is_digital)
  const wanted = documentLocale(order)
  const fonts = await scriptFonts(scriptsIn(wanted, [order, items, business, buyerAddress, billingAddress]))
  // Without its script's font the document's own words stay English: readable, where they would print blank.
  const text = await docText(drawableLocale(wanted, fonts, { mirrored: true }))
  const { t, both, local } = text
  const region = business.region ?? INDIA_REGION
  // A moment shows the day it fell on in the store's zone; a DATE column its own day.
  const shown = (d: string) => text.date(d, () => tallyDate(d))
  const date = (value: string) => shown(documentDay(value, region.timeZone))
  const day = (value: string) => shown(columnDay(value))
  const gst = chargesGst(region)
  // Outside GST, as on a Bill of Supply, a line's net value is its amount and no tax summary prints.
  // An export without tax is no exempt sale: it has a tax invoice.
  if (order.exported) taxFree = false
  const plain = taxFree || !gst
  const tax = gst ? null : paperTax(order)
  const currency = order.currency || region.currency
  const inr = currency === INDIA_REGION.currency
  const numbers = numberLocale(text.locale, region.country)
  const fmt = amountFormat(currency, numbers)
  // Quantities keep their form on English and Indian papers; in another language they take its decimal mark (1,500 kg).
  const qtyIn = numbers === 'en' ? null : quantityFormat(currency, numbers)
  const india = region.country === INDIA_REGION.country
  const units = numbers === 'en' ? null : text.units
  // Indian scripts stand taller than Latin: rows that stack lines get more room.
  const line = local ? 11 : 9
  // "Made with Jeffi Commerce": null when the store hides it or the lookup fails or is slow.
  const poweredBy = await invoicePoweredBy(wanted, text.locale)

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 28 })
    applyScriptFonts(doc, fonts, text.locale)
    const chunks: Buffer[] = []

    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const LM = 28
    const pw = 595.28 - 56
    const R = LM + pw
    const F = 'Helvetica'
    const FB = 'Helvetica-Bold'
    const FI = 'Helvetica-Oblique'
    const FBI = 'Helvetica-BoldOblique'

    let y = 28

    doc
      .font(FB)
      .fontSize(12)
      .text(!gst ? t('view.type.invoice') : taxFree ? both('type.billOfSupply') : both('type.invoice'), LM, y, { width: pw, align: 'center' })
    y += local ? 20 : 16

    const topY = y
    const sellerW = pw * 0.55
    const metaW = pw - sellerW
    const metaX = LM + sellerW
    const metaHalfW = metaW / 2

    const sellerX = LM + 3
    let sy = topY + 3
    doc
      .font(FB)
      .fontSize(9)
      .text(business.tradeName.toUpperCase(), sellerX, sy, { width: sellerW - 6 })
    sy += 11
    doc.font(F).fontSize(7)
    const company = companyBehind(business, region.country)
    if (company) {
      doc.text(company, sellerX, sy, { width: sellerW - 6 })
      sy += doc.heightOfString(company, { width: sellerW - 6 }) + 1
    }
    const addressLines = withCountry(business.address.split(',').map(s => s.trim()), region.country, numbers)
    const addrText = addressLines.join(',\n')
    doc.text(addrText, sellerX, sy, { width: sellerW - 6 })
    sy += doc.heightOfString(addrText, { width: sellerW - 6 }) + 2
    if (gst) {
      doc.text(`GSTIN/UIN: ${business.gstin}`, sellerX, sy, { width: sellerW - 6 })
      sy += 9
      doc.text(`${t('tally.stateName')} : ${business.state}, ${t('tally.code')} : ${business.stateCode}`, sellerX, sy, { width: sellerW - 6 })
      sy += line
    } else if (business.taxId) {
      doc.text(`${t('tally.taxId')} : ${business.taxId}`, sellerX, sy, { width: sellerW - 6 })
      sy += line
    }
    if (business.phone || business.email) {
      if (business.phone) {
        doc.text(`${t('tally.contact')} : ${business.phone}`, sellerX, sy, { width: sellerW - 6 })
        sy += line
      }
    }
    if (business.email) {
      doc.text(`${t('tally.email')} : ${business.email}`, sellerX, sy, { width: sellerW - 6 })
      sy += line
    }
    const digits = whatsappDigitsOf(business.whatsapp, india)
    if (digits) {
      const wa = local ? `${t('tally.whatsapp')} : +${digits}` : whatsappLine(business.whatsapp, india)!
      doc.text(wa, sellerX, sy, { width: sellerW - 6, link: `https://wa.me/${digits}` })
      sy += line
    }

    const metaRowH = local ? 21 : 18
    const valueDy = local ? 11 : 9
    const metaRows = [
      {
        left: t('tally.invoiceNo'),
        leftVal: order.invoice_number,
        right: t('tally.dated'),
        rightVal: date(order.invoice_date),
        note: order.corrected_at ? t('correction.correctedOn', { date: date(order.corrected_at) }) : '',
      },
      {
        left: t('tally.deliveryNote'),
        leftVal: order.payment_transaction_id || order.tracking_number || '',
        right: t('tally.paymentTerms'),
        rightVal: !india
          ? order.payment_mode || ''
          : order.payment_terms_key ? t(order.payment_terms_key)
          : local && (!order.payment_mode || order.payment_mode === 'Online Payment') ? t('tally.onlinePayment') : order.payment_mode || 'Online Payment',
      },
      { left: t('tally.referenceNoDate'), leftVal: '', right: t('tally.otherReferences'), rightVal: '' },
      {
        left: t('tally.buyerOrderNo'),
        leftVal: order.order_number,
        right: t('tally.dated'),
        rightVal: order.order_date ? date(order.order_date) : '',
      },
      {
        left: t('tally.dispatchDocNo'),
        leftVal: order.tracking_number || '',
        right: t('tally.deliveryNoteDate'),
        rightVal: order.shipped_at ? date(order.shipped_at) : '',
      },
      {
        left: t('tally.dispatchedThrough'),
        leftVal: order.shipping_method || '',
        right: t('tally.destination'),
        rightVal: order.destination || '',
      },
    ]

    let my = topY
    for (const row of metaRows) {
      // A corrected invoice says so under its date, in a taller row.
      const noteDy = local ? 10 : 8
      const rowH = row.note ? metaRowH + noteDy : metaRowH
      drawRect(doc, metaX, my, metaHalfW, rowH)
      drawRect(doc, metaX + metaHalfW, my, metaHalfW, rowH)
      doc.font(F).fontSize(6)
      doc.text(row.left, metaX + 2, my + 2, { width: metaHalfW - 4 })
      doc.text(row.right, metaX + metaHalfW + 2, my + 2, { width: metaHalfW - 4 })
      doc.font(FB).fontSize(7)
      if (row.leftVal) doc.text(row.leftVal, metaX + 2, my + valueDy, { width: metaHalfW - 4 })
      if (row.rightVal) doc.text(row.rightVal, metaX + metaHalfW + 2, my + valueDy, { width: metaHalfW - 4 })
      if (row.note) doc.font(F).fontSize(6).text(row.note, metaX + metaHalfW + 2, my + valueDy + noteDy, { width: metaHalfW - 4 })
      my += rowH
    }

    drawRect(doc, metaX, my, metaW, metaRowH)
    doc
      .font(F)
      .fontSize(6)
      .text(t('tally.termsOfDelivery'), metaX + 2, my + 2, { width: metaW - 4 })
    if (order.estimated_delivery_date && !allDigital) {
      doc
        .font(FB)
        .fontSize(7)
        .text(t('tally.expectedDelivery', { date: day(order.estimated_delivery_date) }), metaX + 2, my + valueDy, {
          width: metaW - 4,
        })
    }
    my += metaRowH

    const sellerEndY = Math.max(sy + 4, my)
    drawRect(doc, LM, topY, sellerW, sellerEndY - topY)
    y = sellerEndY

    if (order.irn) {
      const irnRowH = 13
      drawRect(doc, LM, y, pw, irnRowH)
      doc
        .font(F)
        .fontSize(6)
        .text('IRN :', LM + 3, y + 3, { continued: true })
      doc.font(FB).fontSize(6).text(` ${order.irn}`, { continued: false })
      if (order.irn_ack_no) {
        doc
          .font(F)
          .fontSize(6)
          .text(`Ack No: ${order.irn_ack_no}`, LM + pw * 0.55, y + 3, { width: pw * 0.28 })
      }
      if (order.irn_ack_dt) {
        doc
          .font(F)
          .fontSize(6)
          .text(`Ack Date: ${date(order.irn_ack_dt)}`, LM + pw * 0.83, y + 3, { width: pw * 0.17 })
      }
      y += irnRowH
    }

    if (order.eway_bill_no) {
      const ewbRowH = 12
      drawRect(doc, LM, y, pw, ewbRowH)
      doc
        .font(F)
        .fontSize(6)
        .text(`${both('tally.ewayBillNo')} :`, LM + 3, y + 3, { continued: true })
      doc.font(FB).fontSize(6).text(` ${order.eway_bill_no}`)
      y += ewbRowH
    }

    if (order.exported) {
      const box = y
      const width = pw - 6
      const words = EXPORT_ENDORSEMENT[order.exported.type]
      doc.font(FB).fontSize(7).text(words, LM + 3, y + 3, { width, align: 'center' })
      y += 5 + doc.heightOfString(words, { width })
      const value = exportValue(order.exported, text, currency)
      const particulars = `${exportParticulars(order.exported, text, shown).join('   |   ')}${value ? `\n${value}` : ''}`
      doc.font(F).fontSize(7).text(particulars, LM + 3, y, { width, align: 'center' })
      y += 3 + doc.heightOfString(particulars, { width })
      drawRect(doc, LM, box, pw, y - box)
    }
    // Abroad the blocks have no GSTIN, state code or place of supply of their own.
    const homeGst = gst && !order.exported

    // A buyer billed apart: one place of supply, in the block it was taken from (a digital order's only block).
    const placeIn = (block: 'consignee' | 'buyer') =>
      !order.place_of_supply ? '' : block === (allDigital ? 'buyer' : order.place_of_supply_block || 'consignee') ? order.place_of_supply : null

    // An all-digital order is never shipped, so it has no consignee — only the bill-to party.
    if (!allDigital) {
      y = renderAddressBlock(doc, text, t('tally.consignee'), buyerAddress, order.buyer_gstin, LM, pw, y, homeGst, region.country, placeIn('consignee'))
    }

    const billAddr = billingAddress || buyerAddress
    y = renderAddressBlock(doc, text, t('tally.buyer'), billAddr, order.buyer_gstin, LM, pw, y, homeGst, region.country, placeIn('buyer'))

    const pageH = 841.89
    const bottomMargin = 28
    const pageBottom = pageH - bottomMargin

    // HSN and the GST rate are GST's columns: outside it the description takes their width.
    const gstCols = [
      { label: 'HSN/SAC', w: 52, align: 'center' as const },
      { label: t('tally.col.gstRate'), w: 36, align: 'center' as const },
    ]
    const itemCols = [
      { label: t('tally.col.slNo'), w: 22, align: 'center' as const },
      { label: t('tally.col.description'), w: gst ? 192 : 280, align: 'left' as const },
      ...(gst ? gstCols : []),
      { label: t('tally.col.quantity'), w: 52, align: 'center' as const },
      // tally.rate also heads India's tax-rate columns: elsewhere the price column takes the unit-price word.
      { label: gst ? t('tally.col.rateInclTax') : t(india ? 'tally.rate' : 'page.rate'), w: 62, align: 'right' as const },
      { label: t('tally.col.per'), w: 30, align: 'center' as const },
      { label: t('tally.col.discPct'), w: 38, align: 'center' as const },
      { label: t('tally.col.amount'), w: 62, align: 'right' as const },
    ]

    const rawTotal = itemCols.reduce((s, c) => s + c.w, 0)
    const colScale = pw / rawTotal
    itemCols.forEach(c => {
      c.w = Math.round(c.w * colScale)
    })
    const drift = pw - itemCols.reduce((s, c) => s + c.w, 0)
    itemCols[itemCols.length - 1].w += drift

    const headerH = local ? 27 : 22
    const rowH = 14
    const amountColW = itemCols[itemCols.length - 1].w
    const amountColX = R - amountColW
    const descLabelX = LM + itemCols[0].w + 8

    const summaryRowsHeight = rowH + (order.is_igst ? rowH : rowH * 2) + 22

    let tableTop = y

    function drawTableHeader() {
      let cx = LM
      doc.font(FB).fontSize(6.5)
      for (const col of itemCols) {
        drawRect(doc, cx, y, col.w, headerH)
        doc.text(col.label, cx + 2, y + 3, { width: col.w - 4, align: col.align })
        cx += col.w
      }
      y += headerH
    }

    function closeTableSegment() {
      drawRect(doc, LM, tableTop, pw, y - tableTop)
      let cx = LM
      for (let i = 0; i < itemCols.length - 1; i++) {
        cx += itemCols[i].w
        drawVLine(doc, cx, tableTop, y)
      }
    }

    function checkPageBreak(neededHeight: number) {
      if (y + neededHeight > pageBottom) {
        closeTableSegment()
        doc
          .font(FI)
          .fontSize(6)
          .text(t('tally.continued'), LM, y + 2, { width: pw, align: 'center' })
        doc.addPage()
        y = LM
        tableTop = y
        drawTableHeader()
      }
    }

    drawTableHeader()

    const bizDiscount = order.business_discount_amount || 0
    const itemsSubtotal = items.reduce((s, it) => s + it.total_price, 0)
    const goodsSubtotal = items.reduce((s, it) => s + (it.is_addon ? 0 : it.total_price), 0)
    const rateLabels = lineRateLabels(tax, items.map(it => it.gst_rate), text.locale)
    const sums = order.exported ? exportAmounts(order, items) : null
    const deliveryCharge = sums ? Math.max(sums.rest, 0) : order.shipping_amount || 0
    const discount = sums ? Math.max(-sums.rest, 0) : order.discount_amount || 0

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      const isMeasured = item.buy_mode === 'weight' || item.buy_mode === 'length'
      // A line with no unit of its own (a paid service): India's NOS, elsewhere the word goods carry.
      const unitLabel = paperUnit(item.buy_unit, india, units)
      const qtyLabel = isMeasured
        ? `${qtyIn ? qtyIn(Number(item.quantity), 3) : Number(item.quantity).toFixed(3)} ${unitLabel}`
        : `${qtyIn ? qtyIn(Number(item.quantity)) : parseFloat(String(item.quantity))} ${unitLabel}`
      const perLabel = unitLabel

      // Prorate order-level business discount to this line by its share of subtotal
      const itemBizDiscount = !item.is_addon && goodsSubtotal > 0 ? bizDiscount * (item.total_price / goodsSubtotal) : 0
      const netSellingTotal = item.total_price - itemBizDiscount

      // MRP is stored per piece; the row names the unit sold, a pack included.
      const mrp = item.mrp != null && item.mrp > 0 ? soldUnitRate(item.mrp, item.sold_unit_factor) : 0
      let discPct = 0
      if (mrp > 0 && item.quantity > 0) {
        const mrpTotal = mrp * item.quantity
        discPct = mrpTotal > netSellingTotal ? ((mrpTotal - netSellingTotal) / mrpTotal) * 100 : 0
      } else {
        const totalDisc = (item.discount_amount || 0) + itemBizDiscount
        const grossTotal = netSellingTotal + totalDisc
        discPct = grossTotal > 0 && totalDisc > 0 ? (totalDisc / grossTotal) * 100 : 0
      }
      const discLabel = discPct >= 0.01 ? paperPercent(discPct, 2, numbers) : ''

      // Rate (Incl. of Tax) = MRP when available, else unit_price
      const rateInclTax = mrp > 0 ? mrp : item.unit_price

      // Amount column: for a tax invoice this is the ex-GST taxable value; for a
      // tax-free Bill of Supply the whole net line value is the amount (there is
      // no separate taxable split), so use the net selling total.
      const lineAmount = plain ? netSellingTotal : (sums?.lines[i] ?? item.taxable_amount)

      const rateLabel = rateLabels[i]
      const rowData = [
        String(i + 1),
        `${item.is_digital ? t('tally.digital', { name: item.product_name }) : item.product_name}${rateLabel ? ` (${rateLabel})` : ''}`,
        ...(gst ? [item.hsn_code || '', `${item.gst_rate} %`] : []),
        qtyLabel,
        fmt(rateInclTax),
        perLabel,
        discLabel,
        fmt(lineAmount),
      ]

      const descColW = itemCols[1].w - 4
      doc.font(FB).fontSize(7)
      const descH = doc.heightOfString(rateLabel ? rowData[1] : item.product_name, { width: descColW })
      const thisRowH = Math.max(rowH, descH + 4)

      const isLastItem = i === items.length - 1
      const spaceNeeded = isLastItem ? thisRowH + summaryRowsHeight : thisRowH
      checkPageBreak(spaceNeeded)

      let cx = LM
      for (let j = 0; j < itemCols.length; j++) {
        const col = itemCols[j]
        if (j === 1 || j === 9) doc.font(FB).fontSize(7)
        else doc.font(F).fontSize(7)
        doc.text(rowData[j], cx + 2, y + 2, { width: col.w - 4, align: col.align })
        cx += col.w
      }
      y += thisRowH
    }

    checkPageBreak(rowH)
    drawHLine(doc, LM, R, y)
    doc.font(F).fontSize(7)
    // Tax-free (Bill of Supply): the summary "taxable value" is the net line
    // total (there is no GST split), not the persisted taxable_amount (which is 0).
    const summaryTaxable = plain ? itemsSubtotal - bizDiscount : (sums?.own ?? order.taxable_amount)
    doc.text(fmt(summaryTaxable), amountColX + 2, y + 2, { width: amountColW - 4, align: 'right' })
    y += rowH

    if (!plain && order.is_igst) {
      checkPageBreak(rowH)
      drawHLine(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(8)
        .text('IGST', descLabelX, y + 2, { width: itemCols[1].w - 12 })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt(order.igst_amount), amountColX + 2, y + 2, { width: amountColW - 4, align: 'right' })
      y += rowH
    } else if (!plain) {
      checkPageBreak(rowH)
      drawHLine(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(8)
        .text('CGST', descLabelX, y + 2, { width: itemCols[1].w - 12 })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt(order.cgst_amount), amountColX + 2, y + 2, { width: amountColW - 4, align: 'right' })
      y += rowH

      checkPageBreak(rowH)
      drawHLine(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(8)
        .text('SGST', descLabelX, y + 2, { width: itemCols[1].w - 12 })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt(order.sgst_amount), amountColX + 2, y + 2, { width: amountColW - 4, align: 'right' })
      y += rowH
    }

    // Without GST the lines and the taxable value are already net of the business discount: no row takes it off again.
    const bizDiscountRow = plain ? 0 : order.business_discount_amount || 0
    const codFee = order.cod_fee_amount || 0
    const roundOff =
      order.total_amount -
      (summaryTaxable +
        order.cgst_amount +
        order.sgst_amount +
        order.igst_amount +
        (tax?.added ?? 0) +
        deliveryCharge +
        codFee -
        discount -
        bizDiscountRow)
    if (discount > 0) {
      checkPageBreak(rowH)
      drawHLine(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(8)
        .text(t('tally.discount'), descLabelX, y + 2, { width: itemCols[1].w - 12 })
      doc
        .font(F)
        .fontSize(7)
        .text(`-${fmt(discount)}`, amountColX + 2, y + 2, { width: amountColW - 4, align: 'right' })
      y += rowH
    }
    if (bizDiscountRow > 0) {
      checkPageBreak(rowH)
      drawHLine(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(8)
        .text(t('tally.businessDiscount'), descLabelX, y + 2, { width: itemCols[1].w - 12 })
      doc
        .font(F)
        .fontSize(7)
        .text(`-${fmt(order.business_discount_amount!)}`, amountColX + 2, y + 2, {
          width: amountColW - 4,
          align: 'right',
        })
      y += rowH
    }

    if (deliveryCharge > 0) {
      checkPageBreak(rowH)
      drawHLine(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(8)
        .text(t('tally.deliveryCharges'), descLabelX, y + 2, { width: itemCols[1].w - 12 })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt(deliveryCharge), amountColX + 2, y + 2, { width: amountColW - 4, align: 'right' })
      y += rowH
    }

    if (codFee > 0) {
      checkPageBreak(rowH)
      drawHLine(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(8)
        .text(t('tally.codFee'), descLabelX, y + 2, { width: itemCols[1].w - 12 })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt(codFee), amountColX + 2, y + 2, { width: amountColW - 4, align: 'right' })
      y += rowH
    }

    for (const l of tax && !tax.included ? tax.lines : []) {
      checkPageBreak(rowH)
      drawHLine(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(8)
        .text(taxLineName(l, text.locale), descLabelX, y + 2, { width: itemCols[1].w - 12 })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt(l.amount), amountColX + 2, y + 2, { width: amountColW - 4, align: 'right' })
      y += rowH
    }

    if (Math.abs(roundOff) >= 0.01) {
      checkPageBreak(rowH)
      drawHLine(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(8)
        .text(t('tally.roundOff'), descLabelX, y + 2, { width: itemCols[1].w - 12 })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt(roundOff), amountColX + 2, y + 2, { width: amountColW - 4, align: 'right' })
      y += rowH
    }

    checkPageBreak(26)
    const totalRowY = y
    drawHLine(doc, LM, R, y)
    y += 3
    // A longer word than Total ("Gesamtsumme") takes the description column's room rather than breaking.
    doc.font(FB).fontSize(7)
    const totalLabelW = Math.max(40, Math.min(doc.widthOfString(t('tally.total')), itemCols[1].w - 4))
    doc.text(t('tally.total'), LM + itemCols[0].w + 2, y + 3, { width: totalLabelW, align: 'right' })
    const totalStr = fmt(order.total_amount)
    // Check if "Rs. X" fits on one line; if not, draw Rs. + amount stacked. Other currencies go by their code.
    doc.font(FB).fontSize(9)
    const mark = inr ? 'Rs.' : currency
    const combinedW = doc.widthOfString(`${mark} ${totalStr}`)
    if (numbers !== 'en' && !inr) {
      // In the paper's language the figure carries its sign (12.345.678,90 €): one line, a little smaller when long.
      const shown = paperMoney(currency, mark, numbers)(order.total_amount)
      doc
        .fontSize(fittedSize(doc, shown, amountColW - 6, 9))
        .text(shown, amountColX + 2, y + 2, { width: amountColW - 4, align: 'right', lineBreak: false })
      y += 22
    } else if (combinedW <= amountColW - 6) {
      doc.text(`${mark} ${totalStr}`, amountColX + 2, y + 2, { width: amountColW - 4, align: 'right' })
      y += 22
    } else {
      doc.text(mark, amountColX + 2, y + 1, { width: amountColW - 4, align: 'right' })
      doc.text(totalStr, amountColX + 2, y + 10, { width: amountColW - 4, align: 'right' })
      y += 24
    }

    drawRect(doc, LM, tableTop, pw, y - tableTop)
    let gridCx = LM
    for (let i = 0; i < itemCols.length - 1; i++) {
      gridCx += itemCols[i].w
      drawVLine(doc, gridCx, tableTop, totalRowY)
    }
    drawVLine(doc, amountColX, tableTop, y)

    function ensureSpace(needed: number) {
      if (y + needed > pageBottom) {
        doc.addPage()
        y = LM
      }
    }

    // Amount in words is for rupees only.
    if (inr) {
      ensureSpace(26)
      const wordsY = y
      doc
        .font(F)
        .fontSize(7)
        .text(t('tally.amountInWords'), LM + 3, y + 2)
      doc
        .font(F)
        .fontSize(7)
        .text('E. & O.E', R - 50, y + 2, { width: 48, align: 'right' })
      y += local ? 13 : 11
      // Amount in words stays in English: it is part of the legal record.
      doc
        .font(FB)
        .fontSize(8)
        .text(`INR ${numberToWords(order.total_amount)} Only`, LM + 3, y)
      y += 13
      drawRect(doc, LM, wordsY, pw, y - wordsY)
    }

    if (tax) {
      const rows = taxTable(tax, text, fmt)
      ensureSpace(rows.length * TAX_ROW_H)
      y = drawTaxTable(doc, rows, LM, y, pw, [F, FB])
    }

    // HSN / tax-summary table — omitted entirely for a tax-free Bill of Supply and outside GST.
    if (!plain) {
      // A row per code and rate, as on the quotation: goods without a code, or one code at two rates, share no rate.
      const hsnMap = new Map<
        string,
        { hsn: string; taxable: number; rate: number; cgst: number; sgst: number; igst: number; totalTax: number }
      >()
      for (const item of items) {
        const hsn = item.hsn_code || 'N/A'
        const key = `${hsn}__${item.gst_rate}`
        const ex = hsnMap.get(key) || { hsn, taxable: 0, rate: item.gst_rate, cgst: 0, sgst: 0, igst: 0, totalTax: 0 }
        ex.taxable += item.taxable_amount
        ex.cgst += item.cgst_amount
        ex.sgst += item.sgst_amount
        ex.igst += item.igst_amount
        ex.totalTax += item.cgst_amount + item.sgst_amount + item.igst_amount
        hsnMap.set(key, ex)
      }

      ensureSpace(48 + 12 * hsnMap.size)
      let cx = LM
      const hsnY = y

      const hsnCols = order.is_igst
        ? [
            { label: 'HSN/SAC', w: 160, align: 'left' as const },
            { label: t('tally.taxableValue'), w: 90, align: 'right' as const },
            {
              label: 'IGST',
              w: 0,
              align: 'center' as const,
              sub: true,
              subCols: [
                { label: t('tally.rate'), w: 50, align: 'center' as const },
                { label: t('tally.col.amount'), w: 80, align: 'right' as const },
              ],
            },
            { label: t('tally.totalTaxAmount'), w: 80, align: 'right' as const },
          ]
        : [
            { label: 'HSN/SAC', w: 130, align: 'left' as const },
            { label: t('tally.taxableValue'), w: 80, align: 'right' as const },
            {
              label: 'CGST',
              w: 0,
              align: 'center' as const,
              sub: true,
              subCols: [
                { label: t('tally.rate'), w: 40, align: 'center' as const },
                { label: t('tally.col.amount'), w: 60, align: 'right' as const },
              ],
            },
            {
              label: 'SGST',
              w: 0,
              align: 'center' as const,
              sub: true,
              subCols: [
                { label: t('tally.rate'), w: 40, align: 'center' as const },
                { label: t('tally.col.amount'), w: 60, align: 'right' as const },
              ],
            },
            { label: t('tally.totalTaxAmount'), w: 70, align: 'right' as const },
          ]

      type FlatCol = { label: string; w: number; align: 'left' | 'right' | 'center' }
      const flatCols: FlatCol[] = []
      for (const col of hsnCols) {
        if ((col as any).sub && (col as any).subCols) {
          for (const sc of (col as any).subCols) flatCols.push(sc)
        } else {
          flatCols.push({ label: col.label, w: col.w, align: col.align })
        }
      }
      const hsnRawTotal = flatCols.reduce((s, c) => s + c.w, 0)
      const hsnSc = pw / hsnRawTotal
      flatCols.forEach(c => {
        c.w = Math.round(c.w * hsnSc)
      })
      flatCols[flatCols.length - 1].w += pw - flatCols.reduce((s, c) => s + c.w, 0)

      const hsnHeaderH1 = local ? 14 : 12
      const hsnHeaderH2 = local ? 14 : 12
      cx = LM
      doc.font(FB).fontSize(6.5)

      let flatIdx = 0
      for (const col of hsnCols) {
        if ((col as any).sub && (col as any).subCols) {
          let actualSubW = 0
          for (const _sc of (col as any).subCols) {
            actualSubW += flatCols[flatIdx].w
            flatIdx++
          }
          drawRect(doc, cx, y, actualSubW, hsnHeaderH1)
          doc.text(col.label, cx + 2, y + 3, { width: actualSubW - 4, align: 'center' })
          cx += actualSubW
        } else {
          drawRect(doc, cx, y, flatCols[flatIdx].w, hsnHeaderH1 + hsnHeaderH2)
          doc.text(col.label, cx + 2, y + 3, { width: flatCols[flatIdx].w - 4, align: col.align })
          cx += flatCols[flatIdx].w
          flatIdx++
        }
      }
      y += hsnHeaderH1

      cx = LM
      flatIdx = 0
      for (const col of hsnCols) {
        if ((col as any).sub && (col as any).subCols) {
          for (const sc of (col as any).subCols) {
            drawRect(doc, cx, y, flatCols[flatIdx].w, hsnHeaderH2)
            doc
              .font(FB)
              .fontSize(6.5)
              .text(sc.label, cx + 2, y + 3, { width: flatCols[flatIdx].w - 4, align: sc.align })
            cx += flatCols[flatIdx].w
            flatIdx++
          }
        } else {
          cx += flatCols[flatIdx].w
          flatIdx++
        }
      }
      y += hsnHeaderH2

      let hsnTotalTaxable = 0
      let hsnTotalTax = 0
      doc.font(F).fontSize(7)
      for (const vals of hsnMap.values()) {
        cx = LM
        hsnTotalTaxable += vals.taxable
        hsnTotalTax += vals.totalTax

        let rowData: string[]
        if (order.is_igst) {
          rowData = [vals.hsn, fmt(vals.taxable), `${vals.rate}%`, fmt(vals.igst), fmt(vals.totalTax)]
        } else {
          rowData = [
            vals.hsn,
            fmt(vals.taxable),
            `${vals.rate / 2}%`,
            fmt(vals.cgst),
            `${vals.rate / 2}%`,
            fmt(vals.sgst),
            fmt(vals.totalTax),
          ]
        }

        for (let j = 0; j < flatCols.length; j++) {
          doc.text(rowData[j] || '', cx + 2, y + 2, { width: flatCols[j].w - 4, align: flatCols[j].align })
          cx += flatCols[j].w
        }
        y += 12
      }

      drawHLine(doc, LM, R, y)
      y += 1
      cx = LM
      doc.font(FB).fontSize(7)

      doc.text(t('tally.total'), cx + 2, y + 2, { width: flatCols[0].w - 4, align: 'right' })
      cx += flatCols[0].w
      doc.text(fmt(hsnTotalTaxable), cx + 2, y + 2, { width: flatCols[1].w - 4, align: 'right' })
      cx += flatCols[1].w

      if (order.is_igst) {
        cx += flatCols[2].w
        doc.text(fmt(order.igst_amount), cx + 2 - flatCols[3].w, y + 2, { width: flatCols[3].w - 4, align: 'right' })
        cx = LM + flatCols.reduce((s, c) => s + c.w, 0) - flatCols[flatCols.length - 1].w
      } else {
        cx += flatCols[2].w
        doc.text(fmt(order.cgst_amount), cx + 2, y + 2, { width: flatCols[3].w - 4, align: 'right' })
        cx += flatCols[3].w + flatCols[4].w
        doc.text(fmt(order.sgst_amount), cx + 2, y + 2, { width: flatCols[5].w - 4, align: 'right' })
        cx += flatCols[5].w
      }
      const lastColX = R - flatCols[flatCols.length - 1].w
      doc.text(fmt(hsnTotalTax), lastColX + 2, y + 2, { width: flatCols[flatCols.length - 1].w - 4, align: 'right' })
      y += 14

      drawRect(doc, LM, hsnY, pw, y - hsnY)

      if (inr) {
        const taxWordsY = y
        const totalTaxAmount = order.is_igst ? order.igst_amount : order.cgst_amount + order.sgst_amount
        doc.font(F).fontSize(7)
        doc.text(t('tally.taxInWords'), LM + 3, y + 3, { continued: true })
        doc.font(FB).fontSize(7)
        doc.text(`  INR ${numberToWords(totalTaxAmount)} Only`)
        y += 14
        drawRect(doc, LM, taxWordsY, pw, y - taxWordsY)
      }
    } // end if (!plain) — HSN/tax-summary table

    ensureSpace(110)
    const bottomY = y
    const bottomH = 70
    const declW = pw * 0.48
    const bankW = pw - declW
    // No bank block without an account (the declaration takes the row) and no lone '&'; abroad the code is a BIC.
    const showBank = Boolean(business.bankAccount)
    const declTextW = (showBank ? declW : pw) - 6
    const branchCode = [business.bankBranch, business.bankIfsc].filter(Boolean).join(' & ')

    doc
      .font(FB)
      .fontSize(7)
      .text(t('tally.declaration'), LM + 3, y + 3, { width: declTextW })
    y += local ? 13 : 10
    doc.font(F).fontSize(6.5)
    doc.text(t('tally.declarationText'), LM + 3, y, { width: declTextW })

    const bankX = LM + declW
    let by = bottomY + 3
    doc.font(F).fontSize(7)
    if (showBank) doc.text(t('tally.bankDetails'), bankX + 2, by, { width: bankW - 4 })
    by += local ? 12 : 10
    const bankLabelW = 90
    const bankValX = bankX + bankLabelW + 10
    const bankValW = bankW - bankLabelW - 14
    const bankDetails = !showBank ? [] : [
      { label: india ? t('tally.accountHolder') : t('page.holder'), value: (business.holderName || business.legalName || business.tradeName).toUpperCase() },
      { label: t('tally.bankName'), value: business.bankName.toUpperCase() },
      { label: india ? t('tally.accountNo') : accountWord(business.bankAccount, t), value: business.bankAccount },
      { label: india ? t('tally.branchIfsc') : business.bankBranch ? t('tally.branchBic') : 'BIC', value: branchCode },
    ]
    for (const bd of bankDetails) {
      doc
        .font(F)
        .fontSize(6.5)
        .text(`${bd.label}  :`, bankX + 2, by, { width: bankLabelW })
      doc.font(FB).fontSize(6.5).text(bd.value, bankValX, by, { width: bankValW })
      by += line
    }

    y = bottomY + bottomH

    drawRect(doc, LM, bottomY, showBank ? declW : pw, bottomH)
    if (showBank) drawRect(doc, bankX, bottomY, bankW, bottomH)

    const sigY = y
    const sigH = 30
    drawRect(doc, LM, sigY, declW, sigH)
    drawRect(doc, LM + declW, sigY, bankW, sigH)

    doc
      .font(F)
      .fontSize(7)
      .text(t('tally.customerSeal'), LM + 3, sigY + 3)
    doc
      .font(FB)
      .fontSize(7)
      .text(t('tally.forName', { name: business.tradeName.toUpperCase() }), LM + declW + 2, sigY + 3, { width: bankW - 4, align: 'right' })
    if (sealBuf) {
      try {
        doc.image(sealBuf, LM + declW + 4, sigY + 2, { fit: [sigH - 4, sigH - 4] })
      } catch {}
    }
    doc
      .font(F)
      .fontSize(7)
      .text(both('tally.signatory'), LM + declW + 2, sigY + sigH - 12, { width: bankW - 4, align: 'right' })

    y = sigY + sigH + 8

    const jurisdiction = (business.city || business.state || '').trim().toUpperCase()
    if (jurisdiction) {
      doc.font(F).fontSize(7).text(both('tally.jurisdiction', { place: jurisdiction }), LM, y, { width: pw, align: 'center' })
      y += local ? 13 : 10
    }
    doc.font(F).fontSize(6.5).text(t('tally.computerInvoice'), LM, y, { width: pw, align: 'center' })
    y += local ? 12 : 10

    if (nicQRBuf || payQRBuf) {
      ensureSpace(105)
      const qrSectionY = y
      const qrSize = 80
      const labelH = 10
      const qrBlockH = qrSize + labelH + 8
      drawRect(doc, LM, qrSectionY, pw, qrBlockH)

      let qrX = LM + 6
      if (nicQRBuf) {
        doc
          .font(F)
          .fontSize(6)
          .text(t('tally.scanVerify'), qrX, qrSectionY + 3, { width: qrSize, align: 'center' })
        doc.image(nicQRBuf, qrX, qrSectionY + labelH, { width: qrSize, height: qrSize })
        qrX += qrSize + 10
      }
      if (payQRBuf) {
        doc
          .font(F)
          .fontSize(6)
          .text(t('tally.payNow'), qrX, qrSectionY + 3, { width: qrSize, align: 'center' })
        doc.image(payQRBuf, qrX, qrSectionY + labelH, { width: qrSize, height: qrSize })
      }

      y = qrSectionY + qrBlockH + 4
    }

    if (poweredBy) {
      ensureSpace(14)
      doc
        .font(F)
        .fontSize(6.5)
        .fillColor('#6b7280')
        .text(poweredBy.label, LM, y + 2, { width: pw, align: 'center', link: poweredBy.href, underline: false })
      doc.fillColor('#000000')
      y += local ? 14 : 12
    }

    if (isCancelled) {
      const pageW = 595.28
      const pageH = 841.89
      const cx = pageW / 2
      const cy = pageH / 2
      const label = voidLabel ?? 'CANCELLED'
      doc.save()
      doc.translate(cx, cy)
      doc.rotate(-45)
      doc.strokeColor('#cc0000').lineWidth(3).rect(-200, -36, 400, 72).stroke()
      doc.font('Helvetica-Bold').fontSize(local ? 40 : 52).fillColor('#cc0000').fillOpacity(0.18)
      doc.text(label, -200, local ? -32 : -24, { width: 400, align: 'center', lineBreak: false })
      if (local) {
        // The English word stays; the reader's language goes under it.
        const own = t(label === 'RETURNED' ? 'status.returned' : 'status.cancelled')
        doc.fontSize(20).text(own, -200, 8, { width: 400, align: 'center', lineBreak: false })
      }
      doc.restore()
    }

    doc.end()
  })
}
