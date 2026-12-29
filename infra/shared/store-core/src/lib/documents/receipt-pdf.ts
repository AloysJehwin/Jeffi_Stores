import 'server-only'
import { paperTax } from '@jeffi/gst'
import { DATE_FORMAT, formatDate, taxLineName } from '@jeffi/i18n'
import { fmtQty } from '@/lib/shared/number-display'
import { INDIA_REGION } from '@/lib/region/store-region'
import { addressLine, amountFormat, chargesGst, companyBehind, documentDay, fittedSize, numberLocale, priceText, quantityFormat, unitIn, type DocumentRegion } from '@/lib/documents/doc-region'
import { docText, documentLocale, type LocaleFields } from '@jeffi/i18n/documents'
import { applyScriptFonts, drawableLocale, scriptFonts, scriptsIn } from '@jeffi/i18n/pdf-fonts'
const PDFDocument = eval('require')('pdfkit')

export interface ReceiptBusinessSettings {
  legalName: string
  tradeName: string
  address: string
  phone: string
  gstin: string
  /** The seller's VAT or other tax number: printed outside Indian GST. */
  taxId?: string
  /** The store's country, currency, zone and tax regime; India's when unset. */
  region?: DocumentRegion
}

export interface ReceiptItem {
  product_name: string
  quantity: number
  unit_price: number
  discount_amount?: number
  total_price: number
  taxable_amount: number
  cgst_amount: number
  sgst_amount: number
  igst_amount: number
  gst_rate: number
  buy_unit?: string | null
  /** HSN or SAC code, printed with the line's rate when the receipt holds more than one GST rate. */
  hsn_code?: string | null
}

export interface ReceiptOrder extends LocaleFields {
  invoice_number: string
  invoice_date: string
  payment_mode: string
  customer_name?: string
  notes?: string
  taxable_amount: number
  cgst_amount: number
  sgst_amount: number
  igst_amount: number
  is_igst: boolean
  total_amount: number
  /** ISO 4217 code of every amount; the store's currency when unset. */
  currency?: string | null
  /** The sale's own columns: the tax of a store abroad that charges one. */
  tax_lines?: unknown
  prices_include_tax?: boolean | null
}

function toWords(n: number): string {
  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ]
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

  function convert(num: number): string {
    if (num === 0) return ''
    if (num < 20) return ones[num] + ' '
    if (num < 100) return tens[Math.floor(num / 10)] + (num % 10 ? ' ' + ones[num % 10] : '') + ' '
    if (num < 1000) return ones[Math.floor(num / 100)] + ' Hundred ' + convert(num % 100)
    if (num < 100000) return convert(Math.floor(num / 1000)) + 'Thousand ' + convert(num % 1000)
    if (num < 10000000) return convert(Math.floor(num / 100000)) + 'Lakh ' + convert(num % 100000)
    return convert(Math.floor(num / 10000000)) + 'Crore ' + convert(num % 10000000)
  }

  const hundredths = Math.round(n * 100)
  const rupees = Math.floor(hundredths / 100)
  const paise = hundredths % 100
  let result = (convert(rupees).trim() || 'Zero') + ' Rupees'
  if (paise > 0) result += ' and ' + convert(paise).trim() + ' Paise'
  return result + ' Only'
}

// i18n-keys: documents.receipt.mode.*
const MODE_KEYS: Record<string, string> = { card: 'card', upi: 'upi', upi_qr: 'upiQr' }

/** A counter sale's payment kind in the paper's words; any other method as it was stored. */
export function receiptPaymentWord(mode: string, t: (key: string) => string): string {
  const m = mode.toLowerCase()
  return m === 'cash' ? t('receipt.cash') : MODE_KEYS[m] ? t(`receipt.mode.${MODE_KEYS[m]}`) : mode
}

export async function generateReceiptPDF(
  order: ReceiptOrder,
  items: ReceiptItem[],
  business: ReceiptBusinessSettings
): Promise<Buffer> {
  // Outside Indian GST: no GSTIN or tax rows; amount in words only in rupees.
  const region = business.region ?? INDIA_REGION
  const gst = chargesGst(region)
  const tax = gst ? null : paperTax(order)
  const currency = order.currency || region.currency
  const inr = currency === INDIA_REGION.currency
  // The sale's moment shows the day it fell on in the store's zone.
  const saleDay = documentDay(order.invoice_date, region.timeZone)
  const company = companyBehind(business, region.country)
  const W = 226
  const MARGIN = 10
  const CW = W - MARGIN * 2
  const LINE_H = 9
  const FS = 7
  const FS_SM = 6.5
  // Rate and amount hold a figure of ten lakhs with its paise on one line.
  const colW = { item: CW - 118, qty: 30, rate: 42, amt: 46 }
  const wanted = documentLocale(order)
  const fonts = await scriptFonts(scriptsIn(wanted, [order, items, business]))
  // Without its script's font the receipt goes in English: readable, where the language would print blank.
  const text = await docText(drawableLocale(wanted, fonts, { mirrored: true }))
  const { t, local } = text
  // Amounts, units and the country in the receipt's language, as on the invoice; English and Indian ones as they were.
  const numbers = numberLocale(text.locale, region.country)
  const units = numbers === 'en' ? null : text.units
  const address = addressLine(business.address, region.country, numbers)
  const fmtAmt = amountFormat(currency, numbers)
  // The PDF font has no ₹.
  const money = priceText(currency, 'Rs. ', numbers)
  const quantity = quantityFormat(currency, numbers)
  const qtyText = (n: number) => (units ? quantity(Number(n)) : fmtQty(n))
  // MRP is India's printed price; elsewhere a discounted line shows its price before the discount.
  const discountLine = (price: string, discount: string) =>
    region.country === INDIA_REGION.country ? t('receipt.mrpDiscount', { mrp: price, discount }) : t('receipt.priceDiscount', { price, discount })
  // Indian scripts stand about this much taller than Latin at the same size.
  const tall = local ? 1.7 : 1

  function measureHeight(lines: Array<{ text: string; fs?: number; bold?: boolean; gap?: number }>): number {
    let h = 0
    for (const l of lines) h += (l.fs ?? FS) + (l.gap ?? 1)
    return h
  }

  const headerLines = [
    { text: business.tradeName || business.legalName, fs: 10, bold: true, gap: 2 },
    ...(company ? [{ text: company, fs: 7, gap: 1 }] : []),
    { text: address, fs: 7, gap: 1 },
    ...(business.phone ? [{ text: `Ph: ${business.phone}`, fs: 7, gap: 1 }] : []),
    ...(gst && business.gstin ? [{ text: `GSTIN: ${business.gstin}`, fs: 7, gap: 1 }] : []),
    ...(!gst && business.taxId ? [{ text: business.taxId, fs: 7, gap: 1 }] : []),
  ]

  const metaLines = [
    { text: '', fs: 9, bold: true, gap: 2 },
    { text: '', gap: 1 },
    { text: '', gap: 1 },
    { text: '', gap: 1 },
    ...(order.customer_name && order.customer_name.toLowerCase() !== 'walk-in customer' ? [{ text: '', gap: 1 }] : []),
  ]

  // Measure each item's WRAPPED name height (long names wrap to multiple lines) so estH is an
  // upper bound. A flat per-item budget under-estimates and lets PDFKit auto-paginate mid-draw
  // (the page has a fixed height until the correction at the end), exploding a long receipt into
  // hundreds of pages. Uses the same font/size/width as the item loop.
  const nameMeasureDoc = new PDFDocument({
    size: [W, 1000],
    margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
    autoFirstPage: true,
  })
  applyScriptFonts(nameMeasureDoc, fonts, text.locale)
  nameMeasureDoc.font('Helvetica').fontSize(FS)
  // More than one GST rate: each line says its rate, and its HSN code, under its name, as a tax invoice's lines do.
  const lineRates = gst && new Set(items.map(it => Number(it.gst_rate) || 0)).size > 1
  const rateH = lineRates ? FS_SM * tall + 1 : 0
  let itemsH = 0
  for (const it of items) {
    const nameH = nameMeasureDoc.heightOfString(it.product_name || '', { width: colW.item })
    const discH = (it.discount_amount ?? 0) > 0 ? FS_SM + 1 : 0
    itemsH += nameH + discH + rateH + 2
  }
  nameMeasureDoc.end()
  const summaryLines =
    1 +
    (order.is_igst
      ? order.igst_amount > 0
        ? 1
        : 0
      : (order.cgst_amount > 0 ? 1 : 0) + (order.sgst_amount > 0 ? 1 : 0)) +
    (tax ? tax.lines.length : 0) +
    1
  const notesH = order.notes ? FS_SM + 6 : 0
  const footerH = 7 + 6 + 2

  const estH =
    measureHeight(headerLines) +
    8 +
    9 +
    2 +
    measureHeight(metaLines) +
    6 +
    LINE_H +
    4 +
    itemsH +
    4 +
    summaryLines * LINE_H +
    8 +
    FS_SM +
    6 +
    notesH +
    20 +
    footerH +
    MARGIN * 2

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      // The page is trimmed at the end, so over-estimating is safe where under-estimating paginates.
      size: [W, Math.max(100, local || fonts.length ? estH * 2 + 120 : estH)],
      margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
      autoFirstPage: true,
      bufferPages: true,
    })

    applyScriptFonts(doc, fonts, text.locale)
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const x = MARGIN
    let y = MARGIN

    function draw(str: string, opts: Record<string, unknown> = {}, fs = FS, isBold = false) {
      doc
        .font(isBold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(fs)
        .text(str, x, y, { width: CW, lineGap: 0, ...opts })
      if (!isBold) doc.font('Helvetica')
      y = doc.y
    }

    function ruler(dashed = false, gap = 2) {
      y += gap
      if (dashed) {
        doc
          .moveTo(x, y)
          .lineTo(x + CW, y)
          .lineWidth(0.3)
          .dash(2, { space: 1 })
          .stroke('#000')
          .undash()
      } else {
        doc
          .moveTo(x, y)
          .lineTo(x + CW, y)
          .lineWidth(0.5)
          .stroke('#000')
      }
      // A point more below: the next line's letters reach up to its top.
      y += gap + 1.5
    }

    doc.font('Helvetica')

    draw(business.tradeName || business.legalName, { align: 'center' }, 10, true)
    y += 1
    if (company) draw(company, { align: 'center' }, 7)
    draw(address, { align: 'center' }, 7)
    if (business.phone) draw(`${t('receipt.phone')}: ${business.phone}`, { align: 'center' }, 7)
    if (gst && business.gstin) draw(`GSTIN: ${business.gstin}`, { align: 'center' }, 7)
    if (!gst && business.taxId) draw(`${t('tally.taxId')}: ${business.taxId}`, { align: 'center' }, 7)

    ruler(false, 3)
    draw(t('receipt.title'), { align: 'center' }, 9, true)
    y += 2

    const labelW = 58
    const valX = x + labelW

    function metaRow(label: string, val: string) {
      const ry = y
      doc.font('Helvetica').fontSize(FS).text(label, x, ry, { width: labelW, lineGap: 0 })
      doc
        .font('Helvetica')
        .fontSize(FS)
        .text(val, valX, ry, { width: CW - labelW, lineGap: 0 })
      y = Math.max(doc.y, ry + FS + 1) + 1
    }

    metaRow(t('receipt.number'), order.invoice_number)
    metaRow(t('receipt.date'), text.date(saleDay, () => formatDate(saleDay, 'en', DATE_FORMAT, region.timeZone)))
    metaRow(t('receipt.payment'), receiptPaymentWord(order.payment_mode || 'Cash', t))
    if (order.customer_name && order.customer_name.toLowerCase() !== 'walk-in customer') {
      metaRow(t('receipt.customer'), order.customer_name)
    }

    ruler(true, 2)

    const col = { item: x, qty: x + colW.item, rate: x + CW - colW.amt - colW.rate, amt: x + CW - colW.amt }

    doc.font('Helvetica-Bold').fontSize(FS)
    doc.text(t('receipt.item'), col.item, y, { width: colW.item, lineGap: 0 })
    doc.text(t('receipt.qty'), col.qty, y, { width: colW.qty, align: 'right', lineGap: 0 })
    doc.text(t('receipt.rate'), col.rate, y, { width: colW.rate, align: 'right', lineGap: 0 })
    doc.text(t('receipt.amount'), col.amt, y, { width: colW.amt, align: 'right', lineGap: 0 })
    doc.font('Helvetica')
    y += FS * tall + 2

    ruler(true, 1)

    for (const item of items) {
      const ry = y
      doc.font('Helvetica').fontSize(FS)
      const hasDiscount = (item.discount_amount ?? 0) > 0
      const mrpTotal = hasDiscount ? item.unit_price * item.quantity : 0
      const nameH = doc.heightOfString(item.product_name, { width: colW.item })
      const discH = hasDiscount ? FS_SM * tall + 1 : 0
      const qtyStr = item.buy_unit ? `${qtyText(item.quantity)} ${unitIn(item.buy_unit, units)}` : qtyText(item.quantity)
      doc.text(item.product_name, col.item, ry, { width: colW.item, lineGap: 0 })
      if (hasDiscount) {
        doc
          .font('Helvetica')
          .fontSize(FS_SM)
          .text(discountLine(money(mrpTotal), `-${money(item.discount_amount!)}`), col.item, ry + nameH, {
            width: CW,
            lineGap: 0,
          })
        doc.font('Helvetica').fontSize(FS)
      }
      if (lineRates) {
        const rate = String(Number(item.gst_rate) || 0)
        doc
          .font('Helvetica')
          .fontSize(FS_SM)
          .text(item.hsn_code ? t('receipt.lineGstHsn', { rate, hsn: item.hsn_code }) : t('receipt.lineGst', { rate }), col.item, ry + nameH + discH, {
            width: CW,
            lineGap: 0,
          })
        doc.font('Helvetica').fontSize(FS)
      }
      const ny = ry + Math.max(0, (nameH - FS) / 2)
      // Another language's word may be longer than the column.
      if (units) doc.fontSize(fittedSize(doc, qtyStr, colW.qty, FS))
      doc.text(qtyStr, col.qty, ny, { width: colW.qty, align: 'right', lineGap: 0 })
      doc.fontSize(FS)
      doc.text(fmtAmt(item.unit_price), col.rate, ny, { width: colW.rate, align: 'right', lineGap: 0 })
      doc.text(fmtAmt(item.total_price), col.amt, ny, { width: colW.amt, align: 'right', lineGap: 0 })
      y = ry + nameH + discH + rateH + 2
    }

    ruler(true, 1)

    function sumRow(label: string, val: string, bold = false) {
      const ry = y
      const fs = bold ? 7.5 : FS
      const font = bold ? 'Helvetica-Bold' : 'Helvetica'
      doc
        .font(font)
        .fontSize(fs)
        .text(label, x, ry, { width: CW - 80, lineGap: 0 })
      doc
        .font(font)
        .fontSize(fs)
        .text(val, x + CW - 80, ry, { width: 80, align: 'right', lineGap: 0 })
      doc.font('Helvetica')
      y = ry + fs * tall + 2
    }

    // Without GST there is no taxable value or tax to show: the total is the price.
    if (gst) {
      sumRow(t('receipt.taxableAmount'), fmtAmt(order.taxable_amount))
      if (order.is_igst && order.igst_amount > 0) {
        sumRow('IGST', fmtAmt(order.igst_amount))
      } else {
        if (order.cgst_amount > 0) sumRow('CGST', fmtAmt(order.cgst_amount))
        if (order.sgst_amount > 0) sumRow('SGST', fmtAmt(order.sgst_amount))
      }
    }

    if (tax && !tax.included) for (const l of tax.lines) sumRow(taxLineName(l, text.locale), fmtAmt(l.amount))

    ruler(false, 1)
    sumRow(t('receipt.total'), money(order.total_amount), true)
    ruler(false, 1)
    if (tax?.included) for (const l of tax.lines) sumRow(t('paperTax.including', { tax: taxLineName(l, text.locale) }), fmtAmt(l.amount))

    y += 2
    // Amount in words is for rupees only.
    if (inr) {
      doc
        .font('Helvetica')
        .fontSize(FS_SM)
        // The words themselves stay in English: they are part of the record.
        .text(t('receipt.amountInWords', { words: toWords(order.total_amount) }), x, y, { width: CW, lineGap: 0 })
      y = doc.y + 3
    }

    if (order.notes) {
      doc.font('Helvetica').fontSize(FS_SM).text(t('receipt.notes', { notes: order.notes }), x, y, { width: CW, lineGap: 0 })
      y = doc.y + 3
    }

    ruler(true, 2)

    doc
      .font('Helvetica')
      .fontSize(7)
      .text(t('receipt.thanks'), x, y, { width: CW, align: 'center', lineGap: 0 })
    y = doc.y + 1
    doc
      .font('Helvetica')
      .fontSize(FS_SM)
      .text(t('receipt.computerGenerated'), x, y, { width: CW, align: 'center', lineGap: 0 })
    y = doc.y

    const full = doc.page.height
    doc.page.height = y + MARGIN + 2
    // The box was fixed when the page began: cut the over-estimate off its foot.
    if (local || fonts.length) Object.assign(doc.page.dictionary.data, { MediaBox: [0, full - doc.page.height, W, full] })
    doc.flushPages()
    doc.end()
  })
}
