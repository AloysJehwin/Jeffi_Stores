'use client'

import { ChatAppShell, ChatEmptyState } from '@/components/admin/chat-app/ChatAppShell'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { OpsApiProvider, WHATSAPP_API } from '@/components/admin/support/ops-api'
import type { InboxSettings, WhatsAppConnection } from '@/lib/support/inbox-types'
import { withLiveWindow, type SupportSession } from '@/lib/support/types'
import { waApi } from './api'
import BusinessHeader from './BusinessHeader'
import ChatList from './ChatList'
import { WaAppProvider, type WaAppValue, type WaMe } from './context'
import { WaEventsProvider, useWaEvents } from './events'
import WaInfoPane from './info/WaInfoPane'
import LinkPanel from './LinkPanel'
import ReconnectBanner from './ReconnectBanner'
import SettingsDrawer from './SettingsDrawer'
import WaThread from './thread/WaThread'
import WaAppSkeleton from './WaAppSkeleton'

interface Boot {
  connection: WhatsAppConnection
  settings: InboxSettings
  me: WaMe
}

const WIDE = '(min-width: 1400px)'
const isWide = () => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches

function setUrlChat(id: string | null) {
  try {
    const u = new URL(window.location.href)
    if (id) u.searchParams.set('c', id)
    else u.searchParams.delete('c')
    window.history.replaceState(window.history.state, '', u)
  } catch {
    /* not in a browser */
  }
}

/** Linked: chat list | thread | info pane. Phone width shows one at a time (list, then the thread with a back button). */
function Shell() {
  const t = useTranslations('admin.customers')
  const [chat, setChat] = useState<SupportSession | null>(null)
  const [external, setExternal] = useState<SupportSession | null>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsMounted, setSettingsMounted] = useState(false)

  const select = useCallback((c: SupportSession) => {
    setChat(c)
    setUrlChat(c.id)
    setInfoOpen(isWide())
    if (c.unread > 0 || c.markedUnread) {
      setExternal({ ...c, unread: 0, markedUnread: false })
      void waApi(`chats/${c.id}/read`, 'POST')
    }
  }, [])

  // Deep link: ?c=<sessionId> (Send on WhatsApp, notifications).
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('c')
    if (!id) return
    let dead = false
    waApi<{ chat: SupportSession }>(`chats/${id}`).then(r => {
      if (dead) return
      if (r.ok && r.data.chat) select(r.data.chat)
      else setUrlChat(null)
    })
    return () => {
      dead = true
    }
  }, [select])

  const changed = useCallback((c: SupportSession) => {
    setChat(c)
    setExternal(c)
  }, [])
  const back = useCallback(() => {
    setChat(null)
    setInfoOpen(false)
    setUrlChat(null)
  }, [])

  // Keep the open chat's header current (assignment, labels, timers…) from live session events.
  useWaEvents(e => {
    if (e.kind === 'session' && e.sessionId === chat?.id) setChat(c => (c ? { ...c, ...e.session } : c))
    if (e.kind === 'message' && e.sessionId === chat?.id) setChat(c => c && withLiveWindow(c, e.message))
  })

  return (
    <ChatAppShell
      open={!!chat}
      infoOpen={infoOpen}
      list={
        <>
          <BusinessHeader
            settingsOpen={settingsOpen}
            onOpenSettings={() => {
              setSettingsMounted(true)
              setSettingsOpen(true)
            }}
          />
          <ChatList selectedId={chat?.id ?? null} onSelect={select} externalChat={external} />
        </>
      }
      listOverlay={
        settingsMounted && (
          <div className={`absolute inset-0 z-30 transition-transform duration-200 ${settingsOpen ? 'translate-x-0' : 'invisible -translate-x-full rtl:translate-x-full'}`} aria-hidden={!settingsOpen}>
            <SettingsDrawer onClose={() => setSettingsOpen(false)} />
          </div>
        )
      }
      thread={
        chat && (
          <OpsApiProvider value={WHATSAPP_API}>
            <WaThread key={chat.id} chat={chat} onBack={back} onToggleInfo={() => setInfoOpen(v => !v)} infoOpen={infoOpen} onChatChange={changed} />
          </OpsApiProvider>
        )
      }
      empty={
        <ChatEmptyState
          icon={<MessageCircle className="h-8 w-8" />}
          title={t('waApp.app.emptyTitle')}
          body={t('waApp.app.emptyBody')}
        />
      }
      info={chat && <WaInfoPane key={chat.id} chat={chat} onClose={() => setInfoOpen(false)} onChatChange={changed} />}
    />
  )
}

/** The WhatsApp page: bootstraps the connection, then shows the link flow or the three-pane client. */
export default function WhatsAppApp() {
  const t = useTranslations('admin.customers')
  const [boot, setBoot] = useState<Boot | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/whatsapp', { cache: 'no-store' })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d?.error || (r.status === 403 ? t('waApp.app.noAccess') : t('waApp.app.loadFailedStatus', { status: r.status })))
      setBoot({ connection: d.connection, settings: d.settings, me: d.me })
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('waApp.app.loadFailed'))
    }
    // Stable: a new translator after a server refresh must not re-bootstrap the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const value = useMemo<WaAppValue | null>(() => (boot ? { ...boot, refresh: load } : null), [boot, load])

  if (error && !boot) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-foreground-muted [overflow-wrap:anywhere]">{error}</p>
        <button type="button" onClick={() => void load()} className="text-sm font-medium text-primary-600 hover:underline dark:text-primary-400">{t('waApp.tryAgain')}</button>
      </div>
    )
  }
  if (!boot || !value) return <WaAppSkeleton />
  if (!boot.connection.connected) return <LinkPanel connection={boot.connection} me={boot.me} onLinked={() => void load()} />
  return (
    <WaAppProvider value={value}>
      <WaEventsProvider>
        <div className="flex h-full min-h-0 flex-col">
          <ReconnectBanner connection={boot.connection} me={boot.me} onLinked={connection => setBoot(b => (b ? { ...b, connection } : b))} />
          <div className="min-h-0 flex-1">
            <Shell />
          </div>
        </div>
      </WaEventsProvider>
    </WaAppProvider>
  )
}
