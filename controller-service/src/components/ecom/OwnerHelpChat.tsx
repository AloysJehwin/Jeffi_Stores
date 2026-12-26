'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { LifeBuoy, Send, X } from 'lucide-react'
import { CHANNEL_LABEL, MAX_BODY, type HelpChatMessage, type HelpChatResponse } from '@controller/lib/owner-support/types'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'

const OPEN_POLL_MS = 15_000
const CLOSED_POLL_MS = 60_000
const API = '/api/ecom/support'

const store = {
  get(k: string) {
    try {
      return window.localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set(k: string, v: string) {
    try {
      window.localStorage.setItem(k, v)
    } catch {}
  },
}

export default function OwnerHelpChat({ storeName }: { storeName: string }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  // Older messages are dated on the store's clock.
  const zone = useStoreZone()
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<HelpChatMessage[]>([])
  const [outgoing, setOutgoing] = useState<HelpChatMessage[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [seen, setSeen] = useState<string | null | undefined>(undefined)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(false)
  const seenKey = `jeffi:help-seen:${storeName}`

  const latestTeam = [...messages].reverse().find(m => m.from === 'team')?.id ?? null

  const load = useCallback(async () => {
    try {
      const res = await fetch(API, { cache: 'no-store' })
      if (!res.ok) throw new Error(String(res.status))
      const data = (await res.json()) as HelpChatResponse
      setMessages(data.messages)
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    } finally {
      setLoaded(true)
    }
  }, [])

  // First load, and a poll: quicker while the panel is open; nothing while the tab is hidden.
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (open) void load()
    const tick = () => {
      if (document.visibilityState !== 'hidden') void load()
    }
    const timer = setInterval(tick, open ? OPEN_POLL_MS : CLOSED_POLL_MS)
    return () => clearInterval(timer)
  }, [open, load])

  // What counts as seen: the stored id, else whatever was there on the first load (history isn't "new").
  useEffect(() => {
    if (!loaded || seen !== undefined) return
    setSeen(store.get(seenKey) ?? latestTeam)
  }, [loaded, seen, seenKey, latestTeam])
  useEffect(() => {
    if (!open || !latestTeam) return
    setSeen(latestTeam)
    store.set(seenKey, latestTeam)
  }, [open, latestTeam, seenKey])

  useEffect(() => {
    if (open) inputRef.current?.focus()
    else if (wasOpen.current) buttonRef.current?.focus()
    wasOpen.current = open
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  useEffect(() => {
    const el = listRef.current
    if (open && el) el.scrollTop = el.scrollHeight
  }, [open, messages, outgoing])

  async function send() {
    const body = text.trim()
    if (!body || sending) return
    const temp: HelpChatMessage = { id: `local-${Date.now()}`, from: 'owner', body, channel: 'chat', at: new Date().toISOString() }
    setOutgoing(o => [...o, temp])
    setText('')
    setError(null)
    setSending(true)
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: body }) })
      if (!res.ok) throw new Error(String(res.status))
      const data = (await res.json()) as HelpChatResponse
      setMessages(data.messages)
      setOutgoing(o => o.filter(m => m.id !== temp.id))
    } catch {
      setOutgoing(o => o.filter(m => m.id !== temp.id))
      setText(prev => prev || body)
      setError(t('helpChat.sendError'))
    } finally {
      setSending(false)
    }
  }

  const ago = (iso: string) => {
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
    if (s < 60) return t('helpChat.justNow')
    if (s < 3600) return t('helpChat.minutesAgo', { count: Math.floor(s / 60) })
    if (s < 86400) return t('helpChat.hoursAgo', { count: Math.floor(s / 3600) })
    return new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', timeZone: zone })
  }

  const thread = [...messages, ...outgoing]
  const unread = !open && seen !== undefined && latestTeam !== null && latestTeam !== seen

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-controls="owner-help-panel"
        className={`ecom-accent-bg ecom-focus fixed end-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 sm:end-6 sm:bottom-[max(1.5rem,env(safe-area-inset-bottom))] h-11 max-md:size-control max-md:hit-44 items-center max-md:justify-center gap-2 rounded-full px-4 max-md:px-0 text-sm font-semibold shadow-lg ${open ? 'hidden sm:flex' : 'flex'}`}
      >
        <LifeBuoy aria-hidden className="h-4 w-4" />
        {/* Phones: a round button with the icon alone; the name stays for screen readers. */}
        <span className="max-md:sr-only">{t('helpChat.help')}</span>
        {unread && <span data-testid="help-unread" aria-label={t('helpChat.newReply')} className="absolute -end-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-surface-elevated bg-red-500" />}
      </button>

      {open && (
        <div
          id="owner-help-panel"
          role="dialog"
          aria-label={t('helpChat.help')}
          className="fixed inset-x-0 bottom-0 z-50 flex h-[min(34rem,85dvh)] flex-col overflow-hidden rounded-t-2xl border border-border-default bg-surface-elevated pb-[env(safe-area-inset-bottom)] text-foreground shadow-2xl sm:inset-x-auto sm:bottom-24 sm:end-6 sm:h-[min(32rem,calc(100dvh-8rem))] sm:w-[22rem] sm:rounded-2xl sm:pb-0"
        >
          <div className="flex items-start justify-between gap-3 border-b border-border-default px-4 py-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold">{t('helpChat.help')}</h2>
              <p className="text-xs text-foreground-muted">{t('helpChat.intro')}</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label={t('helpChat.close')} className="ecom-focus -me-1 rounded-lg p-1.5 text-foreground-muted hover:bg-surface-secondary hover:text-foreground">
              <X aria-hidden className="h-4 w-4" />
            </button>
          </div>

          <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
            {!loaded ? (
              <p className="py-6 text-center text-sm text-foreground-muted">{t('helpChat.loading')}</p>
            ) : thread.length === 0 ? (
              <p className="py-6 text-center text-sm text-foreground-muted">
                {loadFailed ? t('helpChat.loadError') : t('helpChat.questions', { storeName })}
              </p>
            ) : (
              thread.map(m => (
                <div key={m.id} className={`flex flex-col ${m.from === 'owner' ? 'items-end' : 'items-start'}`}>
                  <p className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${m.from === 'owner' ? 'ecom-accent-bg' : 'bg-surface-secondary text-foreground'}`}>{m.body}</p>
                  <span className="mt-0.5 px-1 text-[11px] text-foreground-muted">
                    {ago(m.at)}
                    {m.channel !== 'chat' && ` · ${t('helpChat.via', { channel: m.channel === 'email' ? t('helpChat.email') : CHANNEL_LABEL[m.channel] })}`}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="border-t border-border-default p-3">
            {error && (
              <p role="alert" className="mb-2 text-xs text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={text}
                maxLength={MAX_BODY}
                rows={2}
                aria-label={t('helpChat.yourMessage')}
                placeholder={t('helpChat.placeholder')}
                onChange={e => setText(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void send()
                  }
                }}
                className="min-w-0 flex-1 resize-none rounded-lg border border-border-default bg-surface px-3 py-2 text-sm text-foreground placeholder:text-foreground-muted"
              />
              <button
                type="button"
                onClick={() => void send()}
                disabled={!text.trim() || sending}
                aria-label={t('helpChat.send')}
                className="ecom-accent-bg ecom-focus flex h-10 max-md:h-control w-10 max-md:w-control shrink-0 items-center justify-center rounded-lg disabled:opacity-50"
              >
                <Send aria-hidden className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
