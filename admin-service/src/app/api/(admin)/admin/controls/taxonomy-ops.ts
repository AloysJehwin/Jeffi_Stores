import { getTranslations } from 'next-intl/server'
import { switchProducts, switchSubCategories } from '@/lib/catalog/on-sale-switch'
import { captureAfter, countChanged, restoreRow, type Db, type Restored } from '@/lib/catalog/controls-log'
import {
  taxonomyColumns,
  taxonomyOp,
  type TaxonomyOpDef,
  type TaxonomyTarget,
} from '@admin/app/(admin)/admin/controls/_components/taxonomy-operations'
import { OpValueError } from './bulk-ops'
import type { OpResult, SnapshotRow } from './product-ops'

// Categories and brands in Controls. The snapshot keeps the rows by table (categories, brands, products), so a
// rollback writes back exactly what changed, the products a switch took off sale included.

async function columnsOf(target: TaxonomyTarget, operation: string, value: unknown): Promise<{ def: TaxonomyOpDef; cols: Record<string, unknown> }> {
  const t = await getTranslations('admin.core')
  const def = taxonomyOp(target, operation)
  if (!def) throw new OpValueError(t('api.controls.unknownOperation', { operation }))
  const cols = taxonomyColumns(def, target, value)
  if (!cols) throw new OpValueError(t('api.controls.bulk.invalidValue'))
  return { def, cols }
}

export async function checkTaxonomyOp(target: TaxonomyTarget, operation: string, value: unknown): Promise<void> {
  await columnsOf(target, operation, value)
}

const snap = (rows: any[], cols: string[]): SnapshotRow[] =>
  rows.map(r => ({ id: r.id, name: r.name ?? '', before: Object.fromEntries(cols.map(c => [c, r[c]])) }))

const ON_SALE = ['is_active', 'off_with']

const kindOf = (target: TaxonomyTarget) => (target === 'categories' ? 'category' : 'brand')
const onOf = async (target: TaxonomyTarget, value: unknown) => (await columnsOf(target, 'set_active', value)).cols.is_active === true

// set_active as the edit pages do it (the row's own switch, then what goes and comes with it), in steps the job runs
// one transaction each: the row with its sub-categories first, then its products a slice at a time, so no order waits
// on a whole range.

/** The first step; null when the row is that way already, or a draft. Its own snapshot row keeps the marks its products
 *  carry, so a job that resumes goes on with them. */
export async function switchOwn(db: Db, target: TaxonomyTarget, id: string, value: unknown): Promise<OpResult | null> {
  const on = await onOf(target, value)
  const ownCols = target === 'categories' ? ON_SALE : ['is_active']
  const own = (await db.query(`SELECT id, name, ${ownCols.join(', ')} FROM ${target} WHERE id = $1 AND NOT is_draft`, [id])).rows[0]
  if (!own || own.is_active === on) return null
  const subs =
    target === 'categories'
      ? (
          await db.query(
            on
              ? `SELECT id, name, is_active, off_with FROM categories WHERE off_with = $1`
              : `SELECT id, name, is_active, off_with FROM categories WHERE parent_category_id = $1 AND is_active AND NOT is_draft`,
            [id]
          )
        ).rows
      : []
  await db.query(`UPDATE ${target} SET is_active = $2, updated_at = NOW() WHERE id = $1`, [id, on])
  const mine: SnapshotRow & { marks: string[] } = { ...snap([own], ownCols)[0], marks: await switchSubCategories(db as any, kindOf(target), id, on) }
  return withAfter(db, { updated: 1, snapshot: { [target]: [mine, ...snap(subs, ON_SALE)] }, logValue: value })
}

/** A next step: up to `limit` of its products. `done` once fewer were left, or once the row was switched back since:
 *  its products then stay as they are. */
export async function switchSlice(
  db: Db,
  target: TaxonomyTarget,
  id: string,
  value: unknown,
  marks: string[],
  limit: number
): Promise<OpResult & { done: number }> {
  const on = await onOf(target, value)
  const now = (await db.query(`SELECT is_active FROM ${target} WHERE id = $1`, [id])).rows[0]
  if (now?.is_active !== on) return { updated: 0, snapshot: {}, logValue: value, done: 1 }
  const rows = await switchProducts(db as any, kindOf(target), id, on, marks, limit)
  return { ...(await withAfter(db, { updated: rows.length, snapshot: { products: snap(rows, ON_SALE) }, logValue: value })), done: rows.length < limit ? 1 : 0 }
}

const KINDS = ['categories', 'brands', 'products'] as const

async function withAfter(db: Db, r: OpResult): Promise<OpResult> {
  for (const kind of KINDS) await captureAfter(db, kind, r.snapshot[kind])
  return r
}

/** Applies the operation to these categories or brands (drafts left out). Runs inside the caller's transaction.
 *  set_active runs in steps instead: switchOwn, then switchSlice. */
export async function applyTaxonomyOp(db: Db, target: TaxonomyTarget, operation: string, value: unknown, ids: string[]): Promise<OpResult> {
  if (operation === 'set_active') throw new Error('set_active runs in steps')
  const { def, cols } = await columnsOf(target, operation, value)
  const names = Object.keys(cols)
  // A policy turned off keeps its window (7 days when it had none), as the edit pages save it.
  const days = def.input === 'policy' && Object.values(cols)[0] === false ? def.column.replace('_allowed', '_window_days') : null
  const snapCols = days ? [...names, days] : names
  const rows = (await db.query(`SELECT id, name, ${snapCols.join(', ')} FROM ${target} WHERE id = ANY($1::uuid[]) AND NOT is_draft`, [ids])).rows
  const sets = names.map((c, i) => `${c} = $${i + 2}`)
  if (days) sets.push(`${days} = COALESCE(${days}, 7)`)
  await db.query(`UPDATE ${target} SET ${sets.join(', ')}, updated_at = NOW() WHERE id = ANY($1::uuid[]) AND NOT is_draft`, [
    ids,
    ...names.map(c => cols[c]),
  ])
  return withAfter(db, { updated: rows.length, snapshot: { [target]: snap(rows, snapCols) }, logValue: value })
}

const TABLES = new Set(['categories', 'brands', 'products'])

/** Writes one snapshot row back unless it was changed since. Returns false for a row this can't restore. */
export async function restoreTaxonomyUnit(db: Db, unit: { kind: string; row: any }): Promise<Restored | false> {
  if (!TABLES.has(unit.kind) || !unit.row?.id || !unit.row.before) return false
  return restoreRow(db, unit.kind, unit.row)
}

/** The rows a rollback of the entry would leave as they are. */
export async function taxonomyChangedCount(db: Db, logId: string): Promise<number> {
  let n = 0
  for (const kind of KINDS) n += await countChanged(db, logId, kind, kind)
  return n
}
