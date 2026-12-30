import { query, queryMany, queryOne } from '@/lib/shared/db'
import { PACK_KINDS, PackingError, type PackBox, type PackKind } from './types'

const COLS = `id, name, kind, code, barcode, length_cm, breadth_cm, height_cm, tare_grams, max_weight_grams, cost, is_active, sort_order`

export const boxFromRow = (r: any): PackBox => ({
  id: r.id,
  name: r.name,
  kind: (PACK_KINDS as readonly string[]).includes(r.kind) ? r.kind : 'box',
  code: r.code ?? null,
  barcode: r.barcode ?? null,
  lengthCm: Number(r.length_cm),
  breadthCm: Number(r.breadth_cm),
  heightCm: Number(r.height_cm),
  tareGrams: Number(r.tare_grams) || 0,
  maxWeightGrams: r.max_weight_grams == null ? null : Number(r.max_weight_grams),
  cost: r.cost == null ? null : Number(r.cost),
  isActive: !!r.is_active,
  sortOrder: Number(r.sort_order) || 0,
  ...(r.product_count !== undefined ? { productCount: Number(r.product_count) || 0 } : {}),
})

// Products, variants and sub-variants that name the package by code.
const USED_BY = `(SELECT (SELECT COUNT(*) FROM products p WHERE lower(p.package_type) = lower(b.code))
                       + (SELECT COUNT(*) FROM product_variants pv WHERE lower(pv.package_type) = lower(b.code))
                       + (SELECT COUNT(*) FROM product_sub_variants sv WHERE lower(sv.package_type) = lower(b.code)))`

export async function listBoxes(opts: { activeOnly?: boolean } = {}): Promise<PackBox[]> {
  const cols = COLS.split(', ').map(c => `b.${c}`).join(', ')
  const rows = await queryMany(
    `SELECT ${cols}, CASE WHEN b.code IS NULL THEN 0 ELSE ${USED_BY} END AS product_count
       FROM packaging_boxes b ${opts.activeOnly ? 'WHERE b.is_active' : ''} ORDER BY b.sort_order, b.name`
  )
  return rows.map(boxFromRow)
}

/** The catalogue rows for the package codes in play (case-insensitive), keyed by lower-cased code. One query. */
export async function packsByCode(codes: (string | null | undefined)[]): Promise<Map<string, PackBox>> {
  const wanted = [...new Set(codes.filter((c): c is string => !!c).map(c => c.toLowerCase()))]
  const out = new Map<string, PackBox>()
  if (wanted.length === 0) return out
  const rows = await queryMany(`SELECT ${COLS} FROM packaging_boxes WHERE lower(code) = ANY($1::text[])`, [wanted])
  for (const r of rows) out.set(String(r.code).toLowerCase(), boxFromRow(r))
  return out
}

export interface BoxInput {
  name?: string
  kind?: PackKind
  code?: string | null
  barcode?: string | null
  lengthCm?: number
  breadthCm?: number
  heightCm?: number
  tareGrams?: number
  maxWeightGrams?: number | null
  cost?: number | null
  isActive?: boolean
  sortOrder?: number
}

const pos = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}
const txt = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Validates a create (every size required) or a patch (only what is sent). */
export function checkBoxInput(input: BoxInput, creating: boolean): string | null {
  if (creating && !txt(input.name)) return 'Name required'
  if (input.kind !== undefined && !(PACK_KINDS as readonly string[]).includes(input.kind)) return 'Unknown package kind'
  for (const k of ['lengthCm', 'breadthCm', 'heightCm'] as const) {
    if (input[k] === undefined ? creating : !pos(input[k])) return 'Length, breadth and height must be greater than 0'
  }
  if (input.tareGrams !== undefined && !(Number(input.tareGrams) >= 0)) return 'Tare must be 0 or more'
  if (input.maxWeightGrams != null && !pos(input.maxWeightGrams)) return 'Max weight must be greater than 0'
  return null
}

const dupCode = (e: any): never => {
  if (e?.code === '23505') throw new PackingError('That code is already used by another package', 409)
  throw e
}
const guarded = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run()
  } catch (e) {
    return dupCode(e)
  }
}

export async function createBox(input: BoxInput): Promise<PackBox> {
  const bad = checkBoxInput(input, true)
  if (bad) throw new PackingError(bad, 400)
  const row = await guarded(() => queryOne(
    `INSERT INTO packaging_boxes (name, kind, code, barcode, length_cm, breadth_cm, height_cm, tare_grams, max_weight_grams, cost, is_active, sort_order)
     VALUES ($1,COALESCE($12,'box'),$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10,true),COALESCE($11,0)) RETURNING ${COLS}`,
    [txt(input.name), txt(input.code), txt(input.barcode), input.lengthCm, input.breadthCm, input.heightCm, Math.round(Number(input.tareGrams) || 0), input.maxWeightGrams ?? null, input.cost ?? null, input.isActive ?? null, input.sortOrder ?? null, input.kind ?? null]
  ))
  return boxFromRow(row)
}

export async function updateBox(id: string, input: BoxInput): Promise<PackBox | null> {
  const bad = checkBoxInput(input, false)
  if (bad) throw new PackingError(bad, 400)
  const sets: string[] = []
  const vals: unknown[] = []
  const set = (col: string, v: unknown) => {
    vals.push(v)
    sets.push(`${col} = $${vals.length}`)
  }
  if (input.name !== undefined) set('name', txt(input.name))
  if (input.kind !== undefined) set('kind', input.kind)
  if (input.code !== undefined) set('code', txt(input.code))
  if (input.barcode !== undefined) set('barcode', txt(input.barcode))
  if (input.lengthCm !== undefined) set('length_cm', input.lengthCm)
  if (input.breadthCm !== undefined) set('breadth_cm', input.breadthCm)
  if (input.heightCm !== undefined) set('height_cm', input.heightCm)
  if (input.tareGrams !== undefined) set('tare_grams', Math.round(Number(input.tareGrams)))
  if (input.maxWeightGrams !== undefined) set('max_weight_grams', input.maxWeightGrams)
  if (input.cost !== undefined) set('cost', input.cost)
  if (input.isActive !== undefined) set('is_active', !!input.isActive)
  if (input.sortOrder !== undefined) set('sort_order', input.sortOrder)
  if (sets.length === 0) throw new PackingError('Nothing to update', 400)
  vals.push(id)
  const row = await guarded(() => queryOne(`UPDATE packaging_boxes SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${vals.length} RETURNING ${COLS}`, vals))
  return row ? boxFromRow(row) : null
}

/** A package that products or old packages use is kept (switched off) so they still show it. */
export async function deleteBox(id: string): Promise<'deleted' | 'deactivated' | 'missing'> {
  const used = await queryOne(
    `SELECT 1 FROM packaging_boxes b WHERE b.id = $1 AND (EXISTS (SELECT 1 FROM order_packages WHERE box_id = b.id)
        OR (b.code IS NOT NULL AND ${USED_BY} > 0))`,
    [id]
  )
  if (used) {
    const r = await query(`UPDATE packaging_boxes SET is_active = false, updated_at = NOW() WHERE id = $1`, [id])
    return r.rowCount ? 'deactivated' : 'missing'
  }
  const r = await query(`DELETE FROM packaging_boxes WHERE id = $1`, [id])
  return r.rowCount ? 'deleted' : 'missing'
}

type PackSpecRow = { kind: string; length_cm: number; breadth_cm: number; height_cm: number }

/** Sets `pack` on each item from the catalogue row of its package code, one query per call. A code with no row (or an unreadable catalogue) keeps shipping's default sizes. */
export async function attachPackSpecs<T extends { packageType: string | null; pack?: PackSpecRow | null }>(items: T[]): Promise<T[]> {
  let rows: Map<string, PackBox>
  try {
    rows = await packsByCode(items.map(i => i.packageType))
  } catch {
    return items
  }
  for (const it of items) {
    const b = it.packageType ? rows.get(it.packageType.toLowerCase()) : undefined
    it.pack = b ? { kind: b.kind, length_cm: b.lengthCm, breadth_cm: b.breadthCm, height_cm: b.heightCm } : null
  }
  return items
}
