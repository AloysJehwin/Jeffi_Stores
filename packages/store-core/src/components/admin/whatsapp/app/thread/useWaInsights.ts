'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useWaEvents } from '@/components/admin/whatsapp/app/events'
import type { AiInsight } from '@/lib/support/inbox-types'
import type { SupportEvent } from '@/lib/support/types'
import { chatPath, wa } from './api'

const byNewest = (a: AiInsight, b: AiInsight) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)

/** What the inbox AI read in this chat (newest first) and the chat summary; live via `insight` events. */
export function useWaInsights(chatId: string, enabled: boolean) {
  const [insights, setInsights] = useState<AiInsight[]>([])
  const [summary, setSummary] = useState<{ text: string; at: string | null } | null>(null)
  const idRef = useRef(chatId)
  idRef.current = chatId

  useEffect(() => {
    setInsights([])
    setSummary(null)
    if (!enabled) return
    let dead = false
    wa.api(chatPath(chatId, 'ai')).then(r => {
      if (dead || !r.ok) return
      setInsights(((r.data.insights ?? []) as AiInsight[]).slice().sort(byNewest))
      setSummary(r.data.summary ?? null)
    })
    return () => {
      dead = true
    }
  }, [chatId, enabled])

  const upsert = useCallback((i: AiInsight) => setInsights(prev => [...prev.filter(x => x.id !== i.id), i].sort(byNewest)), [])
  useWaEvents(
    useCallback(
      (e: SupportEvent) => {
        if (e.kind === 'insight' && e.sessionId === idRef.current) upsert(e.insight)
      },
      [upsert]
    )
  )
  return { insights, summary, setSummary, upsert }
}
