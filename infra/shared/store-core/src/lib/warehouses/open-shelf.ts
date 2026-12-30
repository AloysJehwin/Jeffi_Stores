// Every warehouse is also a shelf location: its open shelf, `<CODE>-OPEN`, made with it and kept in step.
// Its other shelf locations are bins. No database import: callers pass their client.

/** Matches a warehouse's open shelf; `a` is the shelf_locations alias, with its trailing dot. */
export const openShelfSql = (a = '') =>
  `${a}aisle_code = 'OPEN' AND ${a}rack_code = 'SHELF' AND ${a}shelf_code = '01' AND ${a}bin_code IS NULL`

export const openShelfCode = (warehouseCode: string) => `${warehouseCode}-OPEN`

/** Bins or stock: printed labels carry the code, so it is locked. `w` is the warehouses alias. */
export const codeLockedSql = (w = 'w') =>
  `(EXISTS (SELECT 1 FROM shelf_locations sl WHERE sl.warehouse_id = ${w}.id AND NOT (${openShelfSql('sl.')}))
    OR EXISTS (SELECT 1 FROM shelf_stock ss JOIN shelf_locations sl ON sl.id = ss.location_id
                WHERE sl.warehouse_id = ${w}.id AND ss.quantity <> 0))`

export const binCountSql = (w = 'w') =>
  `(SELECT COUNT(*)::int FROM shelf_locations sl WHERE sl.warehouse_id = ${w}.id AND NOT (${openShelfSql('sl.')}))`

type Db = { query: (sql: string, params?: unknown[]) => Promise<unknown> }

/** Creates the open shelf when missing; its active flag (and, after a code change, its code) follow the warehouse. */
export async function syncOpenShelf(
  db: Db,
  w: { id: string; code: string; is_active: boolean },
  opts: { recode?: boolean } = {}
): Promise<void> {
  const params = [w.id, openShelfCode(w.code), w.is_active]
  await db.query(
    opts.recode
      ? `UPDATE shelf_locations SET is_active = $3, display_code = $2 WHERE warehouse_id = $1 AND ${openShelfSql()}`
      : `UPDATE shelf_locations SET is_active = $2 WHERE warehouse_id = $1 AND ${openShelfSql()}`,
    opts.recode ? params : [w.id, w.is_active]
  )
  await db.query(
    `INSERT INTO shelf_locations (warehouse_id, aisle_code, rack_code, shelf_code, bin_code, display_code, notes, is_active)
     SELECT $1, 'OPEN', 'SHELF', '01', NULL, $2, 'Default open shelf', $3
      WHERE NOT EXISTS (SELECT 1 FROM shelf_locations WHERE warehouse_id = $1 AND ${openShelfSql()})`,
    params
  )
}
