// Document add-ons: standalone charges (packing, delivery, an installation visit) that any quotation,
// invoice or cash sale can take as a line. Client-safe; the database side is addons.ts.
import { round2 } from '@/lib/catalog/gst'
import { ADDON_GST_SLABS } from '@/lib/catalog/product-addons-shared'

/**
 * `items`: billed at the GST of the goods on the same document (highest rate among its product lines),
 * as packing or freight charged by the supplier of the goods is part of their value (CGST Act s.15(2),
 * composite supply s.2(30)). `own`: its own SAC and rate, for a service sold on its own.
 */
export type DocumentAddonTaxMode = 'items' | 'own'

export interface DocumentAddon {
  id: string
  name: string
  description: string | null
  sac_code: string | null
  gst_rate: number
  tax_mode: DocumentAddonTaxMode
  /** Per unit; GST-inclusive when price_includes_gst. */
  price: number
  price_includes_gst: boolean
  unit: string
  is_active: boolean
  sort_order: number
}

/** What a create or update sends; id and timestamps are the server's. */
export type DocumentAddonInput = Omit<DocumentAddon, 'id'>

export const DOCUMENT_ADDON_DEFAULT_SAC = '9987'
export const DOCUMENT_ADDON_DEFAULT_GST = 18
export const DOCUMENT_ADDON_NAME_MAX = 120
export const DOCUMENT_ADDON_UNIT_MAX = 10 // order_items.buy_unit is varchar(10)
export const DOCUMENT_ADDON_MAX = 200

const num = (v: unknown, d = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : d
}

/** The unit of a paid service that names none: India's trade word, elsewhere the one goods carry. */
export const blankAddonUnit = (india: boolean) => (india ? 'NOS' : 'UNIT')

export function blankDocumentAddon(india = true): DocumentAddonInput {
  return {
    name: '',
    description: null,
    sac_code: DOCUMENT_ADDON_DEFAULT_SAC,
    gst_rate: DOCUMENT_ADDON_DEFAULT_GST,
    tax_mode: 'items',
    price: 0,
    price_includes_gst: true,
    unit: blankAddonUnit(india),
    is_active: true,
    sort_order: 0,
  }
}

/** A row or request body as a DocumentAddonInput; unknown fields dropped, types coerced. */
export function normaliseDocumentAddon(raw: unknown, india = true): DocumentAddonInput {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  return {
    name: str(r.name),
    description: str(r.description) || null,
    sac_code: str(r.sac_code) || null,
    gst_rate: num(r.gst_rate, DOCUMENT_ADDON_DEFAULT_GST),
    tax_mode: r.tax_mode === 'own' ? 'own' : 'items',
    price: num(r.price),
    price_includes_gst: r.price_includes_gst !== false,
    unit: str(r.unit).toUpperCase() || blankAddonUnit(india),
    is_active: r.is_active !== false,
    sort_order: Math.trunc(num(r.sort_order)),
  }
}

/** First problem as an i18n key under `admin.commerce.documentAddons.errors`, or null. */
export function documentAddonError(a: DocumentAddonInput): string | null {
  if (!a.name) return 'nameRequired'
  if (a.name.length > DOCUMENT_ADDON_NAME_MAX) return 'nameTooLong'
  if (!(a.price >= 0) || a.price > 10_000_000) return 'price'
  if (!(a.gst_rate >= 0 && a.gst_rate <= 40)) return 'gstRate'
  if (a.sac_code && !/^\d{4,8}$/.test(a.sac_code)) return 'sacCode'
  if (a.tax_mode === 'own' && !a.sac_code) return 'sacRequired'
  if (!a.unit || a.unit.length > DOCUMENT_ADDON_UNIT_MAX) return 'unit'
  return null
}

/** Slabs to offer, plus a stored off-slab rate so it is not silently lost. */
export function gstSlabsWith(rate: number): number[] {
  const slabs: number[] = [...ADDON_GST_SLABS]
  return Number.isFinite(rate) && !slabs.includes(rate) ? [...slabs, rate].sort((a, b) => a - b) : slabs
}

/** The bits of a document line the tax rule reads. */
export interface TaxedLine {
  product_id?: string | null
  hsn_code?: string | null
  gst_rate?: number | string | null
}

/** The goods line an `items` add-on follows: the highest GST rate among product lines, first on a tie. */
export function principalTax(lines: readonly TaxedLine[]): { gst_rate: number; hsn_code: string | null } | null {
  let best: { gst_rate: number; hsn_code: string | null } | null = null
  for (const l of lines) {
    if (!l.product_id) continue
    const rate = num(l.gst_rate, NaN)
    if (!Number.isFinite(rate)) continue
    if (!best || rate > best.gst_rate) best = { gst_rate: rate, hsn_code: l.hsn_code?.trim() || null }
  }
  return best
}

/** The SAC/HSN and rate a new line of this add-on takes on a document with these lines. */
export function documentAddonTax(
  a: Pick<DocumentAddon, 'tax_mode' | 'gst_rate' | 'sac_code'>,
  lines: readonly TaxedLine[]
): { gst_rate: number; hsn_code: string | null; followsItems: boolean } {
  const p = a.tax_mode === 'items' ? principalTax(lines) : null
  if (p) return { ...p, hsn_code: p.hsn_code ?? a.sac_code, followsItems: true }
  return { gst_rate: num(a.gst_rate, DOCUMENT_ADDON_DEFAULT_GST), hsn_code: a.sac_code, followsItems: false }
}

/**
 * Unit price as a document line holds it: GST-inclusive when the document charges GST. An ex-GST
 * add-on price is grossed up at the rate the line takes.
 */
export function documentAddonUnitPrice(a: Pick<DocumentAddon, 'price' | 'price_includes_gst'>, rate: number, gstEnabled: boolean): number {
  const price = num(a.price)
  if (!gstEnabled || a.price_includes_gst) return round2(price)
  return round2(price * (1 + rate / 100))
}
