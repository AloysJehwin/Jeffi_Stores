import 'server-only'
const PDFDocument = eval('require')('pdfkit')

// Size specs live in the client-safe label-sizes module (no pdfkit); re-export
// so server code has one source of truth.
import { LABEL_SIZES, MM, SHEET_STOCK, findLabelSpec, type LabelSize, type LabelSpec } from '@/lib/documents/label-sizes'
import { DOT_PT, layoutLabel, type LabelCodes, type LabelContent, type LabelLayout } from '@/lib/documents/label-layout'
import {
  batchContent,
  productContent,
  serialContent,
  shelfContent,
  type BatchLabelData,
  type ProductLabelData,
  type SerialLabelData,
  type ShelfLabelData,
} from '@/lib/documents/label-content'

export { LABEL_SIZES, type LabelSize, type LabelSpec, type LabelCodes }

export interface LabelProduct extends ProductLabelData {
  id: string
  product_id?: string
  variant_id?: string | null
  slug: string
  mrp: number | null
  price_ex_gst: number | null
  base_price: number
  gst_percentage: number
  gtin?: string | null
}

export type ShelfLabelItem = ShelfLabelData

export interface LabelBatch extends BatchLabelData {
  batchId: string
  sku: string
  lotNumber: string | null
}

export interface LabelSerial extends SerialLabelData {
  sku: string
}

function drawLabel(doc: any, layout: LabelLayout, x: number, y: number) {
  // Bars and QR modules are filled as one path so neighbouring cells leave no hairlines.
  let open = false
  const fill = () => {
    if (open) doc.fill('#000000')
    open = false
  }
  for (const op of layout.ops) {
    if (op.type === 'rect') {
      doc.rect(x + op.x * DOT_PT, y + op.y * DOT_PT, op.w * DOT_PT, op.h * DOT_PT)
      open = true
      continue
    }
    fill()
    doc
      .font(op.bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(op.sizePt)
      .fillColor(op.invert ? '#ffffff' : '#000000')
      .text(op.text, x + op.x * DOT_PT, y + op.y * DOT_PT, { lineBreak: false, baseline: 'alphabetic' })
  }
  fill()
}

function buildPdf(pageSize: [number, number] | 'A4', draw: (doc: any) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: pageSize, margin: 0, autoFirstPage: false })
    // Viewers default to "actual size": fit-to-page shrinks bars below a scannable width.
    if (doc._root?.data) doc._root.data.ViewerPreferences = doc.ref({ PrintScaling: 'None' })
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
    try {
      draw(doc)
      doc.end()
    } catch (e) {
      reject(e)
    }
  })
}

/** Lays out each distinct label once, yielding in between so a long run does not stall the server. */
async function layoutAll(contents: LabelContent[], widthMm: number, heightMm: number, padMm?: number) {
  const seen = new Map<string, LabelLayout>()
  const layouts: LabelLayout[] = []
  for (const content of contents) {
    const key = JSON.stringify(content)
    let layout = seen.get(key)
    if (!layout) {
      await new Promise(resolve => setImmediate(resolve))
      seen.set(key, (layout = layoutLabel(content, widthMm, heightMm, { padMm })))
    }
    layouts.push(layout)
  }
  return layouts
}

/** One label per page, for thermal printers. */
async function thermalPdf(contents: LabelContent[], copies: number, spec: LabelSpec): Promise<Buffer> {
  const layouts = await layoutAll(contents, spec.widthMm, spec.heightMm)
  return buildPdf([spec.widthPt, spec.heightPt], doc => {
    for (const layout of layouts) {
      for (let i = 0; i < copies; i++) {
        doc.addPage()
        drawLabel(doc, layout, 0, 0)
      }
    }
  })
}

/** A4 pages laid out on the pre-cut stock for the size. */
async function sheetPdf(contents: LabelContent[], copies: number, spec: LabelSpec): Promise<Buffer> {
  const stock = SHEET_STOCK[spec.size]
  const layouts = await layoutAll(contents, stock.labelW, stock.labelH, stock.pad)
  const all = layouts.flatMap(l => Array<LabelLayout>(copies).fill(l))
  const perPage = stock.cols * stock.rows
  return buildPdf('A4', doc => {
    all.forEach((layout, i) => {
      if (i % perPage === 0) doc.addPage()
      const x = (stock.left + (i % stock.cols) * stock.pitchX) * MM
      const y = (stock.top + Math.floor((i % perPage) / stock.cols) * stock.pitchY) * MM
      if (stock.cutGuides) {
        doc
          .rect(x, y, stock.labelW * MM, stock.labelH * MM)
          .dash(2, { space: 2 })
          .lineWidth(0.3)
          .stroke('#999999')
          .undash()
      }
      drawLabel(doc, layout, x, y)
    })
  })
}

const specOf = (size: LabelSize) => findLabelSpec(size)!

export async function generateLabelPDF(products: LabelProduct[], size: LabelSize, copies: number): Promise<Buffer> {
  return thermalPdf(products.map(productContent), copies, specOf(size))
}

export async function generateLabelSheetPDF(
  products: LabelProduct[],
  size: LabelSize,
  copies: number
): Promise<Buffer> {
  return sheetPdf(products.map(productContent), copies, specOf(size))
}

export async function generateShelfLabelPDF(items: ShelfLabelItem[], copies: number): Promise<Buffer> {
  return thermalPdf(items.map(shelfContent), copies, specOf('shelf-card'))
}

// Batch and serial labels default to 50×30 mm; the shelf card is not offered for them.
function batchSpecFor(size?: string | null): LabelSpec {
  return (size !== 'shelf-card' && findLabelSpec(size)) || specOf('30x50')
}

export function generateBatchLabelPDF(
  batches: LabelBatch[],
  copies: number,
  sheet: boolean,
  size?: string | null
): Promise<Buffer> {
  return (sheet ? sheetPdf : thermalPdf)(batches.map(batchContent), copies, batchSpecFor(size))
}

export function generateSerialLabelPDF(
  serials: LabelSerial[],
  copies: number,
  sheet: boolean,
  size?: string | null
): Promise<Buffer> {
  return (sheet ? sheetPdf : thermalPdf)(serials.map(serialContent), copies, batchSpecFor(size))
}
