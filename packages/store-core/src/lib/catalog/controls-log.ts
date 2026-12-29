// The admin Controls log (controls_operation_log): before-snapshots of the rows a bulk change writes, and their
// restore. Column and table names passed in here come from code, never from a request.

export type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> }
export type Actor = { email?: string | null; adminId?: string | null }
/** `after`: what the change left in the row (entries since 29 Dec 2026); a rollback puts back only rows that still hold it. */
export type SnapshotRow = { id: string; name?: string; before: Record<string, unknown>; after?: Record<string, unknown> }
/** What a rollback did with a row: put it back, found it back already (or gone), or left it because it was changed since. */
export type Restored = 'restored' | 'already' | 'changed'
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

const COLUMN = /^[a-z_][a-z0-9_]*$/
// Column names come from snapshots this code wrote; they still go into SQL only as plain names.
function columns(cols: string[]): string[] {
  for (const c of cols) if (!COLUMN.test(c)) throw new Error(`Not a column: ${c}`)
  return cols
}

/** Adds what each row holds once the change is written (`after`). A row captured twice gets the later capture as its after. */
export async function captureAfter(db: Db, table: string, rows: SnapshotRow[] = []): Promise<void> {
  const cols = columns([...new Set(rows.flatMap(r => Object.keys(r.before ?? {})))])
  if (!cols.length) return
  const r = await db.query(`SELECT t.id, ${select(cols)} FROM ${table} t WHERE t.id = ANY($1::uuid[])`, [[...new Set(rows.map(x => x.id))]])
  const now = new Map(r.rows.map(x => [x.id, x]))
  const later = new Map<string, Record<string, unknown>>()
  for (const row of [...rows].reverse()) {
    const next = later.get(row.id)
    const cur = now.get(row.id)
    if (next || cur) row.after = Object.fromEntries(Object.keys(row.before).map(c => [c, next && c in next ? next[c] : cur?.[c]]))
    later.set(row.id, row.before)
  }
}

/**
 * A snapshot row `s.e` beside its table row `t`: `atAfter` while the row still holds what the change wrote, `atBefore`
 * once it is back. Both sides are read into the column's own type, so 110 and 110.00 are the same number.
 */
export function rowCompare(table: string, cols: string[]) {
  const same = (side: 'a' | 'b', key: string) =>
    columns(cols).map(c => `(NOT (s.e->'${key}' ? '${c}') OR t.${c} IS NOT DISTINCT FROM ${side}.${c})`).join(' AND ')
  return {
    joins: `JOIN ${table} t ON t.id = (s.e->>'id')::uuid
            CROSS JOIN LATERAL jsonb_populate_record(NULL::${table}, s.e->'after') a
            CROSS JOIN LATERAL jsonb_populate_record(NULL::${table}, s.e->'before') b`,
    atAfter: same('a', 'after'),
    atBefore: same('b', 'before'),
  }
}

/** Writes a row's `before` back, all its fields or none: only while it still holds `after`. Older entries are written blind. */
export async function restoreRow(db: Db, table: string, row: SnapshotRow): Promise<Restored> {
  const fields = columns(Object.keys(row.before ?? {}))
  if (!fields.length) return 'already'
  if (!row.after) {
    const sets = fields.map((f, i) => `${f} = $${i + 2}`).join(', ')
    await db.query(`UPDATE ${table} SET ${sets}, updated_at = NOW() WHERE id = $1`, [row.id, ...fields.map(f => row.before[f])])
    return 'restored'
  }
  const c = rowCompare(table, fields)
  const state = (
    await db.query(`SELECT ${c.atAfter} AS at_after, ${c.atBefore} AS at_before FROM (SELECT $1::jsonb AS e) s ${c.joins} FOR UPDATE OF t`, [
      JSON.stringify(row),
    ])
  ).rows[0]
  if (!state || state.at_before) return 'already'
  if (!state.at_after) return 'changed'
  await db.query(
    `UPDATE ${table} t SET ${fields.map(f => `${f} = b.${f}`).join(', ')}, updated_at = NOW()
       FROM jsonb_populate_record(NULL::${table}, $2::jsonb) b WHERE t.id = $1`,
    [row.id, JSON.stringify(row.before)]
  )
  return 'restored'
}

/** Writes the rows back as restoreRow does. Returns the rows put back. */
export async function restoreRows(db: Db, table: string, rows: SnapshotRow[]): Promise<number> {
  let restored = 0
  for (const row of rows) if ((await restoreRow(db, table, row)) === 'restored') restored++
  return restored
}

// The snapshot's rows of one kind, as `x(e, i)`; an entry kept before the snapshot was by kind has none.
export const SNAPSHOT_ROWS = `controls_operation_log l,
  jsonb_array_elements(CASE WHEN jsonb_typeof(l.snapshot->$2::text) = 'array' THEN l.snapshot->$2::text ELSE '[]'::jsonb END) WITH ORDINALITY AS x(e, i)`

/** How many rows of one kind a rollback of the entry would leave as they are: changed since, and not back already. */
export async function countChanged(db: Db, logId: string, kind: string, table: string): Promise<number> {
  const keys = await db.query(
    `SELECT DISTINCT k FROM ${SNAPSHOT_ROWS}, jsonb_object_keys(x.e->'after') AS k WHERE l.id = $1 AND jsonb_typeof(x.e->'after') = 'object'`,
    [logId, kind]
  )
  const cols = keys.rows.map(r => r.k as string)
  return cols.length ? countLeft(db, logId, kind, rowCompare(table, cols)) : 0
}

/** countChanged with a comparison of its own: `c` sets a snapshot row `s.e` beside what it is about now; `key` names that. */
export async function countLeft(db: Db, logId: string, kind: string, c: ReturnType<typeof rowCompare>, key = 'id'): Promise<number> {
  // A row captured twice: its newest capture decides, as the rollback goes newest first.
  const r = await db.query(
    `SELECT count(*)::int AS n
       FROM (SELECT DISTINCT ON (x.e->>'${key}') x.e FROM ${SNAPSHOT_ROWS}
              WHERE l.id = $1 AND jsonb_typeof(x.e->'after') = 'object' ORDER BY x.e->>'${key}', x.i DESC) s
       ${c.joins}
      WHERE NOT (${c.atAfter}) AND NOT (${c.atBefore})`,
    [logId, kind]
  )
  return r.rows[0]?.n ?? 0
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
