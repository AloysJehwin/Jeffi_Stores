/**
 * Shared 4×6" Delhivery-style shipping-label PDF builder.
 *
 * Extracted from the single-order label route so it can be reused for bulk label
 * generation (one label per AWB in a pickup request, merged into a single PDF).
 * pdfkit is loaded via the eval('require') workaround used across the PDF libs.
 * Route files can't export non-handler symbols, hence this lib.
 */
import 'server-only'
import { round2 } from '@/lib/catalog/gst'
import { storeAddressLine, storeSignature } from '@/lib/catalog/brand'
import { tenantLogoBuffer } from '@/lib/documents/store-logo'
import { assetPath } from '@/lib/shared/paths'
import { code128Widths } from '@/lib/documents/label-codes'
import { DOT_PT, barModuleDots } from '@/lib/documents/label-layout'
import { ellipsize, wrapText } from '@/lib/documents/label-text'
import { printAtActualSize } from '@/lib/documents/print-scaling'
import { applyScriptFonts, scriptFonts, scriptsIn } from '@jeffi/i18n/pdf-fonts'

const PDFDocument = eval('require')('pdfkit')

export interface LabelItem {
  name: string
  qty: number
  price: number
  total: number
}

export interface LabelInput {
  /** Delhivery packing-slip package object (or {} when unavailable). */
  pkg: any
  awb: string
  /** Order row: order_number, total_amount, address fields, full_name. */
  orderRow: any
  items: LabelItem[]
  /** 1-based page position + total, for the footer. */
  pageNum?: number
  pageCount?: number
}

/**
 * Code 128 centred in `width`, in whole 203 dpi dots with its quiet zones inside the box.
 * Draws nothing when the text would need bars thinner than two dots.
 */
function drawBarcode(doc: any, text: string, x: number, y: number, width: number, height: number) {
  const widths = code128Widths(text.replace(/[^\x20-\x7E]/g, ''))
  if (!text || !widths) return
  const modules = widths.reduce((a, b) => a + b, 0)
  const m = barModuleDots(modules, Math.floor(width / DOT_PT), 0)
  if (!m) return
  let at = Math.round((x + (width - modules * m * DOT_PT) / 2) / DOT_PT)
  const top = Math.round(y / DOT_PT) * DOT_PT
  widths.forEach((w, i) => {
    if (i % 2 === 0) doc.rect(at * DOT_PT, top, w * m * DOT_PT, height)
    at += w * m
  })
  doc.fill('#000')
}

/** Draw one 4×6 label onto an existing pdfkit doc (assumes the current page is 288×432). */
async function drawLabelPage(doc: any, input: LabelInput): Promise<void> {
  const { pkg, awb, orderRow, items } = input
  const M = 6
  const W = 4 * 72
  const H = 6 * 72
  const p = 7
  const BW = W - M * 2
  const BH = H - M * 2
  const inner = BW - p * 2

  const sortCode: string = pkg.sort_code || pkg.st || ''
  const destPin: string = String(pkg.pin || orderRow.postal_code || '')
  const consigneeName: string = pkg.name || orderRow.full_name || ''
  const addrFromDB: string = [
    orderRow.address_line1,
    orderRow.address_line2,
    orderRow.landmark,
    orderRow.city,
    orderRow.state,
  ]
    .filter(Boolean)
    .join(', ')
  const consigneeAdd: string = pkg.add || addrFromDB
  const sellerName: string = pkg.sname || (await storeSignature()).name
  // Only this store's own address: another store's would send returns to the wrong place.
  const sellerAdd: string = pkg.sadd || (await storeAddressLine())
  const invoiceNo: string = String(pkg.oid || pkg.order || orderRow.order_number || '')
  const codAmount: number = parseFloat(pkg.cod || '0')
  const totalAmount: string = String(
    pkg.total_amount ||
      pkg.amount ||
      (codAmount > 0 ? codAmount.toFixed(2) : String(round2(Number(orderRow.total_amount))))
  )
  const now = new Date()
  const timeZone = 'Asia/Kolkata'
  const dateStr = now
    .toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone })
    .replace(/ /g, '-')
  const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone })

  const write = (
    text: string,
    x: number,
    y: number,
    width: number,
    size: number,
    bold = false,
    align: 'left' | 'center' | 'right' = 'left'
  ) => {
    doc
      .font(bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(size)
      .fillColor('#000')
      .text(ellipsize((text ?? '').replace(/\s+/g, ' ').trim(), width, size, bold), x, y, {
        width,
        align,
        lineBreak: false,
      })
  }
  const line = (x1: number, y1: number, x2: number, y2: number, lw = 0.75) =>
    doc.moveTo(x1, y1).lineTo(x2, y2).lineWidth(lw).strokeColor('#000').stroke()
  const hline = (yy: number) => line(M, yy, M + BW, yy)

  doc.rect(M, M, BW, BH).lineWidth(1).strokeColor('#000').stroke()

  let y = M

  const sellerLogo = await tenantLogoBuffer()
  let nameX = M + p
  if (sellerLogo) {
    try {
      doc.image(sellerLogo, M + p, y + 5, { fit: [20, 20] })
      nameX += 24
    } catch {
      /* unreadable logo — the seller name stands alone */
    }
  }
  const carrierH = 18
  const carrierW = Math.round(carrierH * (3246 / 546))
  write(sellerName, nameX, y + 10, M + BW - p - carrierW - 6 - nameX, 10, true)
  try {
    doc.image(assetPath('delhivery-logo.png'), M + BW - carrierW - p, y + 6, { width: carrierW, height: carrierH })
  } catch {
    write('DELHIVERY', M + BW - carrierW - p, y + 8, carrierW, 15, true, 'right')
  }
  y += 30
  hline(y)

  // ── AWB: the barcode the courier scans ──
  const awbBarH = 54
  drawBarcode(doc, awb, M + p, y + 6, inner, awbBarH)
  const underBars = y + 6 + awbBarH + 5
  write(destPin, M + p, underBars + 1, 40, 9)
  write(`AWB# ${awb}`, M + p + 42, underBars + 0.5, inner - 128, 9.5, true, 'center')
  write(sortCode, M + BW - p - 84, underBars - 1, 84, 12, true, 'right')
  y = underBars + 16
  hline(y)

  // ── Ship to + payment ──
  const row3H = 122
  const colX = M + Math.round(BW * 0.65)
  const addrW = colX - M - p * 2
  line(colX, y, colX, y + row3H)
  write('SHIP TO', M + p, y + 5, addrW, 7, true)
  let at = y + 15
  for (const text of wrapText(consigneeName, addrW, 11, true, 2).lines) {
    write(text, M + p, at, addrW, 11, true)
    at += 13
  }
  at += 2
  const address = consigneeAdd
    .split(/[\n,]/)
    .map((s: string) => s.trim())
    .filter(s => s && s.toLowerCase() !== consigneeName.trim().toLowerCase() && s !== destPin)
    .join(', ')
  // The whole address must print, so it wraps and then shrinks to the room above the PIN.
  const pinY = y + row3H - 17
  let size = 9
  let wrapped = wrapText(address, addrW, size, false, Math.max(1, Math.floor((pinY - at) / (size * 1.18))))
  while (wrapped.hidden && size > 6) {
    size -= 0.5
    wrapped = wrapText(address, addrW, size, false, Math.max(1, Math.floor((pinY - at) / (size * 1.18))))
  }
  for (const text of wrapped.lines) {
    write(text, M + p, at, addrW, size)
    at += size * 1.18
  }
  write(`PIN - ${destPin}`, M + p, pinY + 2, addrW, 12, true)

  const rX = colX + p
  const rW = M + BW - colX - p * 2
  const rightRule = (yy: number) => line(colX, yy, M + BW, yy, 0.4)
  write(codAmount > 0 ? 'COD - Surface' : 'Pre-paid - Surface', rX, y + 6, rW, 8.5, true)
  if (totalAmount) write(`INR ${totalAmount}`, rX, y + 21, rW, 13, true)
  rightRule(y + 42)
  write('Date', rX, y + 48, rW, 8, true)
  write(dateStr, rX, y + 60, rW, 8)
  write(timeStr, rX, y + 71, rW, 8)
  rightRule(y + 86)
  write('Inv#', rX, y + 92, rW, 8, true)
  wrapText(invoiceNo, rW, 7, false, 2).lines.forEach((text, i) => write(text, rX, y + 104 + i * 8, rW, 7))
  y += row3H
  hline(y)

  // ── Order barcode, across the full width so its bars stay printable ──
  const orderBarH = 28
  write(`Seller: ${sellerName}`, M + p, y + 4, inner, 7, true)
  drawBarcode(doc, invoiceNo, M + p, y + 14, inner, orderBarH)
  write(invoiceNo, M + p, y + 14 + orderBarH + 2, inner, 7, false, 'center')
  y += 14 + orderBarH + 12
  hline(y)

  // ── Items table ──
  const colName = M + p
  const nameW = BW * 0.5
  const colQty = M + BW * 0.54
  const qtyW = 24
  const colPrice = M + BW * 0.65
  const priceW = 46
  const colTotal = M + BW * 0.82
  const totalW = M + BW - p - colTotal

  write('Product Name', colName, y + 4, nameW, 7, true)
  write('Qty.', colQty, y + 4, qtyW, 7, true, 'right')
  write('Price', colPrice, y + 4, priceW, 7, true, 'right')
  write('Total', colTotal, y + 4, totalW, 7, true, 'right')
  y += 15
  hline(y)

  const footerH = 24
  const footerY = M + BH - footerH
  const ROW = 11
  const TOTAL_ROW_H = 16
  const rowsTop = y + 4
  const maxRows = Math.max(1, Math.floor((footerY - rowsTop - TOTAL_ROW_H) / ROW))

  const list: LabelItem[] =
    items.length > 0
      ? items
      : [{ name: pkg.prd || 'Goods', qty: 1, price: Number(totalAmount) || 0, total: Number(totalAmount) || 0 }]

  const overflow = list.length > maxRows
  const shown = overflow ? list.slice(0, maxRows - 1) : list
  // Names wrap onto a second line while there is room for all of them.
  const nameLines = shown.length * 2 <= maxRows ? 2 : 1
  let ry = rowsTop
  for (const it of shown) {
    const names = wrapText(it.name || '-', nameW, 7, false, nameLines).lines
    names.forEach((text, i) => write(text, colName, ry + i * 8.5, nameW, 7))
    write(String(it.qty), colQty, ry, qtyW, 7, false, 'right')
    write(round2(it.price).toFixed(2), colPrice, ry, priceW, 7, false, 'right')
    write(round2(it.total).toFixed(2), colTotal, ry, totalW, 7, false, 'right')
    ry += ROW + (names.length - 1) * 8.5
  }
  if (overflow) {
    const moreCount = list.length - shown.length
    write(`… and ${moreCount} more item${moreCount !== 1 ? 's' : ''}`, colName, ry, nameW + qtyW, 7)
  }

  // Grand total must match the app's order.total_amount (GST + shipping/COD inclusive,
  // discount-adjusted) — NOT a sum of line total_price (which is pre-GST and omits shipping/COD).
  // totalAmount already resolves from pkg.total_amount/amount/cod/orderRow.total_amount above.
  const grand = Number(totalAmount) || (items.length > 0 ? items.reduce((s, it) => s + (Number(it.total) || 0), 0) : 0)
  const totalRowY = footerY - TOTAL_ROW_H
  line(colPrice, totalRowY, M + BW - p, totalRowY, 0.4)
  write('Total', colName, totalRowY + 4, colPrice - colName - 6, 8, true, 'right')
  write(`INR ${round2(grand).toFixed(2)}`, colPrice, totalRowY + 4, M + BW - p - colPrice, 8, true, 'right')

  hline(footerY)
  const pageStr = input.pageCount && input.pageCount > 1 ? `Page ${input.pageNum} of ${input.pageCount}` : 'Page 1 of 1'
  const returnW = BW * 0.8 - p
  if (sellerAdd) {
    wrapText(`Return Address: ${sellerAdd}`, returnW, 6.5, false, 2).lines.forEach((text, i) =>
      write(text, M + p, footerY + 5 + i * 8, returnW, 6.5)
    )
  }
  write(pageStr, M + BW * 0.8, footerY + 5, BW * 0.2 - p, 6.5, false, 'right')
}

const PAGE: [number, number] = [4 * 72, 6 * 72]

// The carrier's wording stays English; a name or address typed in an Indian script is drawn in its own font.
const fontsFor = (labels: { pkg: any; orderRow: any; items: LabelItem[] }[]) =>
  scriptFonts(scriptsIn('en', labels.map(l => [l.pkg, l.orderRow, l.items])))

/** Single-label 4×6 PDF. */
export async function buildLabelPDF(pkg: any, awb: string, orderRow: any, items: LabelItem[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: PAGE, margin: 0, autoFirstPage: true })
  printAtActualSize(doc)
  applyScriptFonts(doc, await fontsFor([{ pkg, orderRow, items }]))
  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  await drawLabelPage(doc, { pkg, awb, orderRow, items })
  doc.end()
  return done
}

/** Merge many labels into one PDF — one 4×6 page per label. */
export async function buildMergedLabelsPDF(labels: LabelInput[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: PAGE, margin: 0, autoFirstPage: false })
  printAtActualSize(doc)
  applyScriptFonts(doc, await fontsFor(labels))
  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  const total = labels.length
  for (let i = 0; i < total; i++) {
    doc.addPage({ size: PAGE, margin: 0 })
    await drawLabelPage(doc, { ...labels[i], pageNum: i + 1, pageCount: total })
  }
  doc.end()
  return done
}
