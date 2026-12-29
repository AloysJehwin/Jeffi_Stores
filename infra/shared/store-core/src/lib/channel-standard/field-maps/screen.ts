import { queryMany } from '@/lib/shared/db'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { savedTemplateMappings } from '@/lib/marketplace/catalog-export'
import { isMarketplaceChannel } from '@/lib/marketplace/types'
import { loadFamily } from '../load'
import type { StandardChannel } from '../types'
import { ourFields, unitValues, type OurField } from './fields'
import { mapValue, resolveRows, suggestSources, type ChannelField, type StoredRow } from './maps'
import { amazonFieldsFor, loadStoredRows } from './store'

// What the field map popup shows: the marketplace categories, a category's fields with the store's rows, the
// defaults and suggestions, and (for one product) the value each field would get.

export interface FieldMapScreen {
  channel: StandardChannel
  /** Template categories saved by an export (Flipkart, Myntra, AJIO); Amazon picks product types by search. */
  channelCategories: string[]
  channelCategory: string | null
  /** Per category for the rail: required fields mapped / required (total null when unknown, e.g. Amazon). */
  categorySummaries: { name: string; mapped: number; total: number | null }[]
  /** Null when the category's fields can't be read (Amazon not connected, no template exported yet). */
  fields: ChannelField[] | null
  ours: OurField[]
  rows: StoredRow[]
  /** Platform defaults by field (Amazon). */
  defaults: Record<string, string[]>
  /** Shown only; never applied until saved. */
  suggestions: Record<string, string[]>
  /** Template columns the export's column mapping already fills (header -> our field or fixed value). */
  templateColumns: Record<string, string>
  ourCategories: { id: string; name: string }[]
  sample: { productId: string; name: string; sku: string | null; values: Record<string, string | null> } | null
}

async function catalogueKeys(): Promise<{ specs: string[]; unitAttributes: string[] }> {
  const [specs, attrs] = await Promise.all([
    queryMany<{ k: string }>(
      `SELECT k FROM products, jsonb_object_keys(CASE WHEN jsonb_typeof(specifications) = 'object' THEN specifications ELSE '{}'::jsonb END) k
        WHERE is_active GROUP BY k ORDER BY count(*) DESC LIMIT 300`
    ),
    queryMany<{ k: string }>(
      `SELECT k FROM product_variants, jsonb_object_keys(CASE WHEN jsonb_typeof(attributes) = 'object' THEN attributes ELSE '{}'::jsonb END) k
        GROUP BY k ORDER BY count(*) DESC LIMIT 150`
    ),
  ])
  return { specs: specs.map(r => r.k), unitAttributes: attrs.map(r => r.k) }
}

function templateFields(saved: { headers?: string[]; required?: string[]; columns: Record<string, unknown> } | undefined): ChannelField[] | null {
  if (!saved) return null
  const headers = saved.headers?.length ? saved.headers : Object.keys(saved.columns)
  const required = new Set(saved.required ?? [])
  return headers
    .filter(Boolean)
    .map(h => ({ name: h, label: h, required: required.has(h), conditional: false, options: null, strict: false, kind: 'text' as const, mode: 'map' as const }))
    .sort((a, b) => Number(b.required) - Number(a.required))
}

const colText = (src: { field?: string; value?: string }) => (src.value ? `"${src.value}"` : src.field ?? '')

export async function fieldMapScreen(channel: StandardChannel, opts: { channelCategory?: string | null; productId?: string | null } = {}): Promise<FieldMapScreen> {
  const cat = opts.channelCategory?.trim() || null
  const saved = isMarketplaceChannel(channel) ? await savedTemplateMappings(channel) : {}
  const [keys, rows, allRows, ourCategories] = await Promise.all([
    catalogueKeys(),
    cat ? loadStoredRows(channel, cat) : Promise.resolve([]),
    loadStoredRows(channel),
    queryMany<{ id: string; name: string }>(`SELECT id::text, name FROM categories WHERE is_active IS NOT FALSE ORDER BY name LIMIT 1000`),
  ])
  const ours = ourFields(keys)
  const fields = !cat ? null : channel === 'amazon' ? await amazonFieldsFor(cat) : templateFields(saved[cat])
  const defaults: Record<string, string[]> = {}
  for (const [k, r] of resolveRows([], channel, cat ?? '', [])) defaults[k] = r.sources
  const have = new Set([...rows.filter(r => !r.categoryId).map(r => r.field), ...Object.keys(defaults)])
  const suggestions: Record<string, string[]> = {}
  for (const f of fields ?? []) {
    if (f.mode !== 'map' || have.has(f.name)) continue
    const s = suggestSources(f, ours)
    if (s.length) suggestions[f.name] = s
  }
  const templateColumns: Record<string, string> = {}
  for (const [h, src] of Object.entries(cat ? saved[cat]?.columns ?? {} : {})) if (src.field || src.value) templateColumns[h] = colText(src)

  let sample: FieldMapScreen['sample'] = null
  if (cat && opts.productId && fields) {
    const f = await loadFamily(opts.productId)
    if (f) {
      const b = await getBusinessValues().catch(() => null)
      const values = unitValues(f, f.units[0] ?? null, { business: b ? { name: b.sellerName || null, address: b.sellerAddress || null } : null })
      const resolved = resolveRows(rows, channel, cat, f.categoryIds)
      const out: Record<string, string | null> = {}
      for (const field of fields) {
        const row = resolved.get(field.name)
        out[field.name] = row ? mapValue(row, values, field) : null
      }
      sample = { productId: f.productId, name: f.name, sku: f.units[0]?.sku ?? f.sku, values: out }
    }
  }
  // Store-wide rows count as mapped; a template's own column mapping too.
  const wide = new Map<string, Set<string>>()
  for (const r of allRows) if (!r.categoryId) wide.set(r.channelCategory, (wide.get(r.channelCategory) ?? new Set()).add(r.field))
  const categorySummaries: FieldMapScreen['categorySummaries'] =
    channel === 'amazon'
      ? [...wide.keys()].sort().map(name => ({ name, mapped: wide.get(name)!.size, total: null }))
      : Object.keys(saved)
          .sort()
          .map(name => {
            const required = saved[name].required ?? []
            const done = wide.get(name)
            const mapped = required.filter(h => done?.has(h) || colText(saved[name].columns[h] ?? {})).length
            return { name, mapped, total: required.length }
          })
  return {
    channel,
    channelCategories: Object.keys(saved).sort(),
    channelCategory: cat,
    categorySummaries,
    // The if-clauses stay on the server: the popup needs only the flags.
    fields: fields?.map(({ when: _when, ...f }) => f) ?? null,
    ours,
    rows,
    defaults,
    suggestions,
    templateColumns,
    ourCategories,
    sample,
  }
}
