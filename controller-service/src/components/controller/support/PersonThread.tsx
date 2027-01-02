'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft, Mail, MessageCircle, MessagesSquare } from 'lucide-react'
import { JumpToLatest, OlderHistory } from '@/components/chat/OlderHistory'
import { useOlderHistory } from '@/components/chat/useOlderHistory'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { historyParams, prependOlder } from '@/lib/shared/chat-history'
import { INBOX_BASE, INBOX_CHANNELS, type PersonDetail, type PersonMessage, type PersonResponse, type TimelineResponse } from '@controller/lib/owner-support/inbox-types'
import type { OwnerMessage, SupportChannel } from '@controller/lib/owner-support/types'
import OwnerMessageRow from './OwnerMessageRow'
import PersonComposer from './PersonComposer'
import TeamWaMessageRow from './TeamWaMessageRow'
import { customerLanguage } from '@/lib/support/lang-detect'
import PersonTop, { type View } from './PersonTop'
import { channelText, responseError, type Translate } from './text'
import { useChatLang } from './useChatLang'
import { theirText, useTheirTranslations } from './useTheirTranslations'

export const CHANNEL_ICON = { whatsapp: MessageCircle, email: Mail, chat: MessagesSquare } as const
// Live refresh does the work; this only covers a missed event.
const POLL_MS = 30_000
const JSON_HDR = { 'content-type': 'application/json' }

// i18n-keys: controller.console.support.person.number.*

const isTmp = (m: PersonMessage) => m.id.startsWith('tmp-')
const byTime = (a: PersonMessage, b: PersonMessage) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const timelineUrl = (id: string, cursor: string | null, view: View) => `${INBOX_BASE}/${id}/messages?${historyParams(cursor)}${view === 'all' ? '' : `&channel=${view}`}`

/** A refresh's newest page into what is held: replaced by id, new ones added, a send in flight kept last. */
function mergeThread(held: PersonMessage[], page: PersonMessage[]): PersonMessage[] {
  const ids = new Set(page.map(m => m.id))
  const kept = held.filter(m => !ids.has(m.id))
  return [...[...kept.filter(m => !isTmp(m)), ...page].sort(byTime), ...kept.filter(isTmp)]
}

/** The channel of a message in the All view; WhatsApp also names the number. */
function Mark({ t, m }: { t: Translate; m: PersonMessage }) {
  const Icon = CHANNEL_ICON[m.channel]
  const label = m.number ? `${channelText(t, m.channel)} · ${t(`support.person.number.${m.number}`)}` : channelText(t, m.channel)
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex shrink-0">
      <Icon className="h-3 w-3" aria-hidden />
    </span>
  )
}

const theirs = (m: PersonMessage) => (m.owner ? m.owner.sender === 'owner' : m.team?.direction === 'in')

/** One person in Support: every conversation of theirs as one timeline, a switch per channel, status, assignment,
 *  take over, and the reply box. `id` is any conversation of theirs; a new `sent` says a message went out to them from
 *  elsewhere on the page. */
export default function PersonThread({
  id,
  sent = 0,
  me,
  meName,
  onChange,
  onClose,
  infoOpen = false,
  onToggleInfo,
  onOpenIncident,
}: {
  id: string
  sent?: number
  me: string | null
  meName: string | null
  onChange: (p: PersonDetail) => void
  onClose: () => void
  infoOpen?: boolean
  onToggleInfo?: () => void
  /** Shows "Report as an incident"; opens the incident it went into. */
  onOpenIncident?: (incidentId: string) => void
}) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [person, setPerson] = useState<PersonDetail | null>(null)
  const [view, setView] = useState<View>('all')
  const [shown, setShown] = useState<View | null>(null)
  const [messages, setMessages] = useState<PersonMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [metaError, setMetaError] = useState<string | null>(null)
  const [retryError, setRetryError] = useState<Record<string, string>>({})
  const [lang, setLang] = useChatLang()
  const translations = useTheirTranslations(person ? id : null, messages, lang)
  const threadRef = useRef<HTMLDivElement>(null)
  const held = useRef(messages)
  held.current = messages
  const viewRef = useRef(view)
  viewRef.current = view
  // Sends in flight: a refresh waits for them.
  const busy = useRef(0)
  const reading = useRef(false)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const load = useCallback(async () => {
    if (busy.current) return
    const v = viewRef.current
    const [pr, mr] = await Promise.all([fetch(`${INBOX_BASE}/${id}`).catch(() => null), fetch(timelineUrl(id, null, v)).catch(() => null)])
    if (busy.current || v !== viewRef.current) return
    if (!pr?.ok || !mr?.ok) {
      const bad = !pr?.ok ? pr : mr
      setLoadError(bad ? await responseError(t, bad) : t('support.conversation.loadError'))
      return
    }
    const { person: p } = (await pr.json()) as PersonResponse
    const page = (await mr.json()) as TimelineResponse
    setLoadError(null)
    setPerson(p)
    // The newest page: one that reaches what is held keeps the older pages already loaded; a gap starts over.
    const joins = page.messages.some(m => held.current.some(x => x.id === m.id))
    setMessages(prev => (joins ? mergeThread(prev, page.messages) : page.messages))
    if (!joins) setHasMore(page.hasMore)
    setShown(v)
    onChangeRef.current(p)
    // Open means read. The person's GET read their owner conversations; Team chats are read here (needs support:write,
    // so a refusal is not asked again).
    if (p.unread > 0 && !reading.current) {
      reading.current = true
      void fetch(`${INBOX_BASE}/${id}`, { method: 'PATCH', headers: JSON_HDR, body: JSON.stringify({ read: true }) })
        .then(r => {
          if (r.ok) reading.current = false
        })
        .catch(() => null)
    }
  }, [id, t])

  // A channel shows its own page from the start.
  useEffect(() => {
    held.current = []
    setMessages([])
    setHasMore(false)
    void load()
  }, [load, view])

  const seen = useRef(sent)
  useEffect(() => {
    if (seen.current === sent) return
    seen.current = sent
    void load()
  }, [sent, load])

  useLiveRefresh(() => void load())
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') void load()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [load])

  const loadOlder = useCallback(async () => {
    const first = held.current.find(m => !isTmp(m))
    if (!first) return false
    const v = viewRef.current
    const r = await fetch(timelineUrl(id, first.id, v))
    if (!r.ok) throw new Error(await responseError(t, r))
    const d = (await r.json()) as TimelineResponse
    if (v !== viewRef.current) return false
    setMessages(prev => prependOlder(prev, d.messages, m => m.id))
    setHasMore(d.hasMore)
    return d.messages.length > 0
  }, [id, t])

  const ready = !!person && shown === view
  const history = useOlderHistory({ scrollRef: threadRef, firstKey: messages[0]?.id ?? null, hasMore, loadOlder, enabled: ready, resetKey: `${id}:${view}` })
  // New messages follow you only at the bottom (your own send always); older pages keep your place.
  const newest = messages.at(-1)
  useLayoutEffect(() => {
    if (threadRef.current && (history.atBottom || (newest && isTmp(newest)))) history.toBottom()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest?.id, ready])

  const patch = async (body: Record<string, unknown>) => {
    setMetaError(null)
    const r = await fetch(`${INBOX_BASE}/${id}`, { method: 'PATCH', headers: JSON_HDR, body: JSON.stringify(body) }).catch(() => null)
    if (!r?.ok) {
      setMetaError(r ? await responseError(t, r) : t('support.conversation.saveError'))
      return
    }
    const { person: p } = (await r.json()) as PersonResponse
    setPerson(p)
    onChange(p)
  }

  const setOwner = (messageId: string, owner: OwnerMessage) => setMessages(prev => prev.map(x => (x.id === messageId ? { ...x, owner } : x)))
  const retry = async (m: OwnerMessage) => {
    setRetryError(p => ({ ...p, [m.id]: '' }))
    const again: OwnerMessage = { ...m, status: 'sending', error: null }
    setOwner(m.id, again)
    const r = await fetch(`/api/admin/ecom/support/conversations/${m.conversationId}/messages/${m.id}/retry`, { method: 'POST' }).catch(() => null)
    if (!r?.ok) {
      const why = r ? t('support.conversation.retryFailed', { reason: await responseError(t, r) }) : t('support.conversation.retryOffline')
      setOwner(m.id, m)
      setRetryError(p => ({ ...p, [m.id]: why }))
      return
    }
    const d = (await r.json()) as { message: OwnerMessage }
    setOwner(m.id, d.message)
    void load()
  }

  const onPending = useCallback((m: PersonMessage) => {
    busy.current += 1
    setMessages(prev => [...prev, m])
  }, [])
  const onSettled = useCallback(
    (tempId: string | null, m: PersonMessage | null, p?: PersonDetail) => {
      if (tempId) busy.current = Math.max(0, busy.current - 1)
      setMessages(prev => {
        const rest = tempId ? prev.filter(x => x.id !== tempId) : prev
        return m ? mergeThread(rest, [m]) : rest
      })
      if (p) {
        setPerson(p)
        onChangeRef.current(p)
      }
      if (m) void load()
    },
    [load]
  )

  if (!person) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col">
        <div className="border-b border-border-default bg-surface-elevated p-2 lg:hidden">
          <button type="button" onClick={onClose} className="inline-flex h-9 items-center gap-1 whitespace-nowrap px-2 text-xs text-foreground-muted max-md:h-11">
            <ArrowLeft className="h-4 w-4" aria-hidden /> {t('support.inboxBack')}
          </button>
        </div>
        <p className={`m-auto p-6 text-sm ${loadError ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`} role={loadError ? 'alert' : undefined}>
          {loadError ?? tc('status.loading')}
        </p>
      </div>
    )
  }

  const channels = INBOX_CHANNELS.filter(c => person.channels.some(s => s.channel === c))
  const lastInbound = [...messages].reverse().find(theirs)
  const lastText = lastInbound ? lastInbound.owner?.body ?? lastInbound.team?.body ?? null : null
  const theirLang = customerLanguage(messages.map(theirText).filter((x): x is string => !!x), null)
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-surface-secondary">
      <PersonTop
        person={person}
        me={me}
        view={view}
        onView={setView}
        channels={channels}
        lang={lang}
        onLanguage={setLang}
        patch={body => void patch(body)}
        onClose={onClose}
        infoOpen={infoOpen}
        onToggleInfo={onToggleInfo}
        onOpenIncident={onOpenIncident}
        metaError={metaError}
      />

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={threadRef} data-chat-log="" aria-label={t('support.conversation.messages')} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2 py-3 sm:px-4">
          {loadError && (
            <p role="alert" className="py-2 text-center text-xs text-red-600 dark:text-red-400">
              {loadError}
            </p>
          )}
          {!ready && !loadError && <p className="py-8 text-center text-xs text-foreground-muted">{tc('status.loading')}</p>}
          {ready && <OlderHistory {...history} hasMore={hasMore} />}
          {ready && messages.length === 0 && <p className="py-8 text-center text-xs text-foreground-muted">{t('support.conversation.empty')}</p>}
          {ready &&
            messages.map(m => {
              // A note went nowhere, so it names no channel.
              const mark = view === 'all' && (m.owner ?? m.team)?.kind !== 'note' ? <Mark t={t} m={m} /> : undefined
              if (m.owner) return <OwnerMessageRow key={m.id} m={m.owner} me={me} mark={mark} translation={translations[m.id]} retryError={retryError[m.id] || undefined} onRetry={retry} />
              return m.team ? <TeamWaMessageRow key={m.id} m={m.team} me={me} mark={mark} translation={translations[m.id]} /> : null
            })}
        </div>
        <JumpToLatest show={!history.atBottom} onClick={() => history.toBottom(true)} />
      </div>

      <PersonComposer person={person} view={view} me={me} meName={meName} lastInbound={lastText} lang={lang} theirLang={theirLang} onPending={onPending} onSettled={onSettled} />
    </div>
  )
}
