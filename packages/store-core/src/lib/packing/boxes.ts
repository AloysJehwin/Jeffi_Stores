import { query, queryMany, queryOne } from '@/lib/shared/db'
import { PackingError, type PackBox } from './types'

const COLS = `id, name, code, barcode, length_cm, breadth_cm, height_cm, tare_grams, max_weight_grams, cost, is_active, sort_order`

export const boxFromRow = (r: any): PackBox => ({
  id: r.id,
  name: r.name,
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
})

export async function listBoxes(opts: { activeOnly?: boolean } = {}): Promise<PackBox[]> {
  const rows = await queryMany(`SELECT ${COLS} FROM packaging_boxes ${opts.activeOnly ? 'WHERE is_active' : ''} ORDER BY sort_order, name`)
  return rows.map(boxFromRow)
}

export interface BoxInput {
  name?: string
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
  for (const k of ['lengthCm', 'breadthCm', 'heightCm'] as const) {
    if (input[k] === undefined ? creating : !pos(input[k])) return 'Length, breadth and height must be greater than 0'
  }
  if (input.tareGrams !== undefined && !(Number(input.tareGrams) >= 0)) return 'Tare must be 0 or more'
  if (input.maxWeightGrams != null && !pos(input.maxWeightGrams)) return 'Max weight must be greater than 0'
  return null
}

export async function createBox(input: BoxInput): Promise<PackBox> {
  const bad = checkBoxInput(input, true)
  if (bad) throw new PackingError(bad, 400)
  const row = await queryOne(
    `INSERT INTO packaging_boxes (name, code, barcode, length_cm, breadth_cm, height_cm, tare_grams, max_weight_grams, cost, is_active, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10,true),COALESCE($11,0)) RETURNING ${COLS}`,
    [txt(input.name), txt(input.code), txt(input.barcode), input.lengthCm, input.breadthCm, input.heightCm, Math.round(Number(input.tareGrams) || 0), input.maxWeightGrams ?? null, input.cost ?? null, input.isActive ?? null, input.sortOrder ?? null]
  )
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
  const row = await queryOne(`UPDATE packaging_boxes SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${vals.length} RETURNING ${COLS}`, vals)
  return row ? boxFromRow(row) : null
}

/** A box packages already used is kept (switched off) so old packages still show it. */
export async function deleteBox(id: string): Promise<'deleted' | 'deactivated' | 'missing'> {
  const used = await queryOne(`SELECT 1 FROM order_packages WHERE box_id = $1 LIMIT 1`, [id])
  if (used) {
    const r = await query(`UPDATE packaging_boxes SET is_active = false, updated_at = NOW() WHERE id = $1`, [id])
    return r.rowCount ? 'deactivated' : 'missing'
  }
  const r = await query(`DELETE FROM packaging_boxes WHERE id = $1`, [id])
  return r.rowCount ? 'deleted' : 'missing'
}
