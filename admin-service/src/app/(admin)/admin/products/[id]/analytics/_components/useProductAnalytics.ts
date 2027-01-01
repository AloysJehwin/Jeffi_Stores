'use client'

import { useRef, useState } from 'react'
import type { AnalyticsData } from './analytics'

/** Server-rendered analytics for the first range; refetches when the range or the item whose prices are followed changes. */
export function useProductAnalytics(productId: string, initial: AnalyticsData) {
  const [data, setData] = useState<AnalyticsData>(initial)
  const [days, setDays] = useState(initial.days)
  const [item, setItem] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const last = useRef(0)

  async function load(d: number, of: string | null) {
    const mine = ++last.current
    setLoading(true)
    setDays(d)
    setItem(of)
    try {
      const res = await fetch(`/api/admin/products/${productId}/analytics?days=${d}${of ? `&item=${of}` : ''}`, { credentials: 'include' })
      const next = res.ok ? await res.json() : null
      if (next && mine === last.current) setData(next)
    } finally {
      if (mine === last.current) setLoading(false)
    }
  }

  return { data, days, item, loading, changeRange: (d: number) => load(d, item), pickItem: (of: string) => load(days, of) }
}
