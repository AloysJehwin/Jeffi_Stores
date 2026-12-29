import 'server-only'
import { cleanColumnChoice, columnMeta, columnValuesQuery, LIST_KEY_RE, type FilterEntity, type GrantsScope, type ListColumnMeta } from '@jeffi/list-filters'
import { filterContext, withTimeout } from '@/lib/filters/run'
import { query, queryMany } from '@/lib/shared/db'

// Own columns: each admin's choice per list (admin_list_columns), what a list offers, and the values
// of the rows a page shows. `grants` holds the admin's scopes: a column with its own scope needs it.

const VALUES_TIMEOUT = '8s'

export const isListKey = (key: unknown): key is string => typeof key === 'string' && key.length <= 64 && LIST_KEY_RE.test(key)

/** Every list the admin set up, for the admin layout: list key → stored columns. */
export async function getListColumns(adminId: string): Promise<Record<string, string[]>> {
  const rows = await queryMany<{ list_key: string; columns: string[] }>(`SELECT list_key, columns FROM admin_list_columns WHERE admin_id = $1`, [adminId])
  return Object.fromEntries(rows.map(r => [r.list_key, r.columns]))
}

/** Stores the admin's columns on a list (cleaned; extras only those the list offers); null or empty resets it. */
export async function saveListColumns(adminId: string, listKey: string, raw: unknown, entity: FilterEntity | null, grants?: GrantsScope): Promise<string[] | null> {
  const extras = new Set(entity ? columnMeta(entity, grants).map(c => c.key) : [])
  const columns = raw === null ? null : cleanColumnChoice(raw, extras)
  if (!columns?.length) {
    await query(`DELETE FROM admin_list_columns WHERE admin_id = $1 AND list_key = $2`, [adminId, listKey])
    return null
  }
  await query(
    `INSERT INTO admin_list_columns (admin_id, list_key, columns, updated_at) VALUES ($1, $2, $3::text[], now())
     ON CONFLICT (admin_id, list_key) DO UPDATE SET columns = EXCLUDED.columns, updated_at = now()`,
    [adminId, listKey, columns]
  )
  return columns
}

export const listColumnMeta = (entity: FilterEntity | null, grants?: GrantsScope): ListColumnMeta[] => (entity ? columnMeta(entity, grants) : [])

/** For the admin layout: the admin's choices, and what each of those lists offers, so a page draws its columns at once. */
export async function listColumnsInitial(adminId: string, grants?: GrantsScope): Promise<{ choices: Record<string, string[]>; meta: Record<string, ListColumnMeta[]> }> {
  const choices = await getListColumns(adminId)
  const { getEntity } = await import('@/lib/filters/registry')
  const meta: Record<string, ListColumnMeta[]> = {}
  for (const list of Object.keys(choices)) {
    const entity = getEntity(list)
    if (entity) meta[list] = columnMeta(entity, grants)
    else delete choices[list]
  }
  return { choices, meta }
}

/** The chosen extra columns of the given rows: id → key → value. Rows the list wouldn't show are left out. */
export async function listColumnValues(entity: FilterEntity, keys: string[], ids: string[], grants?: GrantsScope): Promise<Record<string, Record<string, unknown>>> {
  const ctx = await filterContext(entity, {})
  const q = columnValuesQuery(entity, keys, ids, ctx, grants)
  if (!q) return {}
  const rows = await withTimeout(entity.db, VALUES_TIMEOUT, c => c.query<Record<string, unknown>>(q.sql, q.params).then(r => r.rows))
  const out: Record<string, Record<string, unknown>> = {}
  for (const r of rows) out[String(r.__id)] = Object.fromEntries(q.columns.map((c, i) => [c.key, r[`c${i}`] ?? null]))
  return out
}
