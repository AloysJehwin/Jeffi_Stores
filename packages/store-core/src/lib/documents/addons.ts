import { query, queryMany, queryOne } from '@/lib/shared/db'
import type { DocumentAddon, DocumentAddonInput } from './addons-shared'

const COLS = `id, name, description, sac_code, gst_rate::float8 AS gst_rate, tax_mode, price::float8 AS price, price_includes_gst, unit, is_active, sort_order`

const fromRow = (r: any): DocumentAddon => ({
  id: r.id,
  name: r.name,
  description: r.description ?? null,
  sac_code: r.sac_code ?? null,
  gst_rate: Number(r.gst_rate),
  tax_mode: r.tax_mode === 'own' ? 'own' : 'items',
  price: Number(r.price),
  price_includes_gst: !!r.price_includes_gst,
  unit: r.unit,
  is_active: !!r.is_active,
  sort_order: Number(r.sort_order) || 0,
})

const values = (a: DocumentAddonInput) => [a.name, a.description, a.sac_code, a.gst_rate, a.tax_mode, a.price, a.price_includes_gst, a.unit, a.is_active, a.sort_order]

export async function listDocumentAddons(opts: { activeOnly?: boolean } = {}): Promise<DocumentAddon[]> {
  const rows = await queryMany(`SELECT ${COLS} FROM document_addons ${opts.activeOnly ? 'WHERE is_active' : ''} ORDER BY sort_order, name`)
  return rows.map(fromRow)
}

export async function countDocumentAddons(): Promise<number> {
  const r = await queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n FROM document_addons`)
  return Number(r?.n) || 0
}

export async function createDocumentAddon(input: DocumentAddonInput): Promise<DocumentAddon> {
  const row = await queryOne(
    `INSERT INTO document_addons (name, description, sac_code, gst_rate, tax_mode, price, price_includes_gst, unit, is_active, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${COLS}`,
    values(input)
  )
  return fromRow(row)
}

export async function updateDocumentAddon(id: string, input: DocumentAddonInput): Promise<DocumentAddon | null> {
  const row = await queryOne(
    `UPDATE document_addons SET name = $1, description = $2, sac_code = $3, gst_rate = $4, tax_mode = $5, price = $6,
            price_includes_gst = $7, unit = $8, is_active = $9, sort_order = $10, updated_at = now()
      WHERE id = $11 RETURNING ${COLS}`,
    [...values(input), id]
  )
  return row ? fromRow(row) : null
}

export async function deleteDocumentAddon(id: string): Promise<boolean> {
  const r = await query(`DELETE FROM document_addons WHERE id = $1`, [id])
  return !!r.rowCount
}
