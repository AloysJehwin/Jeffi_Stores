import { buildWhere } from './clauses'
import { MAX_COLUMN_IDS, type ListColumn, type ListColumnMeta } from './columns'
import type { SortDef } from './sort'
import type { FilterCtx, FilterEntity } from './types'

// Own columns on the server: what a list offers, the values of the rows a page shows, and their sorts.

/** Whether the caller holds a scope. */
export type GrantsScope = (scope: string) => boolean
const NO_GRANTS: GrantsScope = () => false

/** The extra columns of a list the caller may read: one with its own scope only where `grants` gives it. None for UNION
 *  lists, whose rows come from several tables. */
export const listColumnsOf = (entity: FilterEntity, grants: GrantsScope = NO_GRANTS): ListColumn[] =>
  entity.branches?.length ? [] : (entity.columns ?? []).filter(c => !c.scope || grants(c.scope))

/** What an export may add: a column with its own scope where that is the list's export scope, which exporting takes. */
export const exportGrants = (entity: FilterEntity): GrantsScope => scope => scope === entity.exportScope

export const columnMeta = (entity: FilterEntity, grants?: GrantsScope): ListColumnMeta[] =>
  listColumnsOf(entity, grants).map(c => ({
    key: c.key,
    label: c.label ?? c.key,
    format: c.format,
    sortable: c.sort !== false && !c.scope,
    ...(c.words ? { words: c.words } : {}),
  }))

/**
 * The chosen columns of the given rows, held to the list's own base conditions (and its context-bound
 * ones), so a request can never read a row the list wouldn't show. Null when there is nothing to read.
 */
export function columnValuesQuery(
  entity: FilterEntity,
  keys: string[],
  ids: string[],
  ctx: FilterCtx = {},
  grants?: GrantsScope
): { sql: string; params: unknown[]; columns: ListColumn[] } | null {
  const all = listColumnsOf(entity, grants)
  const columns = [...new Set(keys)].map(k => all.find(c => c.key === k)).filter((c): c is ListColumn => !!c)
  const rows = [...new Set(ids)].filter(id => typeof id === 'string' && id.length <= 64).slice(0, MAX_COLUMN_IDS)
  if (!columns.length || !rows.length) return null
  const w = buildWhere(entity, {}, 1, { ctx })
  const params = [...w.params, rows]
  const pk = `${entity.alias}.${entity.pk ?? 'id'}`
  const conds = [...w.conditions, `(${pk})::text = ANY($${params.length}::text[])`]
  const sql = `SELECT (${pk})::text AS "__id", ${columns.map((c, i) => `(${c.sql}) AS "c${i}"`).join(', ')}
     FROM ${entity.root} ${entity.alias}
     WHERE ${conds.join(' AND ')}`
  return { sql, params, columns }
}

/** Sort key → ORDER BY expression of each sortable extra column (none with its own scope). */
export const columnSorts = (entity: FilterEntity): Record<string, string> =>
  Object.fromEntries(listColumnsOf(entity).filter(c => c.sort !== false).map(c => [c.key, typeof c.sort === 'string' ? c.sort : c.sql]))

/** A list's sorts with its extra columns added; its own keys win. */
export const withColumnSorts = (def: SortDef, entity: FilterEntity): SortDef => ({ ...def, sorts: { ...columnSorts(entity), ...def.sorts } })
