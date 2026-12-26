import type { ResolvedRow } from '@/lib/channel-standard/field-maps/maps'
import type { SellableUnit } from '../catalog-load'
import { cellValue, suggestTemplateColumns, type ColumnSource, type TemplateMapping } from '../catalog-export'
import { cellText, readSheets, suggestColumns } from '../sheet'

// New JioMart listings go up only as the seller portal's Excel file, one per category (Catalog › Add Products ›
// Bulk Upload). No interface lists a product, Konnect's included. The owner uploads the portal's own empty
// template once per category, matches its columns with our fields (catalog-export.ts keeps the match per
// category), and gets it back filled. Before the download every product's missing required fields are named.
// The portal's list of rejected rows ("QC log") can be read back in.
// The column names below are the ones sellers' guides give (3P); a header we don't know is left for the owner.

const JIOMART_SYNONYMS: Record<string, string[]> = {
  marketplace_sku: ['seller sku id', 'seller sku', 'seller article id', 'sku id'],
  name: ['product title', 'product name', 'item name', 'title'],
  gtin: ['ean', 'ean code', 'ean upc', 'gtin', 'barcode'],
  hsn: ['hsn code', 'hsn'],
  mrp: ['mrp', 'maximum retail price'],
  price: ['selling price', 'offer price', 'sp'],
  net_quantity: ['net quantity', 'net qty', 'net content'],
  country_of_origin: ['country of origin'],
  manufacturer_details: ['manufacturer name and address', 'manufacturer details', 'manufacturer'],
  packer_details: ['packer name and address', 'packer details', 'packer'],
  importer_details: ['importer name and address', 'importer details', 'importer'],
  model_number: ['model number', 'model no', 'model name'],
  warranty: ['warranty', 'warranty period', 'warranty details'],
  weight_grams: ['product weight', 'weight in grams', 'weight'],
}

// BIS is an attribute the owner keeps per product; the portal asks for it on electronics.
const ATTR_HEADERS: Record<string, string[]> = { bis_number: ['bis registration number', 'bis number', 'bis certificate number', 'bis'] }

/** Our guess per template header: JioMart's usual names first, then every channel's. Unknown headers stay empty. */
export function suggestJiomartColumns(headers: string[], attributeKeys: string[] = []): { columns: Record<string, ColumnSource>; unknown: string[] } {
  const columns: Record<string, ColumnSource> = {}
  for (const [field, header] of Object.entries(suggestColumns(headers, JIOMART_SYNONYMS))) if (header) columns[header] = { field }
  for (const [key, header] of Object.entries(suggestColumns(headers.filter(h => !columns[h]), ATTR_HEADERS)))
    if (header && attributeKeys.includes(key)) columns[header] = { field: `attr:${key}` }
  for (const [header, src] of Object.entries(suggestTemplateColumns(headers.filter(h => !columns[h]), attributeKeys))) columns[header] = src
  return { columns, unknown: headers.filter(h => h && !columns[h]) }
}

export interface ProductProblems {
  key: string
  sku: string | null
  name: string
  problems: string[]
}

const EAN = /^\d{13}$/
const isImageHeader = (h: string) => /image|photo|picture/i.test(h)

/** Every product's missing required fields and JioMart's own rules (EAN of 13 digits, price not above MRP,
 *  at least one picture), before the file is made. Empty list: the file can be downloaded. */
export function jiomartListingProblems(
  units: SellableUnit[],
  mapping: Pick<TemplateMapping, 'columns'> & { required?: string[] },
  rowsFor?: (u: SellableUnit) => Map<string, ResolvedRow> | null
): ProductProblems[] {
  const required = mapping.required ?? []
  const out: ProductProblems[] = []
  for (const u of units) {
    const rows = rowsFor?.(u) ?? null
    const value = (header: string) => cellValue(u, mapping.columns[header], rows?.get(header) ?? undefined)
    const problems: string[] = []
    if (u.brandBlocked) problems.push(u.brand ? `The brand ${u.brand} is not approved for JioMart yet.` : 'The brand is not approved for JioMart yet.')
    for (const h of required) {
      if (isImageHeader(h)) continue
      const v = value(h)
      if (v == null || String(v).trim() === '') problems.push(`${h.replace(/\s*\*$/, '')} is empty.`)
    }
    const header = (field: string) => Object.keys(mapping.columns).find(h => mapping.columns[h].field === field)
    const ean = header('gtin')
    if (ean) {
      const v = cellText(value(ean))
      if (v && !EAN.test(v)) problems.push('The EAN must have 13 digits.')
    }
    const mrp = header('mrp')
    const price = header('price')
    if (mrp && price) {
      const m = Number(value(mrp))
      const p = Number(value(price))
      if (m > 0 && p > m) problems.push('The selling price is above the MRP.')
    }
    const imageCols = Object.keys(mapping.columns).filter(h => /^image_\d+$/.test(mapping.columns[h].field ?? ''))
    const needsPicture = required.some(isImageHeader) || imageCols.length > 0
    if (needsPicture && !imageCols.some(h => cellText(value(h)))) problems.push('Add at least one picture (at least 1000 × 1000 pixels).')
    if (problems.length) out.push({ key: u.key, sku: u.listing?.marketplaceSku ?? u.ourSku, name: u.name, problems })
  }
  return out
}

// The QC log's columns aren't published; these are the names sellers' guides use.
const QC_SYNONYMS = {
  sku: ['seller sku id', 'seller sku', 'sku id', 'sku'],
  reason: ['qc remarks', 'rejection reason', 'reason', 'remarks', 'error', 'errors', 'comments'],
  status: ['qc status', 'status'],
}

const QC_REFUSED = /reject|fail|not\s*approved|disapproved|declined/i

export interface QcRejection {
  sku: string
  reasons: string[]
}

/** The rejected rows of the portal's QC log, one per SKU with every reason given. */
export function readJiomartQcLog(buf: Buffer): { rejected: QcRejection[]; problems: string[] } {
  const sheets = readSheets(buf)
  for (const s of sheets) {
    const cols = suggestColumns(s.headers, QC_SYNONYMS)
    if (!cols.sku || !cols.reason) continue
    const by = new Map<string, string[]>()
    for (const r of s.rows) {
      const sku = cellText(r[cols.sku])
      if (!sku) continue
      // Only words of refusal refuse; passed, active, live, approved and every word not known leave the listing (and its stock) be.
      const status = cols.status ? (cellText(r[cols.status]) ?? '') : ''
      if (status && !QC_REFUSED.test(status)) continue
      const reason = cellText(r[cols.reason])
      const list = by.get(sku) ?? []
      if (reason && !list.includes(reason)) list.push(reason)
      by.set(sku, list)
    }
    return { rejected: [...by].map(([sku, reasons]) => ({ sku, reasons: reasons.length ? reasons : ['Rejected without a reason; open the row on the seller portal.'] })), problems: [] }
  }
  return { rejected: [], problems: ['No sheet in this file has a SKU and a reason column. Upload the QC log as the JioMart seller portal gave it.'] }
}
