'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { isPhoneOnlyText } from '@/lib/support/phone-only'
import { ArrowDown, ArrowLeft, Bot, Copy, Languages, Loader2, PanelRight, Search, Sparkles, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'
import { WaActiveDot, WaActivity, WaWindowChip } from '@/components/admin/support/WaStatus'
import { windowInfo } from '@/components/admin/support/window'
import { dayLabel, sameDay } from '@/components/chat/format'
import { useWaApp } from '@/components/admin/whatsapp/app/context'
import { useWaEvents } from '@/components/admin/whatsapp/app/events'
import { clearFocus, useFocusMessage } from '@/components/admin/whatsapp/app/focus-store'
import { openQuoteDraft } from '@/components/admin/whatsapp/app/quote-draft-store'
import { registerComposer } from '@/components/admin/whatsapp/app/composer-bridge'
import type { SupportEvent, SupportMessage, SupportSession } from '@/lib/support/types'
import { chatPath, wa } from './api'
import AiStrip from './AiStrip'
import { MediaViewer, type MediaView } from './MessageMedia'
import ThreadSearch from './ThreadSearch'
import TimerMenu from './TimerMenu'
import LanguagePicker from '@/components/chat/LanguagePicker'
import WaBubble from './WaBubble'
import WaComposer, { type WaComposerHandle } from './WaComposer'
import { useWaInsights } from './useWaInsights'
import { useWaMessages } from './useWaMessages'
import type { CatalogMatch } from '@/lib/support/inbox-types'

export interface WaThreadProps {
  chat: SupportSession
  onBack: () => void
  onToggleInfo: () => void
  infoOpen: boolean
  onChatChange: (c: SupportSession) => void
}

const initials = (name: string) => (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('') || '?'
const NEAR_BOTTOM = 140

/** The conversation view: header (window, AI switch and timer), messages, AI strip and composer. */
export default function WaThread({ chat, onBack, onToggleInfo, infoOpen, onChatChange }: WaThreadProps) {
  const t = useTranslations('admin.customers')
  const canWrite = useCanWrite('whatsapp')
  const canFinancial = useCanWrite('financial')
  const { settings } = useWaApp()
  const toast = useActionToast()
  const m = useWaMessages(chat.id, chat.channel)
  const storeAi = settings?.aiEnabled !== false
  const chatAi = chat.aiEnabled !== false
  const aiOn = storeAi && chatAi
  const ins = useWaInsights(chat.id, storeAi)
  const [replyTo, setReplyTo] = useState<SupportMessage | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [highlight, setHighlight] = useState<string | null>(null)
  const [view, setView] = useState<MediaView | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [unseen, setUnseen] = useState(0)
  const [busyAi, setBusyAi] = useState(false)
  const [searching, setSearching] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const composer = useRef<WaComposerHandle>(null)
  const stick = useRef(true)
  const lastCount = useRef(0)
  const lastKey = useRef<string | null>(null)
  const prevHeight = useRef<number | null>(null)
  const chatRef = useRef(chat)
  chatRef.current = chat
  useEffect(() => registerComposer(chat.id, text => composer.current?.fill(text)), [chat.id])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    setReplyTo(null)
    setSelecting(false)
    setSelected(new Set())
    setView(null)
    setUnseen(0)
    setSearching(false)
    stick.current = true
    lastCount.current = 0
    lastKey.current = null
  }, [chat.id])

  // The chat itself changes (timer due, assignment, window…): merge it into the page's copy.
  useWaEvents(
    useCallback(
      (e: SupportEvent) => {
        if (e.kind === 'session' && e.sessionId === chatRef.current.id) onChatChange({ ...chatRef.current, ...e.session })
      },
      [onChatChange]
    )
  )

  const windowOpen = windowInfo(chat.waWindowExpiresAt, now).open
  const closed = chat.status === 'closed'

  // Scroll: stay at the bottom while new messages arrive and you are there; keep your place when older pages load.
  const bottom = () => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (prevHeight.current != null) {
      el.scrollTop += el.scrollHeight - prevHeight.current
      prevHeight.current = null
      lastCount.current = m.messages.length
      return
    }
    const key = m.messages[m.messages.length - 1]?.id ?? null
    const grew = key !== lastKey.current && m.messages.length >= lastCount.current
    if (grew && lastKey.current !== null && !stick.current) {
      const last = m.messages[m.messages.length - 1]
      if (last && last.sender === 'customer') setUnseen(n => n + 1)
    } else if (grew) bottom()
    lastKey.current = key
    lastCount.current = m.messages.length
  }, [m.messages])
  useEffect(() => {
    if (!m.loading) bottom()
  }, [m.loading, chat.id])

  const loadOlder = useCallback(async () => {
    const el = scroller.current
    if (el) prevHeight.current = el.scrollHeight
    const ok = await m.loadOlder()
    if (!ok) prevHeight.current = null
  }, [m])
  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM
    if (stick.current && unseen) setUnseen(0)
    if (el.scrollTop < 80 && m.hasMore && !m.loadingOlder) void loadOlder()
  }

  // Mark the customer's messages read while the thread is on screen.
  const newestCustomer = useMemo(() => [...m.messages].reverse().find(x => x.sender === 'customer' && !x.id.startsWith('tmp:'))?.id ?? null, [m.messages])
  const readMark = useRef<string | null>(null)
  useEffect(() => {
    readMark.current = null
  }, [chat.id])
  useEffect(() => {
    if (!canWrite || !newestCustomer || readMark.current === newestCustomer) return
    const go = () => {
      if (document.visibilityState !== 'visible' || readMark.current === newestCustomer) return
      readMark.current = newestCustomer
      void wa.api(chatPath(chat.id, 'read'), 'POST')
    }
    go()
    document.addEventListener('visibilitychange', go)
    return () => document.removeEventListener('visibilitychange', go)
  }, [canWrite, newestCustomer, chat.id])

  // Scroll to a message, paging older history in until it is loaded (cap 30 pages), then flash it.
  const jump = useCallback(
    async (id: string) => {
      const find = () => scroller.current?.querySelector<HTMLElement>(`[data-mid="${id.replace(/"/g, '')}"]`)
      let el = find()
      for (let i = 0; !el && i < 30 && (await m.loadOlder()); i++) {
        await new Promise(r => requestAnimationFrame(() => r(null)))
        el = find()
      }
      if (!el) return toast.info(t('waThread.thread.furtherBack'))
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      setHighlight(id)
      setTimeout(() => setHighlight(h => (h === id ? null : h)), 1600)
    },
    [m, toast, t]
  )
  // A hit picked in the chat list: jump once the thread has loaded, then release the focus.
  const focus = useFocusMessage()
  const jumpRef = useRef(jump)
  jumpRef.current = jump
  const focusing = useRef<string | null>(null)
  useEffect(() => {
    if (!focus || focus.chatId !== chat.id || m.loading || focusing.current === focus.messageId) return
    focusing.current = focus.messageId
    void jumpRef.current(focus.messageId).finally(() => {
      focusing.current = null
      clearFocus()
    })
  }, [focus, chat.id, m.loading])

  const react = async (msg: SupportMessage, emoji: string) => {
    const err = await m.react(msg, emoji)
    if (err) toast.error(err)
  }
  const askQuote = (ids: string[]) => {
    openQuoteDraft(chat.id, ids)
    if (!infoOpen) onToggleInfo()
  }
  const toggleSelect = (id: string) =>
    setSelected(s => {
      const n = new Set(s)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  const exitSelect = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const copySelected = () => {
    const text = m.messages.filter(x => selected.has(x.id)).map(x => x.text).filter(x => x && !isPhoneOnlyText(x)).join('\n')
    navigator.clipboard?.writeText(text).then(() => toast.success(t('waThread.thread.copied')), () => {})
    exitSelect()
  }

  const setAi = async (on: boolean) => {
    setBusyAi(true)
    const r = await wa.api<{ chat: SupportSession }>(chatPath(chat.id), 'PATCH', { aiEnabled: on })
    setBusyAi(false)
    if (r.ok && r.data.chat) onChatChange(r.data.chat)
    else toast.error(r.error ?? t('waThread.thread.aiSettingFailed'))
  }
  const reopen = async () => {
    const r = await wa.api<{ chat: SupportSession }>(chatPath(chat.id), 'PATCH', { status: 'open' })
    if (r.ok && r.data.chat) onChatChange(r.data.chat)
    else toast.error(r.error ?? t('waThread.thread.reopenFailed'))
  }

  const suggested = useMemo<CatalogMatch[]>(() => {
    const i = ins.insights.find(x => x.kind === 'message')
    return i ? [...i.replyProducts, ...i.items.flatMap(it => it.matches.slice(0, 3))] : []
  }, [ins.insights])

  const rows: Array<{ sep?: string; msg?: SupportMessage }> = []
  m.messages.forEach((msg, i) => {
    if (i === 0 || !sameDay(m.messages[i - 1].at, msg.at)) rows.push({ sep: dayLabel(msg.at) })
    rows.push({ msg })
  })

  return (
    <div className="relative h-full min-h-0 flex flex-col bg-surface-secondary">
      <header className="relative shrink-0 flex flex-wrap items-center gap-x-2 gap-y-1.5 px-2 sm:px-3 py-2 border-b border-border-default bg-surface-elevated">
        <button type="button" onClick={onBack} aria-label={t('waThread.thread.backToChats')} className="lg:hidden h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <button type="button" onClick={onToggleInfo} aria-pressed={infoOpen} aria-label={t('waThread.thread.contactInfo')} className="min-w-0 flex-1 basis-52 flex items-center gap-2.5 text-left rounded-lg hover:bg-surface-secondary px-1 py-0.5">
          <span className="relative shrink-0">
            <span className="h-9 w-9 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 text-sm font-semibold flex items-center justify-center">{initials(chat.customer.name)}</span>
            <span className="absolute -bottom-0.5 -right-0.5">
              <WaActiveDot expiresAt={chat.waWindowExpiresAt} />
            </span>
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground truncate">{chat.customer.name}</span>
            <span className="flex flex-wrap items-center gap-x-2 text-[11px] text-foreground-muted">
              <span className="truncate">{m.typing ? t('waThread.thread.typing', { name: m.typing.name || t('waThread.thread.customer') }) : chat.customer.phone ?? 'WhatsApp'}</span>
              <WaActivity expiresAt={chat.waWindowExpiresAt} />
            </span>
          </span>
        </button>
        <div className="flex max-w-full flex-wrap items-center gap-1.5 shrink-0">
          <LanguagePicker value={m.lang} onChange={m.setLang} title={t('waThread.thread.translateTo')} />
          <button
            type="button"
            role="switch"
            aria-checked={m.autoTranslate}
            onClick={() => m.setAutoTranslate(!m.autoTranslate)}
            title={t('waThread.thread.autoTranslateTitle')}
            className={`relative max-md:hit-44 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${m.autoTranslate ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300' : 'bg-surface-secondary text-foreground-muted'}`}
          >
            <Languages className="w-3 h-3" /> {t('waThread.thread.autoTranslate')}
          </button>
          {m.autoTranslate && m.autoPaused && <span role="status" className="text-[11px] text-foreground-muted">{t('waThread.thread.autoTranslatePaused')}</span>}
          <WaWindowChip expiresAt={chat.waWindowExpiresAt} />
          {storeAi && (
            <button
              type="button"
              role="switch"
              aria-checked={chatAi}
              aria-label={t('waThread.thread.aiForChat')}
              disabled={!canWrite || busyAi}
              onClick={() => setAi(!chatAi)}
              title={chatAi ? t('waThread.thread.aiOnTitle') : t('waThread.thread.aiOffTitle')}
              className={`relative max-md:hit-44 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium disabled:opacity-60 ${chatAi ? 'bg-violet-50 text-violet-700 dark:bg-violet-900/20 dark:text-violet-300' : 'bg-surface-secondary text-foreground-muted'}`}
            >
              {busyAi ? <Loader2 className="w-3 h-3 animate-spin" /> : <Bot className="w-3 h-3" />} {chatAi ? t('waThread.thread.aiOn') : t('waThread.thread.aiOff')}
            </button>
          )}
          {storeAi && <TimerMenu chat={chat} canWrite={canWrite} aiOn={aiOn} onChange={onChatChange} />}
          <button type="button" onClick={() => setSearching(v => !v)} aria-pressed={searching} aria-label={t('waThread.thread.searchInChat')} className="h-8 w-8 rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary">
            <Search className="w-4 h-4" />
          </button>
          <button type="button" onClick={onToggleInfo} aria-pressed={infoOpen} aria-label={infoOpen ? t('waThread.thread.hideInfo') : t('waThread.thread.showInfo')} className="hidden sm:flex h-8 w-8 rounded-full items-center justify-center text-foreground-secondary hover:bg-surface-secondary">
            <PanelRight className="w-4 h-4" />
          </button>
        </div>
      </header>
      {searching && <ThreadSearch chatId={chat.id} onPick={id => void jump(id)} onClose={() => setSearching(false)} />}

      <div className="relative flex-1 min-h-0">
        <div ref={scroller} onScroll={onScroll} className="h-full overflow-y-auto px-2 sm:px-4 py-3 space-y-1.5" aria-label={t('waThread.thread.messages')}>
          {m.hasMore && (
            <div className="flex justify-center">
              <button type="button" onClick={() => void loadOlder()} disabled={m.loadingOlder} className="rounded-full bg-surface-elevated border border-border-default px-3 py-1 text-[11px] text-foreground-secondary inline-flex items-center gap-1.5">
                {m.loadingOlder && <Loader2 className="w-3 h-3 animate-spin" />} {t('waThread.thread.loadEarlier')}
              </button>
            </div>
          )}
          {m.loading && (
            <p className="text-center text-xs text-foreground-muted py-6 flex items-center justify-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('waThread.thread.loading')}
            </p>
          )}
          {m.error && !m.messages.length && <p className="text-center text-xs text-red-500 py-6 [overflow-wrap:anywhere]">{m.error}</p>}
          {!m.loading && !m.error && !m.messages.length && <p className="text-center text-xs text-foreground-muted py-6">{t('waThread.thread.empty')}</p>}
          {rows.map((r, i) =>
            r.sep ? (
              <div key={`sep:${i}`} className="flex justify-center py-1">
                <span className="rounded-full bg-surface-elevated border border-border-default px-3 py-0.5 text-[11px] text-foreground-secondary shadow-sm">{r.sep}</span>
              </div>
            ) : (
              <WaBubble
                key={r.msg!.id}
                m={r.msg!}
                chatId={chat.id}
                targetLang={m.lang ?? 'en'}
                onTranslate={m.translate}
                autoOn={m.autoTranslate && !m.autoPaused}
                autoTranslation={m.translations[r.msg!.id]}
                canWrite={canWrite}
                selectMode={selecting}
                selected={selected.has(r.msg!.id)}
                highlighted={highlight === r.msg!.id}
                onToggleSelect={toggleSelect}
                onReply={x => setReplyTo(x)}
                onReact={react}
                onQuote={x => askQuote([x.id])}
                onSelect={x => {
                  setSelecting(true)
                  setSelected(new Set([x.id]))
                }}
                onRetry={m.retry}
                onJump={jump}
                onView={setView}
              />
            )
          )}
        </div>
        {unseen > 0 && (
          <button type="button" onClick={() => { bottom(); setUnseen(0) }} className="absolute bottom-3 right-4 h-9 px-3 rounded-full bg-primary-500 text-white text-xs font-semibold shadow-lg inline-flex items-center gap-1.5 whitespace-nowrap">
            <ArrowDown className="w-3.5 h-3.5" /> {t('waThread.thread.newCount', { count: unseen, n: formatNumber(unseen) })}
          </button>
        )}
        {view && <MediaViewer view={view} onClose={() => setView(null)} onChange={setView} />}
      </div>

      {selecting ? (
        <div role="toolbar" aria-label={t('waThread.thread.selectedMessages')} className="shrink-0 border-t border-border-default bg-surface px-3 py-2 flex items-center gap-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={exitSelect} aria-label={t('waThread.thread.cancelSelection')} className="h-8 w-8 rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary">
            <X className="w-4 h-4" />
          </button>
          <span className="flex-1 text-sm text-foreground">{t('waThread.thread.selectedCount', { count: selected.size, n: formatNumber(selected.size) })}</span>
          <button type="button" onClick={copySelected} disabled={!selected.size} className="h-8 px-3 rounded-lg border border-border-default text-xs font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap">
            <Copy className="w-3.5 h-3.5" /> {t('waThread.thread.copy')}
          </button>
          <button type="button" onClick={() => { askQuote([...selected]); exitSelect() }} disabled={!selected.size} className="h-8 px-3 rounded-lg bg-primary-500 hover:bg-primary-600 text-white text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap">
            <Sparkles className="w-3.5 h-3.5" /> {t('waThread.thread.aiQuote')}
          </button>
        </div>
      ) : !canWrite ? (
        <p className="shrink-0 border-t border-border-default bg-surface px-4 py-3 text-center text-xs text-foreground-muted">{t('waThread.thread.readOnly')}</p>
      ) : (
        <>
          {closed && (
            <p className="shrink-0 border-t border-border-default bg-surface px-4 py-1.5 text-center text-xs text-foreground-muted">
              {t('waThread.thread.closed')}{' '}
              <button type="button" onClick={reopen} className="font-semibold text-primary-600 dark:text-primary-400 hover:underline">{t('waThread.thread.reopen')}</button>
            </p>
          )}
          {aiOn && <AiStrip chatId={chat.id} insights={ins.insights} summary={ins.summary} canWrite={canWrite} canFinancial={canFinancial} onUse={text => composer.current?.fill(text)} onQuote={id => askQuote([id])} onInsight={ins.upsert} onSummary={ins.setSummary} />}
          <WaComposer ref={composer} chat={chat} windowOpen={windowOpen} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} onSend={i => { stick.current = true; m.send(i) }} onSent={ms => m.upsert(ms)} onTemplateSent={() => void m.load()} onChatChange={onChatChange} suggested={suggested} />
        </>
      )}
    </div>
  )
}
