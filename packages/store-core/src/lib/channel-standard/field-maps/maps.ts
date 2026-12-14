import { ATTRIBUTES } from '../attributes'
import type { StandardChannel } from '../types'
import { valueOf, type OurField } from './fields'

// Field maps: where each marketplace field takes its value. Platform defaults (code) every store starts with,
// overridden by the store per channel category, then per one of our categories (nearest wins).

export interface ChannelField {
  /** Amazon attribute name, or the template's column header. */
  name: string
  label: string
  description?: string | null
  /** Amazon: required for a plain listing (not a parent, no other values set). */
  required: boolean
  /** Required only when another field has some value (Amazon's if/then rules). */
  conditional: boolean
  options: string[] | null
  /** Only `options` are accepted. */
  strict: boolean
  kind: 'text' | 'number' | 'boolean'
  /** map: the store maps it; standard: the standard fills it (identifiers, offer, images, contacts…);
   * complex: a nested value this screen can't build. */
  mode: 'map' | 'standard' | 'complex'
  /** Amazon: the value carries a language tag. */
  lang?: boolean
  /** Amazon: the schema's if-clauses that make it required (checked against each listing at push). */
  when?: unknown[]
}

export interface MapRow {
  field: string
  /** Our field keys, first non-blank wins. */
  sources: string[]
  /** Used when every source is blank. */
  fixed: string | null
  /** Our value (any case) -> the channel's value. */
  translations: Record<string, string>
}

export interface StoredRow extends MapRow {
  id: string
  channelCategory: string
  categoryId: string | null
  updatedBy?: string | null
  updatedAt?: string | null
}

export type RowOrigin = 'default' | 'store' | 'category'
export type ResolvedRow = MapRow & { origin: RowOrigin }

const AMAZON_SPECIAL: Record<string, string[]> = {
  brand: ['brand'],
  manufacturer: ['manufacturer.name', 'brand'],
  color: ['axis:colour', 'attr:colour', 'spec:Colour', 'spec:Color', 'uattr:Colour', 'uattr:Color', 'attr:finish'],
  part_number: ['mpn'],
  model_number: ['attr:model_number', 'mpn'],
  model_name: ['attr:model_number', 'mpn'],
  item_type_name: ['attr:item_type_keyword', 'category'],
  size: ['axis:size'],
  style: ['axis:style', 'axis:configuration'],
  country_of_origin: ['origin'],
}

/** What every store starts with. Templates have none: their column mapping already is the default. */
export function defaultRows(channel: StandardChannel): MapRow[] {
  if (channel !== 'amazon') return []
  const out = new Map<string, string[]>()
  for (const a of ATTRIBUTES) if (a.amazon) out.set(a.amazon, [`attr:${a.key}`, ...(a.specs ?? []).map(s => `spec:${s}`)])
  for (const [k, v] of Object.entries(AMAZON_SPECIAL)) out.set(k, v)
  return [...out].map(([field, sources]) => ({ field, sources, fixed: null, translations: {} }))
}

/** The rows that apply to a product: defaults, then the store's for the channel category, then the nearest of
 * our categories (`categoryIds` nearest first). A row replaces the one beneath it whole. */
export function resolveRows(
  stored: StoredRow[],
  channel: StandardChannel,
  channelCategory: string,
  categoryIds: string[]
): Map<string, ResolvedRow> {
  const out = new Map<string, ResolvedRow>()
  for (const r of defaultRows(channel)) out.set(r.field, { ...r, origin: 'default' })
  const mine = stored.filter(r => r.channelCategory === channelCategory)
  for (const r of mine) if (!r.categoryId) out.set(r.field, { ...strip(r), origin: 'store' })
  for (const id of [...categoryIds].reverse())
    for (const r of mine) if (r.categoryId === id) out.set(r.field, { ...strip(r), origin: 'category' })
  return out
}

const strip = (r: StoredRow): MapRow => ({ field: r.field, sources: r.sources, fixed: r.fixed, translations: r.translations })

const norm = (s: string) => s.trim().toLowerCase()

/** Our value in the channel's terms: an explicit translation, else the matching option, else as is. */
export function translate(value: string, row: Pick<MapRow, 'translations'>, field?: Pick<ChannelField, 'options'> | null): string {
  const key = norm(value)
  for (const [from, to] of Object.entries(row.translations ?? {})) if (norm(from) === key && to.trim()) return to.trim()
  const hit = field?.options?.find(o => norm(o) === key)
  return hit ?? value
}

/** The value a row gives for a unit: the first non-blank source, else the fixed value; translated. */
export function mapValue(row: MapRow, values: Record<string, string>, field?: ChannelField | null): string | null {
  let v: string | null = null
  for (const k of row.sources) {
    v = valueOf(values, k)
    if (v) break
  }
  if (!v) v = row.fixed?.trim() || null
  return v ? translate(v, row, field) : null
}

/** A value a strict field won't take. */
export const offList = (value: string, field: ChannelField) =>
  field.strict && !!field.options?.length && !field.options.some(o => norm(o) === norm(value))

// ── Suggestions ─────────────────────────────────────────────────────────────

const SYNONYMS: [string[], string[]][] = [
  [['brand', 'brand name'], ['brand']],
  [['manufacturer', 'manufacturer name', 'manufacturer details', 'manufacturer contact'], ['manufacturer.name', 'brand']],
  [['packer', 'packer name', 'packer details'], ['packer.name']],
  [['importer', 'importer name', 'importer details'], ['importer.name']],
  [['country of origin', 'origin', 'country'], ['origin']],
  [['part number', 'manufacturer part number', 'mpn'], ['mpn']],
  [['model number', 'model name', 'model', 'model id'], ['attr:model_number', 'mpn']],
  [['ean', 'gtin', 'upc', 'barcode', 'external product id', 'ean upc'], ['gtin']],
  [['hsn', 'hsn code'], ['hsn']],
  [['mrp', 'list price', 'maximum retail price'], ['mrp']],
  [['selling price', 'your price', 'price', 'offer price'], ['price']],
  [['item weight', 'weight', 'package weight', 'net weight'], ['weight_g']],
  [['color', 'colour', 'brand color', 'brand colour', 'color name'], ['axis:colour', 'attr:colour', 'attr:finish']],
  [['size', 'size name'], ['axis:size']],
  [['style', 'style name'], ['axis:style', 'axis:configuration']],
  [['product name', 'item name', 'title', 'product title'], ['title', 'name']],
  [['description', 'product description'], ['description']],
  [['sku', 'seller sku', 'sku id'], ['sku']],
  [['item type', 'item type name', 'product type'], ['attr:item_type_keyword', 'category']],
  [['net quantity', 'net qty'], ['net_quantity']],
  [['customer care', 'consumer care'], ['consumer_care']],
]

const key = (s: string) => s.toLowerCase().replace(/[_\-./]+/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim()

/** Obvious sources for a marketplace field, by name and synonym. Only keys in `ours` are offered. */
export function suggestSources(field: Pick<ChannelField, 'name' | 'label'>, ours: OurField[]): string[] {
  const names = new Set([key(field.name), key(field.label)])
  const have = new Set(ours.map(o => o.key))
  const out: string[] = []
  const add = (k: string) => {
    if (have.has(k) && !out.includes(k)) out.push(k)
  }
  for (const [words, srcs] of SYNONYMS) if (words.some(w => names.has(w))) srcs.forEach(add)
  for (const a of ATTRIBUTES)
    if ((a.amazon && names.has(key(a.amazon))) || names.has(key(a.label)) || (a.headers ?? []).some(h => names.has(key(h)))) {
      add(`attr:${a.key}`)
      for (const s of a.specs ?? []) for (const o of ours) if (o.key.toLowerCase() === `spec:${s}`.toLowerCase()) add(o.key)
    }
  for (const o of ours) if (o.group === 'spec' || o.group === 'unit') if (names.has(key(o.key.slice(o.key.indexOf(':') + 1)))) add(o.key)
  return out.slice(0, 4)
}
