'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import type { SupportSession } from '@/lib/support/types'
import { chatTitle } from '../api'
import { useWaEvents } from '../events'
import { isMuted, playBlip } from './sound'

interface Opts {
  selectedId: string | null
  /** The row for a session id, when the list has it. */
  getChat: (id: string) => SupportSession | undefined
  /** Opens a chat (from a desktop notification click). */
  openChat: (id: string) => void
}

/** Sound + desktop notification for each live customer message on the page; quiet for the open chat while the tab is visible. */
export function useWaAlerts({ selectedId, getChat, openChat }: Opts) {
  const t = useTranslations('admin.customers')
  const sel = useRef(selectedId)
  sel.current = selectedId
  const open = useRef(openChat)
  open.current = openChat

  useWaEvents(e => {
    if (e.kind !== 'message' || e.message.sender !== 'customer') return
    const row = getChat(e.sessionId)
    if (row && row.waProvider && row.waProvider !== 'meta') return
    const visible = typeof document === 'undefined' || document.visibilityState === 'visible'
    if (visible && e.sessionId === sel.current) return
    if (!isMuted()) playBlip()
    if (visible || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    try {
      const n = new Notification(row ? chatTitle(row, t('waApp.unknownContact')) : t('waApp.alerts.newMessage'), { body: e.message.text || t('waApp.attachment'), tag: `wa-${e.sessionId}` })
      n.onclick = () => {
        window.focus()
        open.current(e.sessionId)
        n.close()
      }
    } catch {
      /* notifications unavailable */
    }
  })
}

/** "(N) <title>" like WhatsApp Web; the original title comes back on unmount. */
export function useUnreadTitle(unread: number) {
  const base = useRef<string | null>(null)
  useEffect(() => {
    base.current ??= document.title.replace(/^\(\d+\) /, '')
    document.title = unread > 0 ? `(${unread}) ${base.current}` : base.current
  }, [unread])
  useEffect(
    () => () => {
      if (base.current !== null) document.title = base.current
    },
    []
  )
}
