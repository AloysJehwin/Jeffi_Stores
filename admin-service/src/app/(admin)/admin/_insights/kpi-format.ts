import { useMemo } from 'react'
import type { Formatters } from '@jeffi/i18n'
import { count, money, when } from '@/components/admin/kit'
import { formatKpi, type KpiFormat } from '@/lib/overviews/ops-kpi'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

type Num = number | null | undefined

export type StoreKpiFormats = {
  formatKpi: (v: number | null, f: KpiFormat) => string
  money: (v: Num, digits?: number) => string
  /** One item's price or cost: abroad with its cents, in India as `money` writes it. */
  price: (v: Num) => string
  count: (v: Num) => string
  when: (v: string | null | undefined) => string
}

/** Overview figures. India keeps the shared helpers as they are; abroad amounts are in the store's currency and counts
 *  use its digit grouping, times its clock. Percentages, hours and days carry nothing Indian, so they stay with formatKpi. */
export function storeKpiFormats(india: boolean, f: Formatters): StoreKpiFormats {
  if (india) return { formatKpi, money, price: v => money(v), count, when: v => when(v) }
  const ok = (v: Num): v is number => v != null && Number.isFinite(v)
  return {
    formatKpi: (v, fmt) => {
      if (!ok(v)) return '-'
      if (fmt === 'money') return Math.abs(v) < 100 && !Number.isInteger(v) ? f.money(v, { fractionDigits: 2 }) : f.money(Math.round(v), { fractionDigits: 0 })
      if (fmt === 'count') return f.number(Math.round(v))
      return formatKpi(v, fmt)
    },
    money: (v, digits = 0) => (ok(v) ? f.money(v, { fractionDigits: digits }) : '-'),
    price: v => (ok(v) ? f.money(v) : '-'),
    count: v => (ok(v) ? f.number(Math.round(v)) : '-'),
    when: v => (v ? f.date(v, { dateStyle: 'medium', timeStyle: 'short' }) : '-'),
  }
}

export function useStoreKpiFormats(): StoreKpiFormats {
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  return useMemo(() => storeKpiFormats(india, f), [india, f])
}
