import path from 'path'
import { paperTax } from '@jeffi/gst'
import { INDIA_REGION, numberTagFor, taxLineName } from '@jeffi/i18n'
import { localityLine } from './address-lines'
import { numberToWords } from './format'
import { accountWord, amountFormat, chargesGst, columnDay, companyBehind, fittedSize, numberLocale, paperMoney, paperPercent, roundStoreMoney, tallyDate, unitIn, withCountry, type DocumentRegion } from './doc-region'
import { tenantLogoBuffer } from './store-logo'
import PDFDocument from 'pdfkit'
import { whatsappDigitsOf, whatsappLine } from './invoice-pdf'
import { docText, documentLocale, type LocaleFields } from './doc-text'
import { applyScriptFonts, drawableLocale, scriptFonts, scriptsIn } from './doc-fonts'
import { TAX_ROW_H, drawTaxTable, taxTable } from './tax-table'

export interface QuotationBusiness {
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
  /** Printed where the store typed one. */
  holderName?: string
  city?: string
  /** The store's WhatsApp number: a "Chat on WhatsApp" line. */
  whatsapp?: string
  /** The seller's VAT or other tax number: printed outside Indian GST. */
  taxId?: string
  /** The store's country, currency, zone and tax regime; India's when unset. */
  region?: DocumentRegion
}

export interface QuotationItem {
  description: string
  hsn_code: string | null
  gst_rate: number
  quantity: number
  unit: string
  rate: number
  discount_pct: number
  amount: number
}

export interface QuotationData extends LocaleFields {
  quote_number: string
  quote_date: string
  consignee_name: string
  consignee_addr1: string
  consignee_addr2: string | null
  consignee_city: string
  consignee_state: string
  consignee_pincode?: string | null
  consignee_phone?: string | null
  consignee_gstin: string | null
  buyer_same: boolean
  buyer_name: string
  buyer_addr1: string
  buyer_addr2: string | null
  buyer_city: string
  buyer_state: string
  buyer_pincode?: string | null
  buyer_phone?: string | null
  buyer_gstin: string | null
  notes: string | null
  // Stored monetary totals from the quotations row — preferred over recomputation so the
  // PDF matches the saved quotation exactly. Optional: legacy rows may lack them (fall back).
  subtotal?: number | string | null
  cgst_amount?: number | string | null
  sgst_amount?: number | string | null
  /** An inter-state quotation's tax, all of it IGST (quotationParties). */
  igst_amount?: number | string | null
  total_amount?: number | string | null
  /** ISO 4217 code of every amount; the store's currency when unset. */
  currency?: string | null
  /** The quotation's own columns: the tax of a store abroad that charges one. */
  tax_lines?: unknown
  prices_include_tax?: boolean | null
}

// Quantities group as the document's amounts do (INR 1,00,000; EUR 100,000).
function fmtQty(n: number, tag: string): string {
  if (Number.isInteger(n)) return n.toLocaleString(tag)
  return n.toLocaleString(tag, { minimumFractionDigits: 3, maximumFractionDigits: 3 })
}

function getStateCode(state: string): string {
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
  return map[state.toLowerCase().trim()] || ''
}

function hline(doc: any, x1: number, x2: number, y: number) {
  doc.moveTo(x1, y).lineTo(x2, y).stroke()
}
function vline(doc: any, x: number, y1: number, y2: number) {
  doc.moveTo(x, y1).lineTo(x, y2).stroke()
}
function rect(doc: any, x: number, y: number, w: number, h: number) {
  doc.rect(x, y, w, h).stroke()
}

export async function generateQuotationPDF(
  data: QuotationData,
  items: QuotationItem[],
  business: QuotationBusiness
): Promise<Buffer> {
  const logoBuf = await tenantLogoBuffer()
  const wanted = documentLocale(data)
  const fonts = await scriptFonts(scriptsIn(wanted, [data, items, business]))
  // Without its script's font the document's own words stay English: readable, where they would print blank.
  const text = await docText(drawableLocale(wanted, fonts, { mirrored: true }))
  const { t, both, local } = text
  // Outside Indian GST: no GSTIN, state codes, HSN or CGST/SGST; amount in words only in rupees.
  const region = business.region ?? INDIA_REGION
  const gst = chargesGst(region)
  const tax = gst ? null : paperTax(data)
  const currency = data.currency || region.currency
  const inr = currency === INDIA_REGION.currency
  const numbers = numberLocale(text.locale, region.country)
  const units = numbers === 'en' ? null : text.units
  const fmt2 = amountFormat(currency, numbers)
  const qtyTag = numberTagFor(currency, numbers)
  const india = region.country === INDIA_REGION.country
  // quote_date is a DATE column: its own day, the same in every zone.
  const quoteDay = columnDay(data.quote_date)
  return new Promise((resolve, reject) => {
    const fontsDir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..', 'fonts')
    const F = path.join(fontsDir, 'NotoSans-Regular.ttf')
    const FB = path.join(fontsDir, 'NotoSans-Bold.ttf')
    const FI = path.join(fontsDir, 'NotoSans-Italic.ttf')
    const FBI = path.join(fontsDir, 'NotoSans-BoldItalic.ttf')

    const doc = new PDFDocument({ size: 'A4', margin: 28 })
    applyScriptFonts(doc, fonts, text.locale)
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const LM = 28,
      RM = 28
    const pageW = 595.28,
      pageH = 841.89
    const pw = pageW - LM - RM
    const R = LM + pw
    const pageBottom = pageH - RM

    let y = LM

    doc.font(FB).fontSize(14).text(t('type.quotation'), LM, y, { width: pw, align: 'center' })
    y += local ? 24 : 20

    const topY = y
    const leftW = Math.round(pw * 0.55)
    const metaX = LM + leftW
    const metaW = pw - leftW
    const metaRowH = 26
    const hw = Math.round(metaW / 2)
    const hw2 = metaW - hw

    const logoSz = 38
    if (logoBuf) {
      try {
        doc.image(logoBuf, LM + 3, topY + 4, { width: logoSz, height: logoSz })
      } catch {}
    }

    const bizX = LM + 3 + logoSz + 6
    const bizW = leftW - logoSz - 16
    let sy = topY + 4
    doc.font(FB).fontSize(10).text(business.tradeName.toUpperCase(), bizX, sy, { width: bizW })
    sy += 14
    const company = companyBehind(business, region.country)
    if (company) {
      doc.font(F).fontSize(7.5).text(company, bizX, sy, { width: bizW })
      sy += doc.heightOfString(company, { width: bizW }) + 1
    }
    const addrParts = withCountry(
      business.address
        .split(',')
        .map((s: string) => s.trim())
        .filter(Boolean),
      region.country,
      numbers
    )
    const addrLines: string[] = []
    let cur = ''
    for (const part of addrParts) {
      const candidate = cur ? cur + ', ' + part : part
      if (doc.font(F).fontSize(7.5).widthOfString(candidate) > bizW - 2 && cur) {
        addrLines.push(cur)
        cur = part
      } else {
        cur = candidate
      }
    }
    if (cur) addrLines.push(cur)
    for (const line of addrLines) {
      doc.font(F).fontSize(7.5).text(line, bizX, sy, { width: bizW })
      sy += 10
    }
    if (gst) {
      doc.font(F).fontSize(7.5).text(`GSTIN/UIN: ${business.gstin}`, bizX, sy, { width: bizW })
      sy += 10
      doc
        .font(F)
        .fontSize(7.5)
        .text(`${t('tally.stateName')} : ${business.state}, ${t('tally.code')} : ${business.stateCode}`, bizX, sy, { width: bizW })
      sy += local ? 12 : 10
    } else if (business.taxId) {
      doc.font(F).fontSize(7.5).text(`${t('tally.taxId')} : ${business.taxId}`, bizX, sy, { width: bizW })
      sy += local ? 12 : 10
    }
    if (business.email) {
      doc.font(F).fontSize(7.5).text(`${t('tally.email')} : ${business.email}`, bizX, sy, { width: bizW })
      sy += 10
    }
    const digits = whatsappDigitsOf(business.whatsapp, india)
    if (digits) {
      const wa = local ? `${t('tally.whatsapp')} : +${digits}` : whatsappLine(business.whatsapp, india)!
      doc.font(F).fontSize(7.5).text(wa, bizX, sy, { width: bizW, link: `https://wa.me/${digits}` })
      sy += 10
    }

    const sellerH = sy + 6 - topY
    rect(doc, LM, topY, leftW, sellerH)

    const c3w = Math.round(metaW / 3)
    const c3bw = Math.round(metaW / 3)
    const c3cw = metaW - c3w - c3bw

    rect(doc, metaX, topY, c3w, metaRowH)
    rect(doc, metaX + c3w, topY, c3bw, metaRowH)
    rect(doc, metaX + c3w + c3bw, topY, c3cw, metaRowH)
    doc.font(F).fontSize(6.5)
    doc.text(t('tally.quoteNo'), metaX + 2, topY + 2, { width: c3w - 4 })
    if (gst) doc.text(both('tally.ewayBill'), metaX + c3w + 2, topY + 2, { width: c3bw - 4 })
    doc.text(t('tally.dated'), metaX + c3w + c3bw + 2, topY + 2, { width: c3cw - 4 })

    let qnSize = 7.5
    while (qnSize > 5.5 && doc.font(FB).fontSize(qnSize).widthOfString(data.quote_number) > c3w - 4) qnSize -= 0.5
    doc
      .font(FB)
      .fontSize(qnSize)
      .text(data.quote_number, metaX + 2, topY + 11, { width: c3w - 4, lineBreak: false, ellipsis: true })
    doc
      .font(FB)
      .fontSize(9)
      .text(text.date(quoteDay, () => tallyDate(quoteDay, true)), metaX + c3w + c3bw + 2, topY + (local ? 12 : 10), { width: c3cw - 4 })

    let my = topY + metaRowH
    if (my < topY + sellerH) {
      rect(doc, metaX, my, metaW, topY + sellerH - my)
      my = topY + sellerH
    }

    y = topY + sellerH

    function addrBlockLeft(
      label: string,
      name: string,
      a1: string,
      a2: string | null,
      city: string,
      state: string,
      pincode: string | null | undefined,
      gstin: string | null,
      phone: string | null | undefined,
      startY: number
    ): number {
      const tw = leftW - 6
      let ay = startY + 2

      doc
        .font(F)
        .fontSize(7)
        .text(label, LM + 3, ay, { width: tw, lineBreak: false })
      ay += doc.font(F).fontSize(7).heightOfString(label, { width: tw }) + 2

      doc
        .font(FB)
        .fontSize(8.5)
        .text(name, LM + 3, ay, { width: tw })
      ay += doc.font(FB).fontSize(8.5).heightOfString(name, { width: tw }) + 2

      if (a1) {
        doc
          .font(F)
          .fontSize(7.5)
          .text(a1, LM + 3, ay, { width: tw })
        ay += doc.font(F).fontSize(7.5).heightOfString(a1, { width: tw }) + 1
      }
      if (a2) {
        doc
          .font(F)
          .fontSize(7.5)
          .text(a2, LM + 3, ay, { width: tw })
        ay += doc.font(F).fontSize(7.5).heightOfString(a2, { width: tw }) + 1
      }
      // In India the PIN follows the state, as on the invoice (Mysuru, Karnataka - 570001); outside GST the town's line
      // holds region and postcode in the country's order, and no state code prints.
      const town = gst
        ? [city, pincode && [state, pincode].filter(Boolean).join(' - ')].filter(Boolean).join(', ')
        : india
          ? [[city, state].filter(Boolean).join(', '), pincode].filter(Boolean).join(' - ')
          : localityLine(region.country, city, state, pincode)
      if (town) {
        doc
          .font(F)
          .fontSize(7.5)
          .text(town, LM + 3, ay, { width: tw })
        ay += doc.font(F).fontSize(7.5).heightOfString(town, { width: tw }) + 1
      }
      if (!gst) {
        if (gstin && !india) {
          const taxId = `${t('tally.taxId')} : ${gstin}`
          doc.font(F).fontSize(7.5).text(taxId, LM + 3, ay, { width: tw })
          ay += doc.font(F).fontSize(7.5).heightOfString(taxId, { width: tw }) + 1
        }
        if (phone) {
          const line = `${t('tally.phone')} : ${phone}`
          doc.font(F).fontSize(7.5).text(line, LM + 3, ay, { width: tw })
          ay += doc.font(F).fontSize(7.5).heightOfString(line, { width: tw }) + 1
        }
        return ay - startY + 4
      }
      if (gstin) {
        doc
          .font(F)
          .fontSize(7.5)
          .text('GSTIN/UIN', LM + 3, ay, { width: 44, lineBreak: false })
        doc
          .font(F)
          .fontSize(7.5)
          .text(`: ${gstin}`, LM + 50, ay, { width: tw - 50, lineBreak: false })
        ay += doc.font(F).fontSize(7.5).heightOfString('GSTIN/UIN', { width: tw }) + 1
      }
      const stCode = getStateCode(state)
      const stateName = t('tally.stateName')
      const stateValue = `: ${state}${stCode ? `, ${t('tally.code')} : ${stCode}` : ''}`
      if (local) {
        doc.font(F).fontSize(7.5).text(`${stateName} ${stateValue}`, LM + 3, ay, { width: tw, lineBreak: false })
      } else {
        doc.font(F).fontSize(7.5).text(stateName, LM + 3, ay, { width: 44, lineBreak: false })
        doc.font(F).fontSize(7.5).text(stateValue, LM + 50, ay, { width: tw - 50, lineBreak: false })
      }
      ay += doc.font(F).fontSize(7.5).heightOfString(stateName, { width: tw }) + 1
      if (phone) {
        const phoneName = t('tally.phone')
        if (local) {
          doc.font(F).fontSize(7.5).text(`${phoneName} : ${phone}`, LM + 3, ay, { width: tw, lineBreak: false })
        } else {
          doc.font(F).fontSize(7.5).text(phoneName, LM + 3, ay, { width: 44, lineBreak: false })
          doc.font(F).fontSize(7.5).text(`: ${phone}`, LM + 50, ay, { width: tw - 50, lineBreak: false })
        }
        ay += doc.font(F).fontSize(7.5).heightOfString(phoneName, { width: tw }) + 1
      }

      return ay - startY + 4
    }

    const ca = {
      name: data.consignee_name,
      a1: data.consignee_addr1,
      a2: data.consignee_addr2,
      city: data.consignee_city,
      state: data.consignee_state,
      pincode: data.consignee_pincode,
      gstin: data.consignee_gstin,
      phone: data.consignee_phone,
    }
    const ba = data.buyer_same
      ? ca
      : {
          name: data.buyer_name,
          a1: data.buyer_addr1,
          a2: data.buyer_addr2,
          city: data.buyer_city,
          state: data.buyer_state,
          pincode: data.buyer_pincode,
          gstin: data.buyer_gstin,
          phone: data.buyer_phone,
        }

    const consigneeH = addrBlockLeft(t('tally.consignee'), ca.name, ca.a1, ca.a2, ca.city, ca.state, ca.pincode, ca.gstin, ca.phone, y)
    const buyerH = addrBlockLeft(t('tally.buyer'), ba.name, ba.a1, ba.a2, ba.city, ba.state, ba.pincode, ba.gstin, ba.phone, y + consigneeH)
    const addrTotalH = consigneeH + buyerH

    hline(doc, LM, metaX, y + consigneeH)
    rect(doc, LM, y, leftW, addrTotalH)

    const metaRows: [string, string][] = [
      [t('tally.deliveryNote'), t('tally.paymentTerms')],
      [t('tally.referenceNoDate'), t('tally.otherReferences')],
      [t('tally.buyerOrderNo'), t('tally.dated')],
      [t('tally.dispatchDocNo'), t('tally.deliveryNoteDate')],
      [t('tally.dispatchedThrough'), t('tally.destination')],
      [t('tally.termsOfDelivery'), ''],
    ]
    for (const [l, r2] of metaRows) {
      // No room left for a label: the frame below takes the rest.
      if (y + addrTotalH - my < 10) break
      const rh = Math.min(metaRowH, y + addrTotalH - my)
      if (r2) {
        rect(doc, metaX, my, hw, rh)
        rect(doc, metaX + hw, my, hw2, rh)
        doc
          .font(F)
          .fontSize(6.5)
          .text(l, metaX + 2, my + 2, { width: hw - 4 })
        doc
          .font(F)
          .fontSize(6.5)
          .text(r2, metaX + hw + 2, my + 2, { width: hw2 - 4 })
      } else {
        rect(doc, metaX, my, metaW, rh)
        doc
          .font(F)
          .fontSize(6.5)
          .text(l, metaX + 2, my + 2, { width: metaW - 4 })
      }
      my += rh
    }
    if (my < y + addrTotalH) {
      rect(doc, metaX, my, metaW, y + addrTotalH - my)
    }

    vline(doc, metaX, topY, y + addrTotalH)
    rect(doc, LM, topY, pw, y + addrTotalH - topY)

    y = y + addrTotalH

    // HSN is GST's column: outside it the description takes its width.
    const colDefs = [
      { label: t('tally.col.slNo'), w: 20, align: 'center' as const },
      { label: t('tally.col.description'), w: gst ? 172 : 216, align: 'left' as const },
      ...(gst ? [{ label: 'HSN/SAC', w: 44, align: 'center' as const }] : []),
      { label: t('tally.col.quantity'), w: 50, align: 'right' as const },
      // tally.rate also heads India's tax-rate columns: elsewhere the price column takes the unit-price word.
      { label: t(india ? 'tally.rate' : 'page.rate'), w: 54, align: 'right' as const },
      { label: t('tally.col.per'), w: 24, align: 'center' as const },
      { label: t('tally.col.discPct'), w: 32, align: 'center' as const },
      { label: t('tally.col.amount'), w: 76, align: 'right' as const },
    ]
    const rawSum = colDefs.reduce((s, c) => s + c.w, 0)
    const sc2 = pw / rawSum
    const cols = colDefs.map(c => ({ ...c, w: Math.round(c.w * sc2) }))
    cols[cols.length - 1].w += pw - cols.reduce((s, c) => s + c.w, 0)

    const amtW = cols[cols.length - 1].w
    const qtyCol = gst ? 3 : 2
    const amtX = R - amtW
    const slW = cols[0].w
    const hdrH = local ? 30 : 26
    const rowH = 14

    // Prefer the stored quotation totals (what the app saved) over recomputation, so the PDF
    // never disagrees with the app. Fall back to line-item recompute for legacy/zero rows.
    const num = (v: number | string | null | undefined) => {
      const n = Number(v)
      return Number.isFinite(n) ? n : 0
    }
    const storedSubtotal = num(data.subtotal)
    const storedCgst = num(data.cgst_amount)
    const storedSgst = num(data.sgst_amount)
    const storedTotal = num(data.total_amount)
    const igst = gst && storedTotal > 0 ? num(data.igst_amount) : 0
    const inter = igst > 0

    const subtotal = storedSubtotal > 0 ? storedSubtotal : items.reduce((s, i) => s + i.amount, 0)
    const cgst = !gst ? 0 : storedTotal > 0 ? storedCgst : items.reduce((s, i) => s + (i.amount * i.gst_rate) / 200, 0)
    const sgst = !gst ? 0 : storedTotal > 0 ? storedSgst : cgst
    const added = tax?.added ?? 0
    const rawTotal = storedTotal > 0 ? storedTotal : subtotal + cgst + sgst + igst + added
    const total = storedTotal > 0 ? storedTotal : inr ? Math.round(rawTotal) : roundStoreMoney(rawTotal, currency)
    const roundOff = total - (subtotal + cgst + sgst + igst + added)
    const onTop = tax && !tax.included ? tax.lines : []
    const hasRound = Math.abs(roundOff) >= 0.005

    const summaryH = rowH + rowH + (gst ? (inter ? rowH : rowH + rowH) : 0) + onTop.length * rowH + (hasRound ? rowH : 0) + 20 // +1 blank row

    let tableTop = y

    function drawHeader() {
      let cx = LM
      for (const col of cols) {
        rect(doc, cx, y, col.w, hdrH)
        doc
          .font(FB)
          .fontSize(local ? 6.5 : 7.5)
          .text(col.label, cx + 2, y + (col.label.includes('\n') ? 4 : 9), { width: col.w - 4, align: col.align })
        cx += col.w
      }
      y += hdrH
      tableTop = y
    }

    // `clear`: the column lines left of the amount that a long total word crosses stop above its row.
    function closePageTable(endY: number, clear?: { from: number; y: number }) {
      rect(doc, LM, tableTop, pw, endY - tableTop)
      let cx = LM
      for (let i = 0; i < cols.length - 1; i++) {
        cx += cols[i].w
        vline(doc, cx, tableTop, clear && cx > clear.from && cx < amtX ? clear.y : endY)
      }
    }

    function pageBreak(need: number) {
      if (y + need > pageBottom) {
        closePageTable(y)
        doc.addPage()
        y = LM
        drawHeader()
      }
    }

    drawHeader()

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      const pct = Number(item.discount_pct)
      const disc = pct > 0 ? (numbers === 'en' ? `${Number(pct.toFixed(2))} %` : paperPercent(pct, 2, numbers)) : ''
      const unit = unitIn(item.unit, units)
      const descCol = cols[1]
      const descH = Math.max(
        rowH,
        doc
          .font(FB)
          .fontSize(7)
          .heightOfString(item.description, { width: descCol.w - 4 }) + 6
      )

      pageBreak(descH)

      let cx = LM
      const row = [
        String(i + 1),
        item.description,
        ...(gst ? [item.hsn_code || ''] : []),
        `${fmtQty(item.quantity, qtyTag)} ${unit}`,
        fmt2(item.rate),
        unit,
        disc,
        fmt2(item.amount),
      ]
      for (let j = 0; j < cols.length; j++) {
        const col = cols[j]
        const bold = j === 1 || j === qtyCol || j === cols.length - 1
        doc.font(bold ? FB : F).fontSize(7)
        // Another language's unit may be longer than its narrow column.
        if (units && j !== 1) doc.fontSize(fittedSize(doc, row[j], col.w - 4, 7))
        doc.text(row[j], cx + 2, y + 3, { width: col.w - 4, align: col.align, lineBreak: j === 1 })
        cx += col.w
      }
      y += descH
    }

    pageBreak(summaryH)
    y += rowH // blank row between last item and subtotal
    hline(doc, LM, R, y)
    doc
      .font(FB)
      .fontSize(7)
      .text(fmt2(subtotal), amtX + 2, y + 3, { width: amtW - 4, align: 'right' })
    y += rowH

    const labelAreaW = amtX - (LM + slW) - 10 // extra right padding to clear the divider line
    const labelDy = local ? 2 : 4
    if (inter) {
      hline(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(7.5)
        .text('IGST', LM + slW + 2, y + labelDy, { width: labelAreaW, align: 'right', lineBreak: false })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt2(igst), amtX + 2, y + 4, { width: amtW - 4, align: 'right' })
      y += rowH
    } else if (gst) {
      hline(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(7.5)
        .text('CGST', LM + slW + 2, y + labelDy, { width: labelAreaW, align: 'right', lineBreak: false })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt2(cgst), amtX + 2, y + 4, { width: amtW - 4, align: 'right' })
      y += rowH

      hline(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(7.5)
        .text('SGST', LM + slW + 2, y + labelDy, { width: labelAreaW, align: 'right', lineBreak: false })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt2(sgst), amtX + 2, y + 4, { width: amtW - 4, align: 'right' })
      y += rowH
    }
    for (const l of onTop) {
      hline(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(7.5)
        .text(taxLineName(l, text.locale), LM + slW + 2, y + labelDy, { width: labelAreaW, align: 'right', lineBreak: false })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt2(l.amount), amtX + 2, y + 4, { width: amtW - 4, align: 'right' })
      y += rowH
    }

    if (hasRound) {
      hline(doc, LM, R, y)
      doc
        .font(FBI)
        .fontSize(7.5)
        .text(t('tally.roundOffRow'), LM + slW + 2, y + labelDy, { width: labelAreaW, align: 'right', lineBreak: false })
      doc
        .font(F)
        .fontSize(7)
        .text(fmt2(roundOff), amtX + 2, y + 4, { width: amtW - 4, align: 'right' })
      y += rowH
    }

    hline(doc, LM, R, y)
    const totalClear = { from: amtX - 12 - doc.font(FB).fontSize(8).widthOfString(t('tally.total')), y }
    doc
      .font(FB)
      .fontSize(8)
      .text(t('tally.total'), LM + slW + 2, y + (local ? 3 : 5), { width: labelAreaW, align: 'right', lineBreak: false })
    // In another language than English the figure carries its sign as there (12.345.678,90 €), a little smaller when long.
    const totalText = paperMoney(currency, inr ? '₹' : currency, numbers)(total)
    doc
      .font(FB)
      .fontSize(numbers === 'en' || inr ? 8 : fittedSize(doc, totalText, amtW - 4, 8))
      .text(totalText, amtX + 2, y + 5, { width: amtW - 4, align: 'right', lineBreak: false })
    y += 20

    closePageTable(y, totalClear)

    // Amount in words is for rupees only.
    if (inr) {
      const wordsText = `INR ${numberToWords(total)} Only`
      const wordsLineH = doc
        .font(FB)
        .fontSize(8)
        .heightOfString(wordsText, { width: pw - 10 })
      const wordsDy = local ? 13 : 11
      const wordsRowH = Math.max(26, wordsDy + wordsLineH + 6)
      const wordsY = y
      rect(doc, LM, wordsY, pw, wordsRowH)
      doc
        .font(F)
        .fontSize(6.5)
        .text(t('tally.amountInWords'), LM + 3, wordsY + 2, { width: pw * 0.7, lineBreak: false })
      doc
        .font(F)
        .fontSize(6.5)
        .text('E. & O.E', LM + 3, wordsY + 2, { width: pw - 6, align: 'right', lineBreak: false })
      doc
        .font(FB)
        .fontSize(8)
        .text(wordsText, LM + 3, wordsY + wordsDy, { width: pw - 10 })
      y = wordsY + wordsRowH
    }

    if (tax) {
      const rows = taxTable(tax, text, fmt2)
      if (y + rows.length * TAX_ROW_H > pageBottom) {
        doc.addPage()
        y = LM
      }
      y = drawTaxTable(doc, rows, LM, y, pw, [F, FB])
    }

    // The HSN / tax summary is Indian GST's.
    if (gst) {
      if (y + 55 > pageBottom) {
        doc.addPage()
        y = LM
      }
      const hsnY = y

      const hsnMap = new Map<string, { taxable: number; rate: number; cgstAmt: number; sgstAmt: number }>()
      for (const item of items) {
        const key = (item.hsn_code || 'N/A') + '__' + item.gst_rate
        const ex = hsnMap.get(key) || { taxable: 0, rate: item.gst_rate, cgstAmt: 0, sgstAmt: 0 }
        ex.taxable += item.amount
        ex.cgstAmt += (item.amount * item.gst_rate) / 200
        ex.sgstAmt += (item.amount * item.gst_rate) / 200
        hsnMap.set(key, ex)
      }

      // HSN/SAC, taxable value, then a rate and an amount per tax (IGST alone when inter-state), then the tax.
      const hDefs = inter
        ? [
            { w: 160, align: 'left' as const },
            { w: 90, align: 'right' as const },
            { w: 50, align: 'center' as const },
            { w: 80, align: 'right' as const },
            { w: 80, align: 'right' as const },
          ]
        : [
            { w: 130, align: 'left' as const },
            { w: 85, align: 'right' as const },
            { w: 35, align: 'center' as const },
            { w: 65, align: 'right' as const },
            { w: 35, align: 'center' as const },
            { w: 65, align: 'right' as const },
            { w: 65, align: 'right' as const },
          ]
      const taxCols = inter ? ['IGST'] : ['CGST', 'SGST/UTGST']
      const last = hDefs.length - 1
      const hRaw = hDefs.reduce((s, c) => s + c.w, 0)
      const hSc = pw / hRaw
      const hc = hDefs.map(c => ({ ...c, w: Math.round(c.w * hSc) }))
      hc[hc.length - 1].w += pw - hc.reduce((s, c) => s + c.w, 0)

      const hh1 = local ? 13 : 11,
        hh2 = local ? 13 : 11

      // Two-tier HSN/SAC column header — repeated at the top of the table on every page.
      const drawHsnHeader = () => {
        let cx = LM
        doc.font(FB).fontSize(6.5)

        rect(doc, cx, y, hc[0].w, hh1 + hh2)
        doc.text('HSN/SAC', cx + 2, y + (hh1 + hh2) / 2 - 4, { width: hc[0].w - 4, align: 'left' })
        cx += hc[0].w

        rect(doc, cx, y, hc[1].w, hh1 + hh2)
        doc.text(t('tally.taxableValue'), cx + 2, y + 2, { width: hc[1].w - 4, align: 'right' })
        cx += hc[1].w

        taxCols.forEach((label, k) => {
          const span = hc[2 + 2 * k].w + hc[3 + 2 * k].w
          rect(doc, cx, y, span, hh1)
          doc.text(label, cx + 2, y + 3, { width: span - 4, align: 'center' })
          cx += span
        })

        rect(doc, cx, y, hc[last].w, hh1 + hh2)
        doc.text(t('tally.totalTaxAmount'), cx + 2, y + 2, { width: hc[last].w - 4, align: 'right' })
        y += hh1

        cx = LM + hc[0].w + hc[1].w
        for (let i = 2; i < last; i++) {
          rect(doc, cx, y, hc[i].w, hh2)
          doc
            .font(FB)
            .fontSize(6.5)
            .text(hDefs[i].align === 'center' ? t('tally.rate') : t('tally.col.amount'), cx + 2, y + 3, {
              width: hc[i].w - 4,
              align: hc[i].align,
            })
          cx += hc[i].w
        }
        y += hh2
      }

      let hsnSegTop = hsnY
      drawHsnHeader()

      let totTaxable = 0,
        totCgst = 0,
        totSgst = 0
      doc.font(F).fontSize(7)
      for (const [key, v] of hsnMap) {
        // Page-break before the row so a row is never split; redraw the header on the new page.
        if (y + 13 > pageBottom) {
          rect(doc, LM, hsnSegTop, pw, y - hsnSegTop)
          doc.addPage()
          y = LM
          hsnSegTop = y
          drawHsnHeader()
          doc.font(F).fontSize(7)
        }
        const hsn = key.split('__')[0]
        const hr = v.rate / 2
        const tot = v.cgstAmt + v.sgstAmt
        totTaxable += v.taxable
        totCgst += v.cgstAmt
        totSgst += v.sgstAmt
        let cx = LM
        const row = inter
          ? [hsn, fmt2(v.taxable), `${v.rate}%`, fmt2(tot), fmt2(tot)]
          : [hsn, fmt2(v.taxable), `${hr}%`, fmt2(v.cgstAmt), `${hr}%`, fmt2(v.sgstAmt), fmt2(tot)]
        for (let j = 0; j < hc.length; j++) {
          doc.text(row[j], cx + 2, y + 2, { width: hc[j].w - 4, align: hc[j].align })
          cx += hc[j].w
        }
        y += 13
      }

      // Keep the Total row attached to the segment; page-break with a redrawn header if needed.
      if (y + 15 > pageBottom) {
        rect(doc, LM, hsnSegTop, pw, y - hsnSegTop)
        doc.addPage()
        y = LM
        hsnSegTop = y
        drawHsnHeader()
      }
      hline(doc, LM, R, y)
      y += 1
      let cx = LM
      doc.font(FB).fontSize(7)
      doc.text(t('tally.total'), cx + 2, y + 2, { width: hc[0].w - 4, align: 'right' })
      cx += hc[0].w
      doc.text(fmt2(totTaxable), cx + 2, y + 2, { width: hc[1].w - 4, align: 'right' })
      cx += hc[1].w
      const perTax = inter ? [totCgst + totSgst] : [totCgst, totSgst]
      perTax.forEach((amt, k) => {
        cx += hc[2 + 2 * k].w
        doc.text(fmt2(amt), cx + 2, y + 2, { width: hc[3 + 2 * k].w - 4, align: 'right' })
        cx += hc[3 + 2 * k].w
      })
      doc.text(fmt2(totCgst + totSgst), cx + 2, y + 2, { width: hc[last].w - 4, align: 'right' })
      y += 14
      rect(doc, LM, hsnSegTop, pw, y - hsnSegTop)

      if (inr) {
        const twY = y
        const taxWordsText = `INR ${numberToWords(cgst + sgst + igst)} Only`
        const taxWordsLabel = `${t('tally.taxInWords')} `
        const taxWordsFullText = taxWordsLabel + taxWordsText
        const taxWordsH = Math.max(
          14,
          doc
            .font(FB)
            .fontSize(7)
            .heightOfString(taxWordsFullText, { width: pw - 10 }) + 6
        )
        rect(doc, LM, twY, pw, taxWordsH)
        doc
          .font(F)
          .fontSize(7)
          .text(taxWordsLabel, LM + 3, twY + 3, { continued: true })
        doc
          .font(FB)
          .fontSize(7)
          .text(taxWordsText, { width: pw - 10 })
        y = twY + taxWordsH
      }
    }

    const botH = local ? 66 : 52
    const sigH = 22
    const footerH = botH + sigH + 6 + 9 + 9 // 98
    if (y + footerH > pageBottom) {
      doc.addPage()
      y = LM
    }
    const botY = y
    const declW = Math.round(pw * 0.5)
    const bankX = LM + declW
    const bankW = pw - declW
    // No bank block without an account (the declaration takes the row) and no lone '&'; abroad the code is a BIC.
    const showBank = Boolean(business.bankAccount)
    const branchCode = [business.bankBranch, business.bankIfsc].filter(Boolean).join(' & ')

    doc
      .font(FB)
      .fontSize(7)
      .text(t('tally.declaration'), LM + 3, y + 3)
    y += local ? 13 : 10
    doc
      .font(F)
      .fontSize(6.5)
      .text(t('tally.quoteDeclarationText'), LM + 3, y, { width: (showBank ? declW : pw) - 6 })

    let by = botY + 3
    if (showBank) doc.font(F).fontSize(7).text(t('tally.bankDetails'), bankX + 3, by, { width: bankW - 6 })
    by += local ? 12 : 10
    const lblW = 82,
      valX = bankX + lblW + 4,
      valW = bankW - lblW - 10
    for (const bd of !showBank ? [] : [
      ...(business.holderName ? [{ l: india ? t('tally.accountHolder') : t('page.holder'), v: business.holderName }] : []),
      { l: t('tally.bankName'), v: business.bankName },
      { l: india ? t('tally.accountNo') : accountWord(business.bankAccount, t), v: business.bankAccount },
      { l: india ? t('tally.branchIfsc') : business.bankBranch ? t('tally.branchBic') : 'BIC', v: branchCode },
    ]) {
      doc
        .font(F)
        .fontSize(6.5)
        .text(`${bd.l}  :`, bankX + 3, by, { width: lblW })
      doc.font(FB).fontSize(6.5).text(bd.v, valX, by, { width: valW })
      by += local ? 11 : 9
    }

    y = botY + botH
    rect(doc, LM, botY, showBank ? declW : pw, botH)
    if (showBank) rect(doc, bankX, botY, bankW, botH)

    rect(doc, LM, y, declW, sigH)
    rect(doc, bankX, y, bankW, sigH)
    doc
      .font(FB)
      .fontSize(7)
      .text(t('tally.forName', { name: business.tradeName.toUpperCase() }), bankX + 2, y + 3, { width: bankW - 4, align: 'right' })
    doc
      .font(F)
      .fontSize(7)
      .text(both('tally.signatory'), bankX + 2, y + sigH - (local ? 11 : 10), { width: bankW - 4, align: 'right' })
    y += sigH + 6

    const jurisdiction = (business.city || business.state || '').trim().toUpperCase()
    if (jurisdiction) {
      doc.font(F).fontSize(7).text(both('tally.jurisdiction', { place: jurisdiction }), LM, y, { width: pw, align: 'center' })
      y += local ? 12 : 9
    }
    doc.font(F).fontSize(6.5).text(t('tally.computerQuote'), LM, y, { width: pw, align: 'center' })

    doc.end()
  })
}
