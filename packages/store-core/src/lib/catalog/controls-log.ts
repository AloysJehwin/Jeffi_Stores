// The admin Controls log (controls_operation_log): before-snapshots of the rows a bulk change writes, and their
// restore. Column and table names passed in here come from code, never from a request.

export type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> }
export type Actor = { email?: string | null; adminId?: string | null }
export type SnapshotRow = { id: string; name?: string; before: Record<string, unknown> }
export interface RowSnapshot {
  products: SnapshotRow[]
  variants: SnapshotRow[]
  subs: SnapshotRow[]
}
export type SnapshotColumns = Partial<Record<keyof RowSnapshot, string[]>>

const DATE_COLUMNS = new Set(['launch_date', 'discontinue_date'])

// Dates travel as text: a parsed Date would shift a day when it goes through the JSON snapshot.
const select = (columns: string[]) => columns.map(c => (DATE_COLUMNS.has(c) ? `t.${c}::text AS ${c}` : `t.${c}`)).join(', ')

const FROM: Record<keyof RowSnapshot, string> = {
  products: 'products t WHERE t.id = ANY($1::uuid[])',
  variants: 'product_variants t WHERE t.product_id = ANY($1::uuid[])',
  subs: 'product_sub_variants t WHERE t.variant_id IN (SELECT id FROM product_variants WHERE product_id = ANY($1::uuid[]))',
}

/** Current values of the listed columns, per level. Every child row, active or not: a restore must cover all of them. */
export async function snapshotColumns(db: Db, ids: string[], columns: SnapshotColumns): Promise<RowSnapshot> {
  const snapshot: RowSnapshot = { products: [], variants: [], subs: [] }
  for (const level of ['products', 'variants', 'subs'] as const) {
    const cols = columns[level]
    if (!cols?.length) continue
    const name = level === 'products' ? 't.name, ' : ''
    const r = await db.query(`SELECT t.id, ${name}${select(cols)} FROM ${FROM[level]}`, [ids])
    snapshot[level] = r.rows.map(row => ({ id: row.id, name: row.name ?? '', before: Object.fromEntries(cols.map(c => [c, row[c]])) }))
  }
  return snapshot
}

/** Writes every captured `before` value back. Returns the rows restored. */
export async function restoreRows(db: Db, table: string, rows: SnapshotRow[]): Promise<number> {
  let restored = 0
  for (const row of rows) {
    const fields = Object.keys(row.before)
    if (!fields.length) continue
    const sets = fields.map((f, i) => `${f} = $${i + 2}`).join(', ')
    await db.query(`UPDATE ${table} SET ${sets}, updated_at = NOW() WHERE id = $1`, [row.id, ...fields.map(f => row.before[f])])
    restored++
  }
  return restored
}

export async function restoreSnapshot(db: Db, snapshot: Partial<RowSnapshot>): Promise<number> {
  return (
    (await restoreRows(db, 'products', snapshot.products ?? [])) +
    (await restoreRows(db, 'product_variants', snapshot.variants ?? [])) +
    (await restoreRows(db, 'product_sub_variants', snapshot.subs ?? []))
  )
}

export async function logControlsOperation(
  db: Db,
  entry: { operation: string; ids: string[]; value: unknown; snapshot: unknown; actor: Actor; isRollback?: boolean }
): Promise<string | null> {
  const r = await db.query(
    `INSERT INTO controls_operation_log (operation, product_ids, value, snapshot, applied_by, admin_id, product_count, is_rollback)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      entry.operation,
      entry.ids,
      JSON.stringify(entry.value ?? null),
      JSON.stringify(entry.snapshot),
      entry.actor.email ?? null,
      entry.actor.adminId ?? null,
      entry.ids.length,
      entry.isRollback ?? false,
    ]
  )
  return r.rows[0]?.id ?? null
}

/** Closes an entry that has just been restored and records the rollback. */
export async function markRolledBack(
  db: Db,
  log: { id: string; operation: string; snapshot: unknown },
  ids: string[],
  actor: Actor
): Promise<void> {
  await db.query(`UPDATE controls_operation_log SET rolled_back_at = NOW(), rolled_back_by = $2 WHERE id = $1`, [
    log.id,
    actor.email ?? null,
  ])
  await logControlsOperation(db, { operation: log.operation, ids, value: null, snapshot: log.snapshot, actor, isRollback: true })
}
