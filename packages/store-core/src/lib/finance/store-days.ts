// The store's business days in SQL: its own zone, read from its settings (India's when unset), cut at its midnight.

export const STORE_TZ = '(SELECT public.store_tz())'

/** Timestamp `expr` within the store's days [from, to], both SQL date expressions ($1, '2026-12-01'). */
export const inStoreDays = (expr: string, from: string, to: string) =>
  `${expr} >= (${from}::date::timestamp AT TIME ZONE ${STORE_TZ}) AND ${expr} < ((${to}::date + 1)::timestamp AT TIME ZONE ${STORE_TZ})`

/** Timestamp `expr` before the store's day `day` began. */
export const beforeStoreDay = (expr: string, day: string) => `${expr} < (${day}::date::timestamp AT TIME ZONE ${STORE_TZ})`

/** The store's day a timestamp falls on. */
export const STORE_TODAY = `(NOW() AT TIME ZONE ${STORE_TZ})::date`
export const storeDay = (expr: string) => `(${expr} AT TIME ZONE ${STORE_TZ})::date`

/** The store's month a timestamp falls on, as YYYY-MM. */
export const storeMonth = (expr: string) => `TO_CHAR(${storeDay(expr)}, 'YYYY-MM')`
