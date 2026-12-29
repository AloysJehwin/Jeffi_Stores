import { useMemo } from 'react'
import { DEFAULT_CURRENCY, type Formatters } from '@jeffi/i18n'
import { rs, rsCompact, numStr } from '@/components/admin/kit'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

export type DashMoney = { rs: (n: number) => string; rsCompact: (n: number) => string; numStr: (n: number) => string }

/** India gets the kit's amounts, short in lakh and crore; a store abroad gets whole amounts in its own currency, short
 *  from 100,000 up, and its own digit grouping. */
export function dashMoney(india: boolean, f: Formatters, currency: string): DashMoney {
  if (india) return { rs: n => rs(n, currency), rsCompact: n => rsCompact(n, currency), numStr }
  const whole = (n: number) => f.money(Math.round(n), { fractionDigits: 0 })
  return {
    rs: whole,
    rsCompact: n => (Math.abs(n) >= 1e5 ? f.number(n, { style: 'currency', currency, notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 }) : whole(n)),
    numStr: n => f.number(n),
  }
}

export function useDashMoney(): DashMoney {
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  const currency = useStoreConfig().region?.currency || DEFAULT_CURRENCY
  return useMemo(() => dashMoney(india, f, currency), [india, f, currency])
}
