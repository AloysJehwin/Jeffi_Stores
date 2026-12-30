'use client'

import { useEffect, useMemo, useState } from 'react'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { effectiveGrain } from '@/lib/dashboards/ranges'
import { isTimeChart, type WidgetConfig, type WidgetQuery, type WidgetResult } from '@/lib/dashboards/types'
import { buildQuery, type WidgetContext } from '@/lib/dashboards/widget-query'
import { istToday } from '@/lib/overview/period'
import { runQuery } from './stores'

export { buildQuery, type WidgetContext }

/** Steps a chart has on a phone at most: a 343 px card gives each about 5 px (infra/docs/MOBILE_UI.md, "no more than fit"). */
export const PHONE_STEPS = 50
const PHONE = '(max-width: 767.98px)'

/** On a phone a chart asks for a coarser step where its own would give more than fit (days over a year come as weeks).
 * Read when the question is sent, not drawn, so the first render on a phone doesn't ask twice. */
export function fitToPhone(q: WidgetQuery, type: WidgetConfig['type']): WidgetQuery {
  if (!q.grain || !isTimeChart(type) || typeof window === 'undefined' || !window.matchMedia?.(PHONE).matches) return q
  const period = { from: q.from, to: q.to }
  const grain = effectiveGrain(effectiveGrain(q.grain, period), period, PHONE_STEPS)
  return grain === q.grain ? q : { ...q, grain }
}

/** The answer to a widget's question; nothing while it is on its way. */
export function useWidgetResult(cfg: WidgetConfig, ctx: WidgetContext): { query: WidgetQuery | null; result?: WidgetResult; error?: string } {
  const region = useStoreConfig().region
  const today = istToday(new Date(), region?.timeZone)
  const q = useMemo(() => buildQuery(cfg, { ...ctx, today, fyStartMonth: region?.fyStartMonth }), [cfg, ctx, today, region?.fyStartMonth])
  const key = q ? JSON.stringify(q) : ''
  const [state, setState] = useState<{ key: string; result?: WidgetResult; error?: string } | null>(null)
  useEffect(() => {
    if (!q) return
    let live = true
    runQuery(fitToPhone(q, cfg.type)).then((r) => live && setState({ key, ...r }))
    return () => {
      live = false
    }
    // key carries every field of q
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state?.key === key ? { query: q, result: state.result, error: state.error } : { query: q }
}
