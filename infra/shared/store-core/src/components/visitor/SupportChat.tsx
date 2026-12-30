'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Bot, Headset, LogOut } from 'lucide-react'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useToast } from '@/contexts/ToastContext'
import ChatShell from '@/components/chat/ChatShell'
import Composer, { type ReadyAttachment } from '@/components/chat/Composer'
import LanguagePicker from '@/components/chat/LanguagePicker'
import MessageList from '@/components/chat/MessageList'
import TypingIndicator from '@/components/chat/TypingIndicator'
import { useSupportChat } from '@/components/chat/useSupportChat'
import { useVisitorPresence } from '@/components/chat/useVisitorPresence'
import { firstSupportLanguage, isActive, isSupportLanguage, type SupportMessage } from '@/lib/support/types'

// Each sends its `text` as the shopper's own message; the chat translates it for staff.
// i18n-keys: storefront.support.starters.*
const STARTERS = ['order', 'cancel', 'refund', 'address', 'payment', 'person']

const browserLang = () => {
  const l = typeof navigator !== 'undefined' ? navigator.language?.slice(0, 2) : null
  return isSupportLanguage(l) ? l : null
}

// The language the shopper picks is kept on this device for their next chats.
const LANG_KEY = 'support-chat-lang'
const remembered = () => {
  try {
    return localStorage.getItem(LANG_KEY)
  } catch {
    return null
  }
}
const remember = (lang: string) => {
  try {
    localStorage.setItem(LANG_KEY, lang)
  } catch {}
}

/** The customer's support chat: the store's assistant answers first, and a person joins when needed. */
export default function SupportChat({ portalHeader }: { portalHeader?: string } = {}) {
  const portal = portalHeader === 'business' ? 'business' : null
  const headers: Record<string, string> = portal ? { 'X-Auth-Portal': 'business' } : {}
  const t = useTranslations('storefront.support')
  const locale = useLocale()
  const storeName = useStoreConfig().identity.name || t('fallbackName')
  const { showToast } = useToast()
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [booting, setBooting] = useState(true)
  const [starting, setStarting] = useState(false)
  const [text, setText] = useState('')
  const [confirmEnd, setConfirmEnd] = useState(false)
  // The choice remembered, else the page's language (on English, the browser's).
  const [chosen, setChosen] = useState<string | null>(null)
  useEffect(() => setChosen(firstSupportLanguage(remembered(), locale !== 'en' ? locale : null, browserLang())), [locale])
  const queued = useRef<{ text: string; attachments: ReadyAttachment[] } | null>(null)

  const chat = useSupportChat({ sessionId, role: 'customer', portal })
  const s = chat.session
  // An open chat beats for itself (useSupportChat); this covers the page before and after one.
  useVisitorPresence(!booting && (!sessionId || s?.status === 'closed'), portal)

  useEffect(() => {
    fetch('/api/support/sessions?v=2', { credentials: 'include', headers })
      .then(r => (r.ok ? r.json() : null))
      .then(d => d?.session?.id && setSessionId(d.session.id))
      .catch(() => {})
      .finally(() => setBooting(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The first message is typed before the chat exists: send it once the new chat has loaded.
  useEffect(() => {
    if (!queued.current || !sessionId || chat.loading || s?.id !== sessionId) return
    const q = queued.current
    queued.current = null
    chat.send(q.text, q.attachments)
  }, [sessionId, chat.loading, s?.id, chat])

  const start = useCallback(
    async (first: string) => {
      if (starting) return
      setStarting(true)
      try {
        const r = await fetch('/api/support/sessions?v=2', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ lang: chosen ?? firstSupportLanguage(remembered(), locale !== 'en' ? locale : null, browserLang()) }),
        })
        const d = await r.json().catch(() => ({}))
        if (!r.ok || !d.session?.id) throw new Error(d?.error || t('startFailed'))
        queued.current = { text: first, attachments: [] }
        setSessionId(d.session.id)
      } catch (e) {
        showToast(e instanceof Error ? e.message : t('startFailed'), 'error')
      } finally {
        setStarting(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [starting, t, locale, chosen]
  )

  const say = (message: string, attachments: ReadyAttachment[] = []) => {
    if (!sessionId || s?.status === 'closed') return start(message)
    chat.send(message, attachments)
  }

  const endChat = async () => {
    setConfirmEnd(false)
    if (!sessionId) return
    await fetch(`/api/support/sessions/${sessionId}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ status: 'closed' }),
    }).catch(() => {})
    chat.setSession(x => (x ? { ...x, status: 'closed' } : x))
  }

  const decide = async (actionId: string, d: 'confirm' | 'decline') => {
    try {
      await chat.decide(actionId, d)
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('actionFailed'), 'error')
    }
  }

  const human = s?.handler === 'human'
  const agentName = human ? s?.adminName : null
  const agentOnline = human && isActive(s?.adminLastSeenAt)
  const closed = s?.status === 'closed'
  const chooseLanguage = (lang: string) => {
    remember(lang)
    setChosen(lang)
    if (sessionId && !closed) void chat.setLanguage(lang)
  }
  const typingLabel = chat.typing ? (chat.typing.who === 'ai' ? t('assistantTyping') : t('nameTyping', { name: chat.typing.name || t('agent') })) : null

  const isMine = useCallback((m: SupportMessage) => m.sender === 'customer', [])
  const labelFor = useCallback((m: SupportMessage) => (m.sender === 'customer' ? null : m.senderName), [])
  const showTicks = useCallback((m: SupportMessage) => m.sender === 'customer' && m.channel !== 'whatsapp', [])
  const orderHref = useCallback((id: string) => (portal ? `/business/account/orders/${id}` : `/account/orders/${id}`), [portal])

  const header = (
    <div className="flex items-center gap-2.5 px-3 sm:px-4 py-2.5 bg-primary-500 text-white">
      {/* theme-exempt: white tint over the primary header */}
      <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center shrink-0">{human ? <Headset className="w-[18px] h-[18px]" /> : <Bot className="w-[18px] h-[18px]" />}</div>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-sm leading-tight truncate">{agentName || (human ? t('teamName', { store: storeName }) : t('assistantName', { store: storeName }))}</p>
        <p className="text-white/75 text-[11px] leading-tight truncate">
          {closed
            ? t('ended')
            : human
              ? agentName
                ? agentOnline
                  ? t('online')
                  : t('teamName', { store: storeName })
                : t('joiningSoon')
              : t('instant')}
          {s?.ticket ? ` · ${s.ticket}` : ''}
        </p>
      </div>
      <LanguagePicker tone="onPrimary" value={(!closed && s?.customerLang) || chosen || 'en'} onChange={chooseLanguage} />
      {sessionId && !closed && (
        // theme-exempt: white hover tint over the primary header
        <button type="button" onClick={() => setConfirmEnd(true)} title={t('endChat')} aria-label={t('endChat')} className="ui-btn relative hit-44 h-control w-control rounded-lg flex items-center justify-center text-white/85 hover:bg-white/15">
          <LogOut className="w-4 h-4" />
        </button>
      )}
    </div>
  )

  const welcome = (
    <div className="flex flex-col items-center text-center px-4 pt-6 pb-2 gap-3">
      <div className="w-12 h-12 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-500 flex items-center justify-center">
        <Bot className="w-6 h-6" />
      </div>
      <div>
        <p className="font-semibold text-foreground">{t('welcome')}</p>
        <p className="text-xs text-foreground-muted mt-1 max-w-xs">
          {t('welcomeBody')}
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-1.5 max-w-sm">
        {STARTERS.map(c => (
          <button
            key={c}
            type="button"
            disabled={starting}
            onClick={() => say(t(`starters.${c}.text`))}
            className="ui-btn px-3 py-1.5 min-h-control md:min-h-0 text-xs font-medium rounded-full border border-primary-300 dark:border-primary-700 text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/20 hover:bg-primary-100 dark:hover:bg-primary-900/40 disabled:opacity-60"
          >
            {t(`starters.${c}.label`)}
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <div className="relative h-full">
      <ChatShell
        header={header}
        banner={
          chat.error ? (
            <div className="px-4 py-2 text-xs text-red-600 bg-red-50 dark:bg-red-900/20 border-b border-red-200 dark:border-red-900/40">{chat.error}</div>
          ) : undefined
        }
        composer={
          <Composer
            text={text}
            setText={setText}
            onSend={say}
            upload={sessionId && !closed ? chat.upload : undefined}
            onTyping={sessionId && !closed ? chat.notifyTyping : undefined}
            disabled={booting || starting}
            placeholder={closed ? t('newChat') : t('typeMessage')}
          />
        }
      >
        <MessageList
          messages={sessionId ? chat.messages : []}
          hasMore={!!sessionId && chat.hasMore}
          loadOlder={chat.loadOlder}
          ready={!chat.loading}
          conversationKey={sessionId}
          isMine={isMine}
          labelFor={labelFor}
          showTicks={showTicks}
          onRetry={chat.retry}
          onDecide={decide}
          onChip={say}
          orderHref={orderHref}
          empty={booting || (sessionId && chat.loading) ? <p className="text-center text-xs text-foreground-muted pt-8">{t('loading')}</p> : welcome}
          footer={
            <>
              {typingLabel && <TypingIndicator label={typingLabel} />}
              {closed && (
                <div className="flex flex-col items-center gap-2 py-3">
                  <span className="text-[11px] text-foreground-muted">{t('endedNote')}</span>
                </div>
              )}
            </>
          }
        />
      </ChatShell>

      {confirmEnd && (
        <div className="absolute inset-0 bg-black/40 flex items-end justify-center pb-6 z-10" onClick={() => setConfirmEnd(false)}>
          <div className="ui-raised bg-surface-elevated rounded-2xl shadow-2xl mx-4 p-5 max-md:p-4 w-full max-w-sm" onClick={e => e.stopPropagation()}>
            <p className="font-semibold text-foreground text-sm mb-1">{t('endTitle')}</p>
            <p className="text-foreground-muted text-sm mb-4">{t('endBody')}</p>
            <div className="flex gap-3">
              <button type="button" onClick={endChat} className="ui-btn flex-1 py-2 min-h-11 max-md:min-h-control bg-primary-500 hover:bg-primary-600 text-white rounded-xl text-sm font-semibold">
                {t('endChat')}
              </button>
              <button type="button" onClick={() => setConfirmEnd(false)} className="ui-btn flex-1 py-2 max-md:py-1.5 min-h-11 max-md:min-h-control border border-border-default text-foreground-secondary rounded-xl text-sm font-semibold hover:bg-surface-secondary">
                {t('keepChatting')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
