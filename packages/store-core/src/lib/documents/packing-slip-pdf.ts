import 'server-only'
import { paperTax } from '@jeffi/gst'
import { DATE_FORMAT, formatDate, paperPercent, taxLineName } from '@jeffi/i18n'
import { queryMany } from '@/lib/shared/db'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { addressCountryCode } from '@/lib/shared/address-formats'
import { countryLine, localityLine } from '@/lib/site/address-lines'
import { addressLine, chargesGst, documentDay, fittedSize, numberLocale, paperUnit, priceText, quantityFormat, unitIn, type DocumentRegion } from '@/lib/documents/doc-region'
import { tenantLogoBuffer } from '@/lib/documents/store-logo'
import { asJpegOrPng } from '@/lib/shared/image-compat'
import { unitConversion } from '@/lib/orders/unit-conversion'
import { nameTranslations, withLocalName } from '@/lib/documents/item-names'
import { withSlipExtras } from '@/lib/documents/packing-slip-extras'
import { docText, documentLocale, type DocText, type LocaleFields } from '@jeffi/i18n/documents'
import { applyScriptFonts, drawableLocale, scriptFonts, scriptsIn, type ScriptFont } from '@jeffi/i18n/pdf-fonts'

const PDFDocument = eval('require')('pdfkit')
const QRCode = eval('require')('qrcode')
const bwipjs = eval('require')('bwip-js')

export interface PackingSlipItem {
  product_name: string
  variant_name?: string | null
  quantity: number
  buy_mode?: string | null
  buy_unit?: string | null
  sell_unit?: string | null
  sell_unit_factor?: number | string | null
  unit_price: number
  mrp?: number | null
  total_price: number
  discount_amount?: number | null
  hsn_code?: string | null
  gst_rate?: number | null
  taxable_amount?: number | null
  cgst_amount?: number | null
  sgst_amount?: number | null
  igst_amount?: number | null
  image_url?: string | null
  /** A paid service or warranty: nothing to pick, so no picture and a bare count. */
  is_service?: boolean
}

function conversionText(item: PackingSlipItem, t: DocText['t'], write: Parameters<typeof unitConversion>[3]): string | null {
  const c = unitConversion(item.quantity, item.sell_unit || item.buy_unit, item.sell_unit_factor, write)
  return c ? t('packingSlip.toPack', { perUnit: c.perUnit, total: c.total }) : null
}

/** A marketplace order's holds the town at most. */
export interface PackingSlipAddress {
  full_name?: string | null
  address_line1?: string | null
  address_line2?: string | null
  landmark?: string | null
  city?: string | null
  state?: string | null
  postal_code?: string | null
  phone?: string | null
  country?: string | null
  country_code?: string | null
}

export interface PackingSlipOrder extends LocaleFields {
  id: string
  order_number: string
  created_at: string
  customer_name: string
  customer_phone?: string | null
  shipping_address: PackingSlipAddress | null
  items: PackingSlipItem[]
  total_amount: number
  subtotal?: number
  discount_amount?: number
  business_discount_amount?: number
  shipping_amount?: number
  cod_fee_amount?: number
  taxable_amount?: number
  cgst_amount?: number
  sgst_amount?: number
  igst_amount?: number
  is_igst?: boolean
  /** ISO 4217 code of every amount; the store's currency when unset. */
  currency?: string | null
  /** The order's own columns: the tax of a store abroad that charges one. */
  tax_lines?: unknown
  prices_include_tax?: boolean | null
  /** Numbers customs needs on the parcel (an eBay sale abroad: IOSS, UK VAT, …). */
  customs_refs?: { name: string; value: string }[] | null
  /** The marketplace's warehouse reference to print with the address (eBay International Shipping). */
  ship_to_reference?: string | null
}

export interface StoreSettings {
  name: string
  address: string
  city: string
  phone: string
  email: string
  gstin: string
  web: string
  /** The store's country, currency, zone and tax regime; India's when unset. */
  region?: DocumentRegion
}

export async function loadStoreSettings(): Promise<StoreSettings> {
  const rows = await queryMany("SELECT key, value FROM site_settings WHERE key LIKE 'business_%'", [])
  const s: Record<string, string> = {}
  for (const row of rows || []) s[row.key] = row.value || ''
  const [identity, region] = await Promise.all([getStoreIdentity(), getStoreRegion()])

  return {
    name: s.business_trade_name || s.business_legal_name || identity.name,
    address: s.business_address || '',
    city: s.business_state || '',
    phone: s.business_phone || '',
    email: s.business_email || '',
    gstin: s.business_gstin || '',
    web: s.business_web || identity.web,
    region,
  }
}

const PAGE_W = 595.28
const PAGE_H = 841.89
const ML = 36
const MR = 36
const CW = PAGE_W - ML - MR

const GREEN_DARK = '#3d6b00'
const GREEN_MID = '#5a8a00'
const GREEN_MAIN = '#7cb900'
const LIGHT_BG = '#f4f9ea'
const RULE_COLOR = '#cccccc'
const TEXT_DARK = '#111111'
const TEXT_MID = '#444444'
const TEXT_MUTED = '#666666'
const TEXT_LIGHT = '#d4edaa'

async function generateQRBuffer(orderNumber: string): Promise<Buffer> {
  return QRCode.toBuffer(orderNumber, {
    type: 'png',
    width: 100,
    margin: 1,
  })
}

async function generateBarcodeBuffer(orderNumber: string): Promise<Buffer> {
  return bwipjs.toBuffer({
    bcid: 'code128',
    text: orderNumber,
    scale: 2,
    height: 8,
    includetext: true,
    textxalign: 'center',
    textsize: 6,
  })
}

function hRule(doc: any, x1: number, y: number, x2: number, color = RULE_COLOR, w = 0.5) {
  doc.moveTo(x1, y).lineTo(x2, y).lineWidth(w).strokeColor(color).stroke()
}

function box(doc: any, x: number, y: number, w: number, h: number, fill: string) {
  doc.rect(x, y, w, h).fillColor(fill).fill()
}

// PDFKit draws only JPEG and PNG; a WebP gallery photo is converted, sized for print.
async function fetchImageBuffer(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) })
    if (!res.ok) return null
    return await asJpegOrPng(Buffer.from(await res.arrayBuffer()), 800)
  } catch {
    return null
  }
}

async function renderPage(doc: any, order: PackingSlipOrder, store: StoreSettings, text: DocText): Promise<void> {
  const { t } = text
  // Outside Indian GST: no GSTIN, HSN or GST columns, no tax rows; amounts in the order's currency.
  const region = store.region ?? INDIA_REGION
  const gst = chargesGst(region)
  const india = region.country === INDIA_REGION.country
  const currency = order.currency || region.currency
  // Amounts, units and the country in the paper's language, as on the invoice; English and Indian slips as they were.
  const numbers = numberLocale(text.locale, region.country)
  const units = numbers === 'en' ? null : text.units
  const quantity = quantityFormat(currency, numbers)
  const conversionWords = units ? { unit: (u: string) => unitIn(u, units), number: (n: number) => quantity(n) } : undefined
  const rs = priceText(currency, 'Rs.', numbers)
  // The order's moment shows the day it fell on in the store's zone.
  const placed = documentDay(order.created_at, region.timeZone)
  // Abroad an address saved whole, up to its country, holds the region already.
  const whole = !india && !!store.address && addressLine(store.address, region.country) === store.address
  const storeAddress = addressLine([store.address, whole ? '' : store.city].filter(Boolean).join(', '), region.country, numbers)
  let qrBuf: Buffer | null = null
  let barBuf: Buffer | null = null
  try {
    qrBuf = await generateQRBuffer(order.order_number)
  } catch {
    /* non-fatal */
  }
  try {
    barBuf = await generateBarcodeBuffer(order.order_number)
  } catch {
    /* non-fatal */
  }

  const QR_SIZE = 66
  const HEADER_H = 90
  const LOGO_SIZE = 58
  const logoBuf = await tenantLogoBuffer()

  // ── Header bar ──────────────────────────────────────────────────────────────
  box(doc, 0, 0, PAGE_W, HEADER_H, GREEN_DARK)

  const textZoneW = CW - LOGO_SIZE - QR_SIZE - 24

  if (logoBuf) {
    try {
      doc.image(logoBuf, ML, Math.floor((HEADER_H - LOGO_SIZE) / 2), { width: LOGO_SIZE, height: LOGO_SIZE })
    } catch {
      /* unreadable tenant logo — store name text in the header stands in */
    }
  }

  const textX = ML + LOGO_SIZE + 12
  doc.font('Helvetica-Bold').fontSize(20).fillColor('#ffffff')
  doc.text(store.name.toUpperCase(), textX, 14, { width: textZoneW, lineBreak: false })

  doc.font('Helvetica').fontSize(7.5).fillColor(TEXT_LIGHT)
  let hy = 38
  if (storeAddress) {
    doc.text(storeAddress, textX, hy, { width: textZoneW, lineBreak: false })
    hy += 11
  }
  const contactParts = [store.phone && t('packingSlip.phone', { phone: store.phone }), store.email].filter(Boolean)
  if (contactParts.length) {
    doc.text(contactParts.join('  |  '), textX, hy, { width: textZoneW, lineBreak: false })
    hy += 11
  }
  doc.font('Helvetica-Bold').fontSize(9).fillColor(TEXT_LIGHT)
  doc.text(t('packingSlip.title'), textX, hy, { width: textZoneW, lineBreak: false })

  if (qrBuf) {
    try {
      doc.image(qrBuf, PAGE_W - MR - QR_SIZE, Math.floor((HEADER_H - QR_SIZE) / 2), { width: QR_SIZE, height: QR_SIZE })
    } catch {
      /* qr render failed */
    }
  }

  let y = HEADER_H + 8

  // ── Order number bar ────────────────────────────────────────────────────────
  box(doc, ML, y, CW, 24, LIGHT_BG)
  doc.rect(ML, y, CW, 24).lineWidth(0.4).strokeColor(RULE_COLOR).stroke()
  doc.font('Helvetica-Bold').fontSize(8).fillColor(GREEN_DARK)
  doc.text(t('packingSlip.order', { number: order.order_number }), ML + 8, y + 8, { lineBreak: false })
  doc.font('Helvetica').fontSize(8).fillColor(TEXT_MID)
  doc.text(t('packingSlip.date', { date: text.date(placed, () => formatDate(placed, 'en', DATE_FORMAT, region.timeZone)) }), ML + 8 + 200, y + 8, { lineBreak: false })
  if (gst && store.gstin) {
    doc.text(`GSTIN: ${store.gstin}`, ML + 8 + 350, y + 8, { width: CW - 362, align: 'right', lineBreak: false })
  }
  y += 24 + 8

  const INNER_PAD = 10
  const HDR_ROW_H = 20

  // ── SHIP TO section (full width) ────────────────────────────────────────────
  const kept = order.shipping_address
  const addr = kept && [kept.address_line1, kept.city, kept.state, kept.postal_code].some(Boolean) ? kept : null
  // City, state and PIN for an Indian address (and India, from a store abroad); abroad the country's own locality line, then the country.
  const where = addr ? addressCountryCode(addr, region.country) : region.country
  const placeLines = !addr
    ? []
    : where === INDIA_REGION.country
      ? [
          [addr.city, addr.state].filter(Boolean).join(', '),
          addr.postal_code ? t('packingSlip.pin', { code: addr.postal_code }) : '',
          where === region.country ? '' : countryLine({ ...addr, country_code: where }, text.locale),
        ].filter(Boolean)
      : [localityLine({ ...addr, country_code: where }), countryLine({ ...addr, country_code: where }, text.locale)]
  let addrContentH = 0
  if (addr) {
    addrContentH += 14 // name
    if (addr.address_line1) addrContentH += 12
    if (addr.address_line2) addrContentH += 12
    if (addr.landmark) addrContentH += 12
    addrContentH += 12 * placeLines.length // city and state, PIN (or the locality line), the country
    if (addr.phone || order.customer_phone) addrContentH += 13
  } else {
    addrContentH = 12
  }
  const parcelLines = [
    ...(order.ship_to_reference ? [t('packingSlip.shipToReference', { reference: order.ship_to_reference })] : []),
    ...(order.customs_refs ?? []).filter(c => c?.name && c?.value).map(c => t('packingSlip.customsRef', { name: c.name, value: c.value })),
  ]
  addrContentH += 12 * parcelLines.length
  const ADDR_SECTION_H = HDR_ROW_H + INNER_PAD + addrContentH + INNER_PAD

  doc.rect(ML, y, CW, ADDR_SECTION_H).lineWidth(0.5).strokeColor(RULE_COLOR).stroke()
  box(doc, ML, y, CW, HDR_ROW_H, LIGHT_BG)
  hRule(doc, ML, y + HDR_ROW_H, ML + CW, RULE_COLOR, 0.4)
  doc.font('Helvetica-Bold').fontSize(8).fillColor(GREEN_DARK)
  doc.text(t('packingSlip.shipTo'), ML + 8, y + 6, { lineBreak: false })

  let addrY = y + HDR_ROW_H + INNER_PAD
  if (addr) {
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(TEXT_DARK)
    doc.text(addr.full_name || order.customer_name, ML + 8, addrY, { width: CW - 16, lineBreak: false })
    addrY += 14

    doc.font('Helvetica').fontSize(8.5).fillColor('#333333')
    if (addr.address_line1) {
      doc.text(addr.address_line1, ML + 8, addrY, { width: CW - 16, lineBreak: false })
      addrY += 12
    }
    if (addr.address_line2) {
      doc.text(addr.address_line2, ML + 8, addrY, { width: CW - 16, lineBreak: false })
      addrY += 12
    }
    if (addr.landmark) {
      doc.fillColor(TEXT_MUTED)
      doc.text(t('packingSlip.near', { landmark: addr.landmark }), ML + 8, addrY, { width: CW - 16, lineBreak: false })
      addrY += 12
      doc.fillColor('#333333')
    }
    for (const line of placeLines) {
      doc.text(line, ML + 8, addrY, { width: CW - 16, lineBreak: false })
      addrY += 12
    }

    const phone = addr.phone || order.customer_phone
    if (phone) {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(GREEN_DARK)
      doc.text(t('packingSlip.phone', { phone }), ML + 8, addrY, { width: CW - 16, lineBreak: false })
      addrY += 13
    }
  } else {
    doc.font('Helvetica').fontSize(8.5).fillColor('#999999')
    doc.text(t('packingSlip.noAddress'), ML + 8, addrY, { width: CW - 16, lineBreak: false })
    addrY += 12
  }
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor(TEXT_DARK)
  for (const line of parcelLines) {
    doc.text(line, ML + 8, addrY, { width: CW - 16, lineBreak: false })
    addrY += 12
  }

  y += ADDR_SECTION_H + 10

  // ── ORDER ITEMS section (full width) ────────────────────────────────────────
  const IMG_SIZE = 30
  const COL_IMG = IMG_SIZE + 6 // 36
  const COL_HSN = gst ? 52 : 0
  const COL_GST = gst ? 34 : 0
  const COL_QTY = 52
  const COL_RATE = 54
  const COL_DISC = 38
  const COL_AMT = 62
  const COL_PROD = CW - 16 - COL_IMG - COL_HSN - COL_GST - COL_QTY - COL_RATE - COL_DISC - COL_AMT

  const tblX = ML + 8
  const nameColW = COL_PROD

  // Pre-fetch all product images
  const imageBufs: (Buffer | null)[] = await Promise.all(
    order.items.map(item => (item.image_url ? fetchImageBuffer(item.image_url) : Promise.resolve(null)))
  )

  // Pre-measure row heights
  const COL_HDR_H = 22 // two-line header
  const varLineH = 10
  const ROW_V_PAD = 8
  const rowHeights = order.items.map(item => {
    const nameH = doc.font('Helvetica').fontSize(8).heightOfString(item.product_name, { width: nameColW })
    let contentH = nameH + ROW_V_PAD
    if (item.variant_name) contentH += varLineH + 2
    if (conversionText(item, t, conversionWords)) contentH += varLineH + 2
    return item.is_service ? contentH + 4 : Math.max(contentH, IMG_SIZE + ROW_V_PAD)
  })

  const TOTAL_BAR_H = 22

  // Summary rows below items
  const isIgst = !!order.is_igst
  const hasTax = gst && (order.cgst_amount || 0) + (order.sgst_amount || 0) + (order.igst_amount || 0) > 0
  const hasOrderDiscount = (order.discount_amount || 0) > 0
  const hasBizDiscount = (order.business_discount_amount || 0) > 0
  const hasShipping = (order.shipping_amount || 0) > 0
  const hasCodFee = (order.cod_fee_amount || 0) > 0
  // A tax on top of the prices (US, Canada) stands above the total, line by line, as on the invoice.
  const tax = gst ? null : paperTax(order)
  const taxOnTop = tax && !tax.included ? tax.lines : []
  const summaryRowH = 14
  let summaryRowCount = hasTax ? (isIgst ? 2 : 3) : 1 // taxable + igst OR cgst+sgst
  if (hasOrderDiscount) summaryRowCount++
  if (hasBizDiscount) summaryRowCount++
  if (hasShipping) summaryRowCount++
  if (hasCodFee) summaryRowCount++
  summaryRowCount += taxOnTop.length
  const SUMMARY_H = summaryRowCount * summaryRowH + TOTAL_BAR_H

  // Bottom limit for flowing content: leave room for the seller/footer/barcode zones.
  const FOOTER_H = 28
  const BAR_ZONE_H = 52
  const SELLER_BLOCK_H = 90 // seller details + handling instructions + rule/padding
  const CONTENT_BOTTOM = PAGE_H - FOOTER_H - BAR_ZONE_H - SELLER_BLOCK_H

  // Abroad a figure too long for its column prints smaller instead of breaking onto a second line.
  function figure(value: string, x: number, atY: number, width: number, size: number, align: 'center' | 'right') {
    if (!india) doc.fontSize(fittedSize(doc, value, width, size))
    doc.text(value, x, atY, { width, align, lineBreak: false })
    doc.fontSize(size)
  }

  // Two-line column header — repeated at the top of the items table on every page.
  function drawItemsHeader(atY: number): number {
    box(doc, ML + 1, atY, CW - 2, COL_HDR_H, '#e8f5c8')
    doc.font('Helvetica-Bold').fontSize(6.5).fillColor(GREEN_DARK)
    const hdrY1 = atY + 3
    const hdrY2 = atY + 12
    // row 1
    doc.text(t('packingSlip.product'), tblX + COL_IMG, hdrY1, { width: COL_PROD, lineBreak: false })
    if (gst) {
      doc.text('HSN/', tblX + COL_IMG + COL_PROD, hdrY1, { width: COL_HSN, align: 'center', lineBreak: false })
      doc.text('GST', tblX + COL_IMG + COL_PROD + COL_HSN, hdrY1, { width: COL_GST, align: 'center', lineBreak: false })
    }
    doc.text(t('packingSlip.qty'), tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST, hdrY1, {
      width: COL_QTY,
      align: 'center',
      lineBreak: false,
    })
    doc.text(t('packingSlip.rate'), tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY, hdrY1, {
      width: COL_RATE,
      align: 'right',
      lineBreak: false,
    })
    doc.text(t('packingSlip.disc'), tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY + COL_RATE, hdrY1, {
      width: COL_DISC,
      align: 'center',
      lineBreak: false,
    })
    doc.text(t('packingSlip.amount'), tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY + COL_RATE + COL_DISC, hdrY1, {
      width: COL_AMT,
      align: 'right',
      lineBreak: false,
    })
    // row 2: without GST a price has no tax to include
    if (gst) {
      doc.text(t('packingSlip.inclTax'), tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY + COL_RATE + COL_DISC, hdrY2, {
        width: COL_AMT,
        align: 'right',
        lineBreak: false,
      })
      doc.text('SAC', tblX + COL_IMG + COL_PROD, hdrY2, { width: COL_HSN, align: 'center', lineBreak: false })
      doc.text('%', tblX + COL_IMG + COL_PROD + COL_HSN, hdrY2, { width: COL_GST, align: 'center', lineBreak: false })
      doc.text(t('packingSlip.inclTax'), tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY, hdrY2, {
        width: COL_RATE,
        align: 'right',
        lineBreak: false,
      })
    }
    doc.text('%', tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY + COL_RATE, hdrY2, {
      width: COL_DISC,
      align: 'center',
      lineBreak: false,
    })
    return atY + COL_HDR_H
  }

  // ── ORDER ITEMS: section title band + first-page column header ────────────────
  box(doc, ML, y, CW, HDR_ROW_H, LIGHT_BG)
  doc.rect(ML, y, CW, HDR_ROW_H).lineWidth(0.5).strokeColor(RULE_COLOR).stroke()
  doc.font('Helvetica-Bold').fontSize(8).fillColor(GREEN_DARK)
  doc.text(t('packingSlip.items'), ML + 8, y + 6, { lineBreak: false })

  let iy = y + HDR_ROW_H
  let segTop = iy // top of the current page's row segment (for the border box)
  iy = drawItemsHeader(iy)

  // Close the current page's table border around [segTop .. iy].
  function closeItemsSegment() {
    doc
      .rect(ML, segTop, CW, iy - segTop)
      .lineWidth(0.5)
      .strokeColor(RULE_COLOR)
      .stroke()
  }

  for (let i = 0; i < order.items.length; i++) {
    const item = order.items[i]
    const rowH = rowHeights[i]
    const imgBuf = imageBufs[i]

    // Page-break BEFORE the row so a row is never split across pages.
    if (iy + rowH > CONTENT_BOTTOM) {
      closeItemsSegment()
      doc.font('Helvetica').fontSize(6).fillColor(TEXT_MUTED)
      doc.text(t('packingSlip.continued'), ML, iy + 2, { width: CW, align: 'center', lineBreak: false })
      doc.addPage()
      iy = HEADER_H + 8
      segTop = iy
      iy = drawItemsHeader(iy)
    }

    const isWL = item.buy_mode === 'weight' || item.buy_mode === 'length'
    const unitLabel = paperUnit(item.buy_unit, india, units)
    const count = Number(item.quantity)
    const qtyStr = item.is_service
      ? units ? quantity(count) : String(count)
      : isWL
        ? `${units ? quantity(count, 3) : count.toFixed(3)} ${unitLabel}`
        : `${units ? quantity(Math.round(count)) : Math.round(count)} ${unitLabel}`

    // MRP is per piece while quantity is in selling units (a set of 10 → factor 10).
    const factor = !isWL && Number(item.sell_unit_factor) > 0 ? Number(item.sell_unit_factor) : 1
    const hasMrp = item.mrp != null && item.mrp > 0
    let discPct = 0
    if (hasMrp && item.quantity > 0) {
      const mrpTotal = item.mrp! * item.quantity * factor
      discPct = mrpTotal > item.total_price ? ((mrpTotal - item.total_price) / mrpTotal) * 100 : 0
    } else if (item.discount_amount && item.discount_amount > 0) {
      const gross = item.total_price + item.discount_amount
      discPct = gross > 0 ? (item.discount_amount / gross) * 100 : 0
    }
    // An MRP with no markdown is a real 0% — show it rather than leave the column looking unfilled.
    const discStr = discPct >= 0.01 ? paperPercent(discPct, 1, numbers) : hasMrp || item.discount_amount != null ? paperPercent(0, 0, numbers) : ''

    // Rate per selling unit, before discount.
    const rateInclTax = hasMrp
      ? item.mrp! * factor
      : item.quantity > 0
        ? (item.total_price + Number(item.discount_amount || 0)) / item.quantity
        : item.unit_price
    const gstStr = item.gst_rate ? `${item.gst_rate}%` : ''

    // Thumbnail
    if (imgBuf) {
      try {
        doc.image(imgBuf, tblX, iy + 4, { width: IMG_SIZE, height: IMG_SIZE })
      } catch {
        /* image render failed */
      }
    } else if (!item.is_service) {
      doc
        .rect(tblX, iy + 4, IMG_SIZE, IMG_SIZE)
        .lineWidth(0.3)
        .strokeColor('#dddddd')
        .stroke()
    }

    // Product name (wrapping)
    doc.font('Helvetica').fontSize(8).fillColor(TEXT_DARK)
    doc.text(item.product_name, tblX + COL_IMG, iy + 4, { width: COL_PROD, lineBreak: true })

    if (item.variant_name) {
      const afterName = doc.y + 2
      doc.font('Helvetica').fontSize(7).fillColor(TEXT_MUTED)
      doc.text(item.variant_name, tblX + COL_IMG + 4, afterName, { width: COL_PROD - 4, lineBreak: false })
    }

    const conv = conversionText(item, t, conversionWords)
    if (conv) {
      const afterPrev = doc.y + 2
      doc.font('Helvetica-Bold').fontSize(7).fillColor(TEXT_DARK)
      doc.text(conv, tblX + COL_IMG + 4, afterPrev, { width: COL_PROD - 4, lineBreak: false })
    }

    // Right-side columns — vertically centred
    const midY = iy + Math.floor(rowH / 2) - 5
    doc.font('Helvetica').fontSize(7.5).fillColor(TEXT_DARK)
    if (gst) {
      doc.text(item.hsn_code || '', tblX + COL_IMG + COL_PROD, midY, {
        width: COL_HSN,
        align: 'center',
        lineBreak: false,
      })
      doc.text(gstStr, tblX + COL_IMG + COL_PROD + COL_HSN, midY, { width: COL_GST, align: 'center', lineBreak: false })
    }
    figure(qtyStr, tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST, midY, COL_QTY, 7.5, 'center')
    // Rate per piece (the unit stock is counted in); the note below gives the total pieces.
    figure(rs(rateInclTax / factor), tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY, midY, COL_RATE, 7.5, 'right')
    // What the rate is for: pieces in a set/box (with the per-piece rate), or the length/weight unit.
    const rateNote =
      factor > 1
        ? t('packingSlip.pieces', { count: units ? quantity(count * factor) : String(Number((count * factor).toFixed(3))) })
        : isWL
          ? t('packingSlip.per', { unit: unitLabel })
          : ''
    if (rateNote) {
      doc.font('Helvetica').fontSize(6.5).fillColor(TEXT_MUTED)
      doc.text(rateNote, tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY, midY + 10, { width: COL_RATE, align: 'right', lineBreak: false })
      doc.font('Helvetica').fontSize(7.5).fillColor(TEXT_DARK)
    }
    doc.text(discStr, tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY + COL_RATE, midY, {
      width: COL_DISC,
      align: 'center',
      lineBreak: false,
    })
    doc.font('Helvetica-Bold').fontSize(7.5)
    figure(rs(item.total_price), tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY + COL_RATE + COL_DISC, midY, COL_AMT, 7.5, 'right')

    iy += rowH
    hRule(doc, tblX, iy, tblX + CW - 16, '#eeeeee', 0.3)
  }

  // Keep the summary + TOTAL bar together: if they won't fit under the last rows,
  // close this page's table and move the whole block to a fresh page.
  if (iy + SUMMARY_H > CONTENT_BOTTOM) {
    closeItemsSegment()
    doc.addPage()
    iy = HEADER_H + 8
    segTop = iy
    iy = drawItemsHeader(iy)
  }

  // ── Summary rows ──────────────────────────────────────────────────────────────
  const summaryLabelX = tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY
  const summaryLabelW = COL_RATE + COL_DISC - 4
  const summaryAmtX = tblX + COL_IMG + COL_PROD + COL_HSN + COL_GST + COL_QTY + COL_RATE + COL_DISC
  const summaryAmtW = COL_AMT

  function summaryRow(label: string, value: string, bold = false, color = TEXT_MID) {
    hRule(doc, ML + 1, iy, ML + CW - 1, '#eeeeee', 0.3)
    doc
      .font(bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(7.5)
      .fillColor(color)
    doc.text(label, summaryLabelX, iy + 3, { width: summaryLabelW, align: 'right', lineBreak: false })
    figure(value, summaryAmtX, iy + 3, summaryAmtW, 7.5, 'right')
    iy += summaryRowH
  }

  if (hasTax) {
    const taxable = order.taxable_amount ?? order.items.reduce((s, it) => s + (it.taxable_amount ?? 0), 0)
    summaryRow(t('packingSlip.taxableAmount'), rs(taxable))
    if (isIgst) {
      summaryRow('IGST', rs(order.igst_amount || 0))
    } else {
      summaryRow('CGST', rs(order.cgst_amount || 0))
      summaryRow('SGST', rs(order.sgst_amount || 0))
    }
  }
  if (hasOrderDiscount) summaryRow(t('packingSlip.discount'), `-${rs(order.discount_amount!)}`, false, '#166534')
  if (hasBizDiscount) summaryRow(t('packingSlip.businessDiscount'), `-${rs(order.business_discount_amount!)}`, false, '#166534')
  if (hasShipping) summaryRow(t('packingSlip.delivery'), rs(order.shipping_amount!))
  if (hasCodFee) summaryRow(t('page.codFee'), rs(order.cod_fee_amount!))
  for (const l of taxOnTop) summaryRow(taxLineName(l, text.locale), rs(l.amount))

  // Total bar (flows right after the summary rows)
  const totalBarY = iy
  box(doc, ML + 1, totalBarY, CW - 2, TOTAL_BAR_H, GREEN_MAIN)
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#ffffff')
  doc.text(t('packingSlip.total'), tblX, totalBarY + 7, { width: CW - 16 - COL_AMT - 4, align: 'right', lineBreak: false })
  figure(rs(order.total_amount), summaryAmtX, totalBarY + 7, summaryAmtW, 9, 'right')
  iy += TOTAL_BAR_H

  // Close the final page's table border around all rows + summary on this page.
  closeItemsSegment()

  y = iy + 14

  // ── Seller details + handling instructions ───────────────────────────────────
  hRule(doc, ML, y, ML + CW, GREEN_MID, 1)
  y += 12

  const INFO_COL_W = Math.floor(CW * 0.55)
  const INFO_COL2_X = ML + INFO_COL_W + 16

  const infoStartY = y
  doc.font('Helvetica-Bold').fontSize(8).fillColor(GREEN_DARK)
  doc.text(t('packingSlip.seller'), ML, y, { lineBreak: false })
  y += 11
  doc.font('Helvetica').fontSize(7.5).fillColor(TEXT_MID)

  if (store.name) {
    doc.text(store.name, ML, y, { width: INFO_COL_W, lineBreak: false })
    y += 10
  }
  if (storeAddress) {
    doc.text(storeAddress, ML, y, { width: INFO_COL_W })
    y = doc.y + 2
  }
  if (store.phone) {
    doc.text(t('packingSlip.phone', { phone: store.phone }), ML, y, { width: INFO_COL_W, lineBreak: false })
    y += 10
  }
  const sellerLine2Parts: string[] = []
  if (store.email) sellerLine2Parts.push(t('packingSlip.email', { email: store.email }))
  if (gst && store.gstin) sellerLine2Parts.push(`GSTIN: ${store.gstin}`)
  if (sellerLine2Parts.length) {
    doc.text(sellerLine2Parts.join('   |   '), ML, y, { width: INFO_COL_W, lineBreak: false })
  }

  doc.font('Helvetica-Bold').fontSize(8).fillColor(GREEN_DARK)
  doc.text(t('packingSlip.handling'), INFO_COL2_X, infoStartY, { width: CW - INFO_COL_W - 16, lineBreak: false })
  doc.font('Helvetica').fontSize(8).fillColor(TEXT_MID)
  doc.text(t('packingSlip.handlingText'), INFO_COL2_X, infoStartY + 11, {
    width: CW - INFO_COL_W - 16,
  })

  // ── Footer + barcode ─────────────────────────────────────────────────────────
  const footerY = PAGE_H - FOOTER_H
  const barZoneY = footerY - BAR_ZONE_H

  box(doc, 0, barZoneY, PAGE_W, BAR_ZONE_H, '#ffffff')
  hRule(doc, ML, barZoneY + 4, ML + CW, '#dddddd', 0.5)

  if (barBuf) {
    const barW = 220
    const barH = 38
    try {
      doc.image(barBuf, Math.floor((PAGE_W - barW) / 2), barZoneY + 7, { width: barW, height: barH })
    } catch {
      /* barcode render failed */
    }
  }

  box(doc, 0, footerY, PAGE_W, FOOTER_H, GREEN_DARK)
  const footerParts = [
    t('packingSlip.thanks', { name: store.name }),
    store.web,
    store.email ? t('packingSlip.questions', { email: store.email }) : null,
  ]
    .filter(Boolean)
    .join('   —   ')
  doc.font('Helvetica').fontSize(7.5).fillColor(TEXT_LIGHT)
  doc.text(footerParts, ML, footerY + 9, { width: CW, align: 'center', lineBreak: false })
}

// The slip goes in the parcel: its words and line names are in the buyer's language, or in English where that
// language's font is not installed (readable, where the script would print blank).
async function prepare(order: PackingSlipOrder, fonts: ScriptFont[]): Promise<{ order: PackingSlipOrder; text: DocText }> {
  const locale = drawableLocale(documentLocale(order), fonts)
  const [text, names] = await Promise.all([docText(locale), nameTranslations(order.items.map(i => i.product_name), locale)])
  if (!names.size) return { order, text }
  const items = order.items.map(i => ({ ...i, product_name: withLocalName(i.product_name, i.product_name, names) }))
  return { order: { ...order, items }, text }
}

const fontsFor = (orders: PackingSlipOrder[], store: StoreSettings) =>
  scriptFonts([...new Set(orders.flatMap(o => scriptsIn(documentLocale(o), [o, store])))])

// The fonts are chosen from the slip as printed: a paid service's name can be the only text in its script.
export async function generatePackingSlipPDF(row: PackingSlipOrder, store: StoreSettings): Promise<Buffer> {
  const order = await withSlipExtras(row)
  const fonts = await fontsFor([order], store)
  const page = await prepare(order, fonts)
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: true })
    applyScriptFonts(doc, fonts)
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
    renderPage(doc, page.order, store, page.text)
      .then(() => doc.end())
      .catch(reject)
  })
}

export async function generateBulkPackingSlipPDF(rows: PackingSlipOrder[], store: StoreSettings): Promise<Buffer> {
  const orders: PackingSlipOrder[] = []
  for (const row of rows) orders.push(await withSlipExtras(row))
  const fonts = await fontsFor(orders, store)
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false })
    applyScriptFonts(doc, fonts)
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    async function renderAll() {
      for (let i = 0; i < orders.length; i++) {
        const page = await prepare(orders[i], fonts)
        doc.addPage()
        await renderPage(doc, page.order, store, page.text)
      }
      doc.end()
    }

    renderAll().catch(reject)
  })
}
