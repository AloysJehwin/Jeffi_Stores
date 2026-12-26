import { escapeLike, type ExportColumn, type FilterEntity, type FilterOption, type KeyedField, type SearchClause } from '@jeffi/list-filters'

// Small builders shared by the simpler entities.

export const col = (key: string, label: string, sql: string): ExportColumn => ({ key, label, sql })

/** A stored code in the words of the list's filters ("cod_collected" → "COD collected"); a code they don't know as it is. */
export const worded = (sql: string, options: readonly FilterOption[]) =>
  `CASE ${sql}::text ${options.map(o => `WHEN '${o.value}' THEN '${o.label.replace(/'/g, "''")}'`).join(' ')} ELSE ${sql}::text END`

/** What a list's filter offers for one of its fields. */
export const choicesOf = <K extends string>(fields: readonly KeyedField<K>[], key: K): FilterOption[] => fields.find(f => f.key === key)?.options ?? []

/** A list of the shared package whose export writes these columns' codes in words. */
export function exportInWords<K extends string>(e: FilterEntity<K>, words: Record<string, readonly FilterOption[]>): FilterEntity<K> {
  const say = (key: string, sql: string) => (words[key] ? worded(sql, words[key]) : sql)
  const sayAll = (columns: Record<string, string>) => Object.fromEntries(Object.entries(columns).map(([key, sql]) => [key, say(key, sql)]))
  return {
    ...e,
    export: e.export && { ...e.export, columns: e.export.columns.map(c => ({ ...c, sql: say(c.key, c.sql) })) },
    branches: e.branches?.map(b => (b.export ? { ...b, export: { ...b.export, columns: sayAll(b.export.columns) } } : b)),
  }
}

/** The store's clock in SQL, read once a query ('Asia/Kolkata' for an Indian store, and while none is set). */
export const STORE_TZ = '(SELECT public.store_tz())'

const LOCAL_FORMATS = { day: 'YYYY-MM-DD', minute: 'YYYY-MM-DD HH24:MI', second: 'YYYY-MM-DD HH24:MI:SS' } as const

/** A timestamp as the store's wall-clock text. */
export const localTime = (e: string, unit: keyof typeof LOCAL_FORMATS = 'minute') => `to_char(${e} AT TIME ZONE ${STORE_TZ}, '${LOCAL_FORMATS[unit]}')`

/** A keyset column that may be NULL (old rows): NULLs sort first instead of ending the export. */
export const nullableTs = (e: string) => `COALESCE(${e}, 'epoch'::timestamptz)`

export const yesNo = (e: string) => `CASE WHEN ${e} THEN 'Yes' ELSE 'No' END`

/** Escaped substring match of one param over several expressions. */
export function containsSearch(exprs: string[], q: string, idx: number): SearchClause {
  const p = `$${idx}`
  return {
    clause: `(${exprs.map(e => `${e} ILIKE ${p}`).join(' OR ')})`,
    params: [`%${escapeLike(q.trim())}%`],
    nextIdx: idx + 1,
  }
}

/** What a movement (it) belongs to. A counter sale takes its stock as an order does, so its rows say 'order'. */
export const LEDGER_REFERENCE = `CASE WHEN it.reference_type = 'order' AND EXISTS (SELECT 1 FROM cash_sales lcs WHERE lcs.id = it.reference_id)
  THEN 'cash_sale' ELSE it.reference_type END`
