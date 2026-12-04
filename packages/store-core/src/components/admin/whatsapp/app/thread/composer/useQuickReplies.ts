'use client'

import { useCallback, useRef, useState } from 'react'
import type { WaQuickReply } from '@/lib/support/inbox-types'
import { waApi } from '../../api'
import { LOCAL_KEY, loadLocalReplies, shortcutFor } from './quick-replies'

/** The team's quick replies, fetched on first `ensure()` (typing "/" or opening the panel). */
export function useQuickReplies() {
  const [replies, setReplies] = useState<WaQuickReply[]>([])
  const [loaded, setLoaded] = useState(false)
  const started = useRef(false)

  const reload = useCallback(async () => {
    const r = await waApi<{ replies?: WaQuickReply[] }>('quick-replies')
    if (r.ok && Array.isArray(r.data.replies)) setReplies(r.data.replies)
    setLoaded(true)
  }, [])
  const ensure = useCallback(() => {
    if (started.current) return
    started.current = true
    void reload()
  }, [reload])

  /** POSTs each locally saved reply with a generated shortcut; resolves with how many were added. */
  const importLocal = useCallback(async () => {
    const taken = new Set(replies.map(r => r.shortcut))
    let added = 0
    for (const body of loadLocalReplies()) {
      const r = await waApi('quick-replies', 'POST', { shortcut: shortcutFor(body, taken), body: body.slice(0, 4096) })
      if (r.ok) added++
    }
    if (added) {
      try {
        localStorage.removeItem(LOCAL_KEY())
      } catch {
        /* private mode */
      }
    }
    await reload()
    return added
  }, [replies, reload])

  return { replies, loaded, ensure, reload, importLocal }
}
