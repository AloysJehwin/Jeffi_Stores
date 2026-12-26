import { DATE_FORMAT, INDIA_REGION, formatDate } from '@jeffi/i18n'
import { fmtQty } from './number-display'
import { addressLine, chargesGst, columnDay, companyBehind, fittedSize, numberLocale, paperMoney, quantityFormat, type DocumentRegion } from './doc-region'
import { docText, documentLocale, type LocaleFields } from './doc-text'
import { applyScriptFonts, drawableLocale, scriptFonts, scriptsIn } from './doc-fonts'
import { poInterState, poLineName, poLineNet, poLineUnits, poPackNote, poTotals, type PoAmounts, type PoNames, type PoUnits } from './po-paper'
import PDFDocument from 'pdfkit'

export interface POItem extends PoNames, PoUnits, PoAmounts {
  product_name: string
  quantity: number
  unit_cost: number
  supplier_sku?: string | null
  hsn_code?: string | null
}

export interface POBusinessSettings {
  legalName: string
  tradeName: string
  address: string
  phone: string
  email: string
  gstin: string
  /** The store's GST state code, read when it has no GSTIN. */
  stateCode?: string
  /** The store's country, currency, zone and tax regime; India's when unset. */
  region?: DocumentRegion
}

export async function generatePurchaseOrderPDF(
  po: {
    po_number: string
    order_date: string
    expected_date?: string | null
    notes?: string | null
    subtotal?: string | number | null
    total_amount: string | number
    supplier_name: string
    contact_name?: string | null
    supplier_address?: string | null
    supplier_gstin?: string | null
    supplier_email?: string | null
    /** ISO 4217 code of every amount; the store's currency when unset. */
    currency?: string | null
  } & LocaleFields,
  items: POItem[],
  business: POBusinessSettings
): Promise<Buffer> {
  const wanted = documentLocale(po)
  const fonts = await scriptFonts(scriptsIn(wanted, [po, items, business]))
  // Without its script's font the document's own words stay English: readable, where they would print blank.
  const text = await docText(drawableLocale(wanted, fonts))
  const { t, local } = text
  const region = business.region ?? INDIA_REGION
  // Order and expected dates are DATE columns: their own day, the same in every zone.
  const date = (value: string) => {
    const day = columnDay(value)
    return text.date(day, () => formatDate(day, 'en', DATE_FORMAT, region.timeZone))
  }
  const gst = chargesGst(region)
  const currency = po.currency || region.currency
  const numbers = numberLocale(text.locale, region.country)
  const wordsForUnits = numbers === 'en' ? null : text.units
  // The PDF font has no ₹ (it prints as ¹), so rupees go by Rs. and other currencies by their code.
  const money = paperMoney(currency, currency === INDIA_REGION.currency ? 'Rs.' : currency, numbers)
  // As typed on English and Indian papers; in another language with its decimal mark (2,5).
  const qtyText = numbers === 'en' ? fmtQty : (n: number) => quantityFormat(currency, numbers)(Number(n))
  // Stacked lines sit a little further apart for the taller Indian scripts.
  const step = local ? 14 : 12

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' })
    applyScriptFonts(doc, fonts, text.locale)
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const blue = '#1a3a4a'
    const light = '#f3f4f6'

    doc.rect(0, 0, 595, 80).fill(blue)
    doc
      .fillColor('white')
      .fontSize(20)
      .font('Helvetica-Bold')
      .text(business.tradeName || business.legalName, 50, 20)
    const company = companyBehind(business, region.country)
    if (company) doc.fontSize(9).font('Helvetica').text(company, 50, 43)
    doc
      .fontSize(9)
      .font('Helvetica')
      .text(addressLine(business.address, region.country, numbers), 50, company ? 54 : 46)
      .text(gst ? `GSTIN: ${business.gstin}  |  ${t('po.phone')}: ${business.phone}` : `${t('po.phone')}: ${business.phone}`, 50, company ? 65 : 58)

    doc.fillColor(blue).fontSize(22).font('Helvetica-Bold').text(t('po.title'), 50, 100)

    // A supplier's address may take several lines: the GSTIN goes below them, and both boxes grow when it no longer fits.
    const taxId = gst && po.supplier_gstin ? `GSTIN: ${po.supplier_gstin}` : ''
    const addressHeight = po.supplier_address ? Math.max(step, doc.fontSize(9).font('Helvetica').heightOfString(po.supplier_address, { width: 220 })) : step
    const taxIdY = 138 + step * 3 + addressHeight
    const grow = Math.max(0, taxIdY + (taxId ? step : 0) + 4 - 210)

    doc.rect(50, 130, 240, 80 + grow).fill(light).stroke(light)
    doc.fillColor('#374151').fontSize(9).font('Helvetica-Bold').text(t('po.number'), 60, 138)
    doc.font('Helvetica').text(po.po_number, 60, 138 + step)
    doc.font('Helvetica-Bold').text(t('po.orderDate'), 60, 166)
    doc.font('Helvetica').text(date(po.order_date), 60, 166 + step)
    if (po.expected_date) {
      doc.font('Helvetica-Bold').text(t('po.expectedBy'), 160, 166)
      doc.font('Helvetica').text(date(po.expected_date), 160, 166 + step)
    }

    doc.rect(305, 130, 240, 80 + grow).fill(light).stroke(light)
    doc.fillColor('#374151').fontSize(9).font('Helvetica-Bold').text(t('po.supplier'), 315, 138)
    doc.font('Helvetica').text(po.supplier_name, 315, 138 + step)
    if (po.contact_name) doc.text(t('po.attention', { name: po.contact_name }), 315, 138 + step * 2)
    if (po.supplier_address) doc.text(po.supplier_address, 315, 138 + step * 3, { width: 220, ellipsis: true })
    if (taxId) doc.text(taxId, 315, taxIdY)

    // Without a tax its column goes to the names.
    const taxed = gst && items.some(i => Number(i.tax_rate))
    const nameW = taxed ? 190 : 225
    const qtyX = 62 + nameW
    const right = (width: number) => ({ width, align: 'right' as const })

    const tableTop = 230 + grow
    doc.rect(50, tableTop, 495, 20).fill(blue)
    doc
      .fillColor('white')
      .fontSize(9)
      .font('Helvetica-Bold')
      .text(t('po.product'), 60, tableTop + (local ? 4 : 6))
      .text(t('po.qty'), qtyX, tableTop + (local ? 4 : 6), right(62))
      .text(t('po.unitCost'), qtyX + 64, tableTop + (local ? 4 : 6), right(74))
      .text(t('po.amount'), 428, tableTop + (local ? 4 : 6), right(112))
    if (taxed) doc.text('GST', 392, tableTop + (local ? 4 : 6), right(34))

    let y = tableTop + 22

    for (const item of items) {
      const label = poLineName(item)
      const units = poLineUnits(item, t('page.pieces'), wordsForUnits)
      // Under the name: the packs it is ordered in, its HSN and the supplier's own code for it.
      const small = [
        poPackNote(units, qtyText),
        taxed && item.hsn_code && `HSN ${item.hsn_code}`,
        item.supplier_sku && t('po.supplierCode', { code: item.supplier_sku }),
      ].filter(Boolean).join('  |  ')
      // A long name takes a second line and pushes the small one and the end of the row down.
      const nameH = Math.max(step, doc.font('Helvetica').fontSize(9).heightOfString(label, { width: nameW }))
      const smallH = small ? Math.max(step, doc.fontSize(8).heightOfString(small, { width: nameW })) : 0
      const rowH = 22 - step + nameH + smallH

      if (y > 720) {
        doc.addPage()
        y = 50
      }

      const ordered = `${qtyText(item.quantity)} ${units.piece}`
      doc
        .fillColor('#374151')
        .fontSize(9)
        .font('Helvetica')
        .text(label, 60, y + 6, { width: nameW })
        .fontSize(wordsForUnits ? fittedSize(doc, ordered, 62, 9) : 9)
        .text(ordered, qtyX, y + 6, right(62))
        .fontSize(9)
        .text(money(item.unit_cost), qtyX + 64, y + 6, right(74))
        .text(money(poLineNet(item)), 428, y + 6, right(112))
      if (taxed) doc.text(Number(item.tax_rate) ? `${Number(item.tax_rate)}%` : '-', 392, y + 6, right(34))
      if (small) doc.fillColor('#6b7280').fontSize(8).text(small, 60, y + 6 + nameH, { width: nameW })

      doc
        .moveTo(50, y + rowH)
        .lineTo(545, y + rowH)
        .stroke('#e5e7eb')
      y += rowH
    }

    const { net, taxes, roundOff, total } = poTotals(po, items, {
      currency,
      gst,
      interState: poInterState(po.supplier_gstin, business),
      taxAt: rate => t('page.taxAt', { rate }),
    })
    const rows: Array<[string, number]> = [
      [t(gst ? 'page.subtotalExclGst' : 'page.subtotal'), net],
      ...taxes,
      ...(roundOff ? [[t('design.roundOff'), roundOff] as [string, number]] : []),
    ]
    y += 6
    if (rows.length > 1) {
      if (y + rows.length * (step + 3) + 24 > 765) {
        doc.addPage()
        y = 50
      }
      doc.fillColor('#374151').fontSize(9).font('Helvetica')
      for (const [label, amount] of rows) {
        doc.text(label, 260, y, right(160)).text(money(amount), 428, y, right(112))
        y += step + 3
      }
      y += 3
    }
    doc.rect(400, y, 145, 24).fill(blue)
    doc
      .fillColor('white')
      .fontSize(10)
      .font('Helvetica-Bold')
      .text(t('po.total'), 410, y + 7)
      // In another language the figure carries its sign and the word can be long: it keeps to the room the word leaves.
      .fontSize(numbers === 'en' ? 10 : fittedSize(doc, money(total), 124 - doc.widthOfString(t('po.total')), 10))
      .text(
        money(total),
        430,
        y + 7,
        right(110)
      )

    if (po.notes) {
      y += 40
      doc.fillColor('#374151').fontSize(9).font('Helvetica-Bold').text(t('po.notes'), 50, y)
      doc.font('Helvetica').text(po.notes, 50, y + step, { width: 495 })
    }

    doc
      .fillColor('#9ca3af')
      .fontSize(8)
      .font('Helvetica')
      .text(t('po.computerGenerated'), 50, local ? 775 : 780, { align: 'center', width: 495 })

    doc.end()
  })
}
