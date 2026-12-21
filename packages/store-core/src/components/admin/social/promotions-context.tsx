'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '@/components/admin/channels/ui'
import type { PostPromotion } from './shared'
import { useLiveRefresh } from '@/lib/client/live-refresh'

// The post -> Meta campaign links, fetched once for the Social posts tabs and again after a promote.
interface Value {
  byPost: Record<string, PostPromotion[]>
  reload: () => void
}

const Ctx = createContext<Value>({ byPost: {}, reload: () => {} })

export function PromotionsProvider({ children }: { children: ReactNode }) {
  const [rows, setRows] = useState<PostPromotion[]>([])
  const [key, setKey] = useState(0)
  const reload = useCallback(() => setKey(k => k + 1), [])
  useEffect(() => {
    api<{ promotions: PostPromotion[] }>('/api/admin/social-posts/promotions').then(r => r?.ok && setRows(r.data.promotions ?? []), () => {})
  }, [key])
  useLiveRefresh(reload)
  const byPost = useMemo(() => {
    const m: Record<string, PostPromotion[]> = {}
    for (const p of rows) (m[p.postId] ??= []).push(p)
    return m
  }, [rows])
  const value = useMemo(() => ({ byPost, reload }), [byPost, reload])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const usePromotions = () => useContext(Ctx)
