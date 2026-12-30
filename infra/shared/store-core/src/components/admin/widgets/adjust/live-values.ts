'use client'

import { useCallback, useRef, useState } from 'react'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { resolveRange } from '@/lib/dashboards/ranges'
import { MAX_SERIES, type RangeSpec } from '@/lib/dashboards/types'
import { istToday } from '@/lib/overview/period'
import { runQuery } from '../stores'
import type { WidgetContext } from '../query'
import { useValueText } from '../value-text'

export interface LiveValues {
  /** Asks for the values of these measures; those already asked for are left out. */
  want: (ids: string[]) => void
  /** A measure's value, once it is here. */
  of: (id: string) => string | undefined
}

/** What measures of the catalog come to over a card's dates, fetched as they are shown. */
export function useLiveValues(range: RangeSpec | undefined, ctx: WidgetContext): LiveValues {
  const region = useStoreConfig().region
  const valueText = useValueText()
  const { from, to } = resolveRange(range, ctx.period, istToday(new Date(), region?.timeZone), region?.fyStartMonth)
  const filters = JSON.stringify(ctx.filters ?? [])
  const at = `${from} ${to} ${filters}`
  const asked = useRef(new Set<string>())
  const [known, setKnown] = useState<Record<string, string>>({})
  const want = useCallback(
    (ids: string[]) => {
      const open = [...new Set(ids)].filter((id) => !asked.current.has(`${at} ${id}`))
      for (let i = 0; i < open.length; i += MAX_SERIES) {
        const some = open.slice(i, i + MAX_SERIES)
        some.forEach((id) => asked.current.add(`${at} ${id}`))
        const own = JSON.parse(filters)
        runQuery({ series: some.map((measure) => ({ measure })), from, to, compare: 'none', ...(own.length && { filters: own }) }).then(({ result }) => {
          if (result) setKnown((k) => ({ ...k, ...Object.fromEntries(result.series.map((s) => [`${at} ${s.measure}`, valueText(s.total, s.format, { short: true }, result.currency)])) }))
        })
      }
    },
    // valueText only depends on the store
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [at]
  )
  const of = useCallback((id: string) => known[`${at} ${id}`], [known, at])
  return { want, of }
}
