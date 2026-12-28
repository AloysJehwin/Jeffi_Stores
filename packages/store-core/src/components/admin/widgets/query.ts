'use client'

import { useEffect, useMemo, useState } from 'react'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { WidgetConfig, WidgetQuery, WidgetResult } from '@/lib/dashboards/types'
import { buildQuery, type WidgetContext } from '@/lib/dashboards/widget-query'
import { istToday } from '@/lib/overview/period'
import { runQuery } from './stores'

export { buildQuery, type WidgetContext }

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
    runQuery(q).then((r) => live && setState({ key, ...r }))
    return () => {
      live = false
    }
    // key carries every field of q
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state?.key === key ? { query: q, result: state.result, error: state.error } : { query: q }
}
