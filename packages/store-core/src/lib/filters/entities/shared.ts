import { escapeLike, type ExportColumn, type SearchClause } from '@jeffi/list-filters'

// Small builders shared by the simpler entities.

export const col = (key: string, label: string, sql: string): ExportColumn => ({ key, label, sql })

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
