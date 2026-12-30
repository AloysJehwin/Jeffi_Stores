// What each label type prints. Client-safe: the PDF renderer and the preview share it.
import { labelPrice, type LabelCodes, type LabelContent, type LabelRow } from '@/lib/documents/label-layout'

export interface ProductLabelData {
  name: string
  variant_name?: string | null
  sku: string
  brand_name?: string | null
  mrp?: number | null
  price_ex_gst?: number | null
  base_price?: number | null
  gst_percentage?: number | null
  /** ISO 4217 code of the prices; rupees when unset. */
  currency?: string | null
  fragile?: boolean | null
  hazardous?: boolean | null
  flammable?: boolean | null
  showPrice?: boolean
  qrUrl?: string
  codes?: LabelCodes
}

export function productContent(p: ProductLabelData): LabelContent {
  const rows: LabelRow[] = []
  if (p.brand_name) rows.push({ text: p.brand_name, keep: 4 })
  if (p.sku) rows.push({ text: `SKU: ${p.sku}`, keep: 8, lines: 3, repeats: p.sku })
  return {
    title: p.name,
    subtitle: p.variant_name,
    rows,
    price: p.showPrice !== false ? labelPrice(p) : null,
    warnings: [
      ...(p.flammable ? ['FLAMMABLE'] : []),
      ...(p.hazardous ? ['HAZARDOUS'] : []),
      ...(p.fragile ? ['FRAGILE'] : []),
    ],
    barcode: p.sku,
    qr: p.qrUrl || p.sku,
    codes: p.codes,
  }
}

interface StockPriceData {
  mrp?: number | null
  basePrice?: number | null
  priceExGst?: number | null
  gstPercentage?: number | null
  /** ISO 4217 code of the prices; rupees when unset. */
  currency?: string | null
  showPrice?: boolean
}

const stockPrice = (d: StockPriceData) =>
  d.showPrice
    ? labelPrice({ mrp: d.mrp, base_price: d.basePrice, price_ex_gst: d.priceExGst, gst_percentage: d.gstPercentage, currency: d.currency })
    : null

export interface BatchLabelData extends StockPriceData {
  batchId?: string
  productName: string
  variantName?: string | null
  sku?: string | null
  lotNumber?: string | null
  manufactureDate?: string | null
  expiryDate?: string | null
  quantity?: number | null
  qrUrl?: string
  codes?: LabelCodes
}

export function batchContent(b: BatchLabelData): LabelContent {
  const rows: LabelRow[] = []
  if (b.lotNumber) rows.push({ text: `LOT: ${b.lotNumber}`, keep: 7, lines: 2 })
  else if (b.sku) rows.push({ text: `SKU: ${b.sku}`, keep: 7, lines: 2, repeats: b.sku })
  if (b.expiryDate) rows.push({ text: `EXP: ${b.expiryDate}`, keep: 8 })
  if (b.manufactureDate) rows.push({ text: `MFD: ${b.manufactureDate}`, keep: 3 })
  if (b.quantity != null) rows.push({ text: `QTY: ${b.quantity}`, keep: 4 })
  return {
    title: b.productName,
    subtitle: b.variantName,
    rows,
    price: stockPrice(b),
    barcode: b.lotNumber || b.sku || '',
    qr: b.qrUrl || `BATCH:${b.batchId ?? ''}`,
    codes: b.codes,
  }
}

export interface SerialLabelData extends StockPriceData {
  serialNumber: string
  productName: string
  variantName?: string | null
  sku?: string | null
  lotNumber?: string | null
  qrUrl?: string
  codes?: LabelCodes
}

export function serialContent(s: SerialLabelData): LabelContent {
  const rows: LabelRow[] = []
  if (s.sku) rows.push({ text: `SKU: ${s.sku}`, keep: 4, lines: 2 })
  if (s.lotNumber) rows.push({ text: `LOT: ${s.lotNumber}`, keep: 5, lines: 2 })
  rows.push({ text: `S/N: ${s.serialNumber || '—'}`, keep: 9, lines: 3, bold: true })
  return {
    title: s.productName,
    subtitle: s.variantName,
    rows,
    price: stockPrice(s),
    barcode: s.serialNumber,
    qr: s.qrUrl || s.serialNumber,
    codes: s.codes,
  }
}

/** One order line (or one unit of it) for the top of a parcel or inner pack. */
export interface ItemLabelData {
  productName: string
  variantName?: string | null
  sku?: string | null
  /** "10 PCS", "2 SET" */
  quantity: string
  /** "1 SET = 10 PCS" when the selling unit holds several pieces. */
  conversion?: string | null
  orderNumber: string
  /** "3/10" when printed one per unit. */
  unitOf?: string | null
  codes?: LabelCodes
}

export function itemContent(i: ItemLabelData): LabelContent {
  const rows: LabelRow[] = [{ text: `QTY: ${i.quantity}`, keep: 9, bold: true }]
  if (i.conversion) rows.push({ text: i.conversion, keep: 5 })
  if (i.unitOf) rows.push({ text: `UNIT ${i.unitOf}`, keep: 6 })
  if (i.sku) rows.push({ text: `SKU: ${i.sku}`, keep: 4, lines: 2, repeats: i.sku })
  rows.push({ text: `ORDER: ${i.orderNumber}`, keep: 7 })
  return {
    title: i.productName,
    subtitle: i.variantName,
    rows,
    barcode: i.sku || i.orderNumber,
    // Scanning it at the bench opens the order.
    qr: i.orderNumber,
    codes: i.codes,
  }
}

export interface ShelfLabelData {
  displayCode: string
  warehouseName: string
  productName?: string
  sku?: string
}

export function shelfContent(item: ShelfLabelData): LabelContent {
  const rows: LabelRow[] = []
  if (item.productName) rows.push({ text: item.productName, keep: 6, lines: 3, bold: true })
  if (item.sku) rows.push({ text: `SKU: ${item.sku}`, keep: 4, lines: 2 })
  return {
    title: item.displayCode,
    subtitle: item.warehouseName,
    rows,
    barcode: item.displayCode,
    qr: item.displayCode,
    display: true,
  }
}

/** Query of the quick-action link a QR Action label opens; the scanner resolves by id, so no SKU. */
export function scanQuery(productId: string, variantId?: string | null): string {
  const params = new URLSearchParams({ scan_pid: productId })
  if (variantId) params.set('scan_vid', variantId)
  return params.toString()
}
