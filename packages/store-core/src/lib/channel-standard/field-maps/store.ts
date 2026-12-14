import { query, queryMany, queryOne } from '@/lib/shared/db'
import { productTypeSchema } from '@/lib/amazon/product-types'
import type { StandardChannel } from '../types'
import { isOurFieldKey } from './fields'
import { amazonFields } from './amazon'
import type { ChannelField, StoredRow } from './maps'

// The store's own field map rows (channel_field_maps) and the marketplace fields they map to.

const ZERO = '00000000-0000-0000-0000-000000000000'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const toRow = (r: any): StoredRow => ({
  id: r.id,
  channelCategory: r.channel_category,
  categoryId: r.category_id ?? null,
  field: r.field,
  sources: Array.isArray(r.sources) ? r.sources : [],
  fixed: r.fixed_value ?? null,
  translations: r.translations && typeof r.translations === 'object' ? r.translations : {},
  updatedBy: r.updated_by ?? null,
  updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
})

export async function loadStoredRows(channel: StandardChannel, channelCategory?: string): Promise<StoredRow[]> {
  const rows = await queryMany<any>(
    `SELECT id::text, channel_category, category_id::text, field, sources, fixed_value, translations, updated_by, updated_at
       FROM channel_field_maps WHERE channel = $1 AND ($2::text IS NULL OR channel_category = $2) ORDER BY field`,
    [channel, channelCategory ?? null]
  )
  return rows.map(toRow)
}

export interface RowInput {
  channelCategory: string
  categoryId: string | null
  field: string
  sources: string[]
  fixed: string | null
  translations: Record<string, string>
}

/** A row from a request body, or why it can't be saved. */
export function readRowInput(body: any): { row: RowInput } | { error: string } {
  const channelCategory = typeof body?.channelCategory === 'string' ? body.channelCategory.trim() : ''
  const field = typeof body?.field === 'string' ? body.field.trim() : ''
  if (!channelCategory || channelCategory.length > 120) return { error: 'Pick the marketplace category this map is for.' }
  if (!field || field.length > 120) return { error: 'Name the marketplace field.' }
  const categoryId = body?.categoryId == null || body.categoryId === '' ? null : String(body.categoryId)
  if (categoryId && !UUID.test(categoryId)) return { error: 'The category is not valid.' }
  const sources = Array.isArray(body?.sources) ? body.sources.map((s: unknown) => String(s).trim()).filter(Boolean) : []
  if (sources.length > 8) return { error: 'Use at most 8 sources.' }
  const bad = sources.find((s: string) => !isOurFieldKey(s))
  if (bad) return { error: `"${bad}" is not one of your fields.` }
  const fixed = typeof body?.fixed === 'string' && body.fixed.trim() ? body.fixed.trim().slice(0, 500) : null
  const translations: Record<string, string> = {}
  const raw = body?.translations && typeof body.translations === 'object' && !Array.isArray(body.translations) ? body.translations : {}
  for (const [k, v] of Object.entries(raw).slice(0, 300)) {
    const from = String(k).trim().slice(0, 200)
    const to = typeof v === 'string' ? v.trim().slice(0, 200) : ''
    if (from && to) translations[from] = to
  }
  if (!sources.length && !fixed) return { error: 'Pick at least one of your fields or set a fixed value.' }
  return { row: { channelCategory, categoryId, field, sources: [...new Set<string>(sources)], fixed, translations } }
}

export async function saveMapRow(channel: StandardChannel, r: RowInput, by: string | null): Promise<StoredRow> {
  const row = await queryOne<any>(
    `INSERT INTO channel_field_maps (channel, channel_category, category_id, field, sources, fixed_value, translations, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (channel, channel_category, (COALESCE(category_id, '${ZERO}'::uuid)), field)
     DO UPDATE SET sources = EXCLUDED.sources, fixed_value = EXCLUDED.fixed_value, translations = EXCLUDED.translations,
                   updated_by = EXCLUDED.updated_by, updated_at = now()
     RETURNING id::text, channel_category, category_id::text, field, sources, fixed_value, translations, updated_by, updated_at`,
    [channel, r.channelCategory, r.categoryId, r.field, r.sources, r.fixed, JSON.stringify(r.translations), by]
  )
  return toRow(row)
}

export async function deleteMapRow(channel: StandardChannel, k: { channelCategory: string; categoryId: string | null; field: string }): Promise<boolean> {
  const res = await query(
    `DELETE FROM channel_field_maps WHERE channel = $1 AND channel_category = $2 AND COALESCE(category_id, '${ZERO}'::uuid) = COALESCE($3::uuid, '${ZERO}'::uuid) AND field = $4`,
    [channel, k.channelCategory, k.categoryId, k.field]
  )
  return (res.rowCount ?? 0) > 0
}

/** An Amazon product type's fields; null when its schema can't be read (not connected, unknown type). */
export async function amazonFieldsFor(productType: string): Promise<ChannelField[] | null> {
  try {
    return amazonFields(await productTypeSchema(productType, 'LISTING'))
  } catch {
    return null
  }
}

/** A memo of product type -> fields for one run, so each schema is read once. */
export function amazonFieldCache() {
  const seen = new Map<string, Promise<ChannelField[] | null>>()
  return (productType: string) => {
    let hit = seen.get(productType)
    if (!hit) {
      hit = amazonFieldsFor(productType)
      seen.set(productType, hit)
    }
    return hit
  }
}
