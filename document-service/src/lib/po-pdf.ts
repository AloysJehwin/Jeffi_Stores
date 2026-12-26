import { DATE_FORMAT, INDIA_REGION, formatDate } from '@jeffi/i18n'
import { fmtQty } from './number-display'
import { addressLine, amountFormat, chargesGst, columnDay, companyBehind, type DocumentRegion } from './doc-region'
import { docText, documentLocale, type LocaleFields } from './doc-text'
import { applyScriptFonts, drawableLocale, scriptFonts, scriptsIn } from './doc-fonts'
import PDFDocument from 'pdfkit'

export interface POItem {
  product_name: string
  variant_name?: string | null
  quantity: number
  unit_cost: number
  supplier_sku?: string | null
}

export interface POBusinessSettings {
  legalName: string
  tradeName: string
  address: string
  phone: string
  email: string
  gstin: string
  /** The store's country, currency, zone and tax regime; India's when unset. */
  region?: DocumentRegion
}

export async function generatePurchaseOrderPDF(
  po: {
    po_number: string
    order_date: string
    expected_date?: string | null
    notes?: string | null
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
  const fmt = amountFormat(currency)
  // The PDF font has no ₹ (it prints as ¹), so rupees go by Rs. and other currencies by their code.
  const money = (n: number) => `${currency === INDIA_REGION.currency ? 'Rs.' : currency} ${fmt(n)}`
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
      .text(addressLine(business.address, region.country), 50, company ? 54 : 46)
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

    const tableTop = 230 + grow
    doc.rect(50, tableTop, 495, 20).fill(blue)
    doc
      .fillColor('white')
      .fontSize(9)
      .font('Helvetica-Bold')
      .text(t('po.product'), 60, tableTop + (local ? 4 : 6))
      .text(t('po.qty'), 330, tableTop + (local ? 4 : 6), { width: 50, align: 'right' })
      .text(t('po.unitCost'), 385, tableTop + (local ? 4 : 6), { width: 75, align: 'right' })
      .text(t('po.amount'), 465, tableTop + (local ? 4 : 6), { width: 75, align: 'right' })

    let y = tableTop + 22
    let totalAmount = 0

    for (const item of items) {
      const lineTotal = item.quantity * item.unit_cost
      totalAmount += lineTotal
      const label = item.variant_name ? `${item.product_name} / ${item.variant_name}` : item.product_name
      // The supplier's own code for the item, on a second line under the name.
      const code = item.supplier_sku ? t('po.supplierCode', { code: item.supplier_sku }) : ''
      // A long name takes a second line and pushes the code and the end of the row down.
      const nameH = Math.max(step, doc.font('Helvetica').fontSize(9).heightOfString(label, { width: 265 }))
      const rowH = 22 - step + nameH + (code ? step : 0)

      if (y > 720) {
        doc.addPage()
        y = 50
      }

      doc
        .fillColor('#374151')
        .fontSize(9)
        .font('Helvetica')
        .text(label, 60, y + 6, { width: 265 })
        .text(fmtQty(item.quantity), 330, y + 6, { width: 50, align: 'right' })
        .text(
          money(item.unit_cost),
          385,
          y + 6,
          {
            width: 75,
            align: 'right',
          }
        )
        .text(
          money(lineTotal),
          465,
          y + 6,
          {
            width: 75,
            align: 'right',
          }
        )
      if (code) doc.fillColor('#6b7280').fontSize(8).text(code, 60, y + 6 + nameH, { width: 265 })

      doc
        .moveTo(50, y + rowH)
        .lineTo(545, y + rowH)
        .stroke('#e5e7eb')
      y += rowH
    }

    y += 6
    doc.rect(400, y, 145, 24).fill(blue)
    doc
      .fillColor('white')
      .fontSize(10)
      .font('Helvetica-Bold')
      .text(t('po.total'), 410, y + 7)
      .text(
        money(Number(po.total_amount)),
        430,
        y + 7,
        {
          width: 105,
          align: 'right',
        }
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
