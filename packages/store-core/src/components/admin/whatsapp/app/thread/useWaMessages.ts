'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useWaEvents } from '@/components/admin/whatsapp/app/events'
import type { ReadyAttachment } from '@/components/chat/Composer'
import { needsTranslation } from '@/lib/support/lang-detect'
import { isPhoneOnlyText } from '@/lib/support/phone-only'
import { historyParams } from '@/lib/shared/chat-history'
import type { MessageStatus, SupportEvent, SupportMessage } from '@/lib/support/types'
import { chatPath, wa } from './api'

const RANK: Record<MessageStatus, number> = { failed: -1, sending: 0, sent: 1, delivered: 2, read: 3 }
const later = (a: MessageStatus, b: MessageStatus): MessageStatus => (b === 'failed' || a === 'failed' ? b : RANK[b] >= RANK[a] ? b : a)
const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)
const PAGE = 50
// One auto-translate call: the newest customer messages the viewer cannot read.
const AUTO_BATCH = 30

type Typing = { name: string | null } | null

/** Merge messages into an ascending list (by id, then clientId for optimistic ones). */
export function mergeMessages(prev: SupportMessage[], incoming: SupportMessage[]): SupportMessage[] {
  const next = prev.slice()
  for (const m of incoming) {
    let i = next.findIndex(x => x.id === m.id)
    if (i < 0 && m.clientId) i = next.findIndex(x => x.clientId === m.clientId)
    if (i >= 0) next[i] = { ...m, status: next[i].status === 'sending' ? m.status : later(next[i].status, m.status) }
    else next.push(m)
  }
  return next.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

export interface SendInput {
  text: string
  attachments?: ReadyAttachment[]
  replyTo?: SupportMessage | null
  // The reviewed translation the customer gets; without it the text goes as written.
  customerText?: { lang: string; text: string } | null
}

/** The open chat's messages: newest page, older pages on demand, live events, optimistic sends with retry, reactions. */
export function useWaMessages(chatId: string, channel: SupportMessage['channel'] = 'whatsapp') {
  const t = useTranslations('admin.customers')
  const [messages, setMessages] = useState<SupportMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  // '' = failed with no reason given; worded on the way out, so a language change reloads nothing.
  const [error, setError] = useState<string | null>(null)
  // The language messages translate into: the admin's chat language (shared with Support) until they pick another here.
  const [lang, setLangState] = useState<string | null>(null)
  const langChosen = useRef(false)
  // Auto-translate: this member's switch (on by default), what it translated, what it already tried, and the quiet stop
  // when the AI wallet is empty.
  const [autoTranslate, setAutoTranslateState] = useState(true)
  const autoChosen = useRef(false)
  const [translations, setTranslations] = useState<Record<string, string>>({})
  const [autoPaused, setAutoPaused] = useState(false)
  const tried = useRef(new Set<string>())
  const [typing, setTyping] = useState<Typing>(null)
  const ref = useRef(messages)
  ref.current = messages
  const hasMoreRef = useRef(false)
  hasMoreRef.current = hasMore
  const busyOlder = useRef(false)
  const pending = useRef(new Map<string, SendInput>())
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const idRef = useRef(chatId)
  idRef.current = chatId

  const load = useCallback(async () => {
    const r = await wa.api<{ messages: SupportMessage[]; hasMore: boolean; lang?: string; autoTranslate?: boolean }>(chatPath(chatId, `messages?${historyParams(null, PAGE)}`))
    if (idRef.current !== chatId) return
    if (r.ok && r.data.lang && !langChosen.current) setLangState(r.data.lang)
    if (r.ok && typeof r.data.autoTranslate === 'boolean' && !autoChosen.current) setAutoTranslateState(r.data.autoTranslate)
    if (!r.ok) {
      setError(r.error ?? '')
      setLoading(false)
      return
    }
    setError(null)
    // A refresh that reaches what is held keeps the older pages already loaded; a gap starts over at the newest page.
    const held = ref.current.filter(p => !p.id.startsWith('tmp:'))
    const joins = !!held.length && r.data.messages.some(x => x.id === held[held.length - 1].id)
    setMessages(prev => mergeMessages(joins ? prev : prev.filter(p => p.id.startsWith('tmp:')), r.data.messages))
    if (!joins) setHasMore(r.data.hasMore)
    setLoading(false)
  }, [chatId])

  // A different chat starts clean; coming back to the tab fetches what was missed.
  useEffect(() => {
    setMessages([])
    setHasMore(false)
    setTyping(null)
    setLoading(true)
    pending.current.clear()
    tried.current.clear()
    setTranslations({})
    load()
  }, [chatId, load])
  useEffect(() => {
    const on = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [load])

  const loadOlder = useCallback(async (): Promise<boolean> => {
    const first = ref.current.find(m => !m.id.startsWith('tmp:'))
    if (!first || !hasMoreRef.current || busyOlder.current) return false
    busyOlder.current = true
    setLoadingOlder(true)
    try {
      const r = await wa.api<{ messages: SupportMessage[]; hasMore: boolean }>(chatPath(chatId, `messages?${historyParams(first.id, PAGE)}`))
      if (idRef.current !== chatId) return false
      if (!r.ok) throw new Error(r.error ?? 'load failed')
      setMessages(prev => mergeMessages(prev, r.data.messages))
      setHasMore(r.data.hasMore)
      return r.data.messages.length > 0
    } finally {
      busyOlder.current = false
      setLoadingOlder(false)
    }
  }, [chatId])

  const upsert = useCallback((incoming: SupportMessage[]) => setMessages(prev => mergeMessages(prev, incoming)), [])

  useWaEvents(
    useCallback(
      (e: SupportEvent) => {
        if (e.sessionId !== idRef.current) return
        if (e.kind === 'message') {
          upsert([e.message])
          if (e.message.sender === 'customer') setTyping(null)
        } else if (e.kind === 'message_update') {
          setMessages(prev =>
            prev.map(x =>
              x.id === e.id
                ? {
                    ...x,
                    status: e.status ? later(x.status, e.status) : x.status,
                    payloads: e.deletedAt ? [] : e.payloads ?? x.payloads,
                    error: e.error !== undefined ? e.error : x.error,
                    reactions: e.reactions !== undefined ? e.reactions : x.reactions,
                    text: e.text !== undefined ? e.text : x.text,
                    editedAt: e.editedAt !== undefined ? e.editedAt : x.editedAt,
                    deletedAt: e.deletedAt !== undefined ? e.deletedAt : x.deletedAt,
                    ...(e.deletedAt ? { attachments: [], reactions: undefined } : {}),
                  }
                : x
            )
          )
        } else if (e.kind === 'typing' && e.who === 'customer') {
          if (typingTimer.current) clearTimeout(typingTimer.current)
          if (e.on) {
            setTyping({ name: e.name ?? null })
            typingTimer.current = setTimeout(() => setTyping(null), 8000)
          } else setTyping(null)
        }
      },
      [upsert]
    )
  )
  useEffect(() => () => void (typingTimer.current && clearTimeout(typingTimer.current)), [])

  const post = useCallback(
    async (clientId: string) => {
      const input = pending.current.get(clientId)
      if (!input) return
      const r = await wa.api<{ message: SupportMessage }>(chatPath(chatId, 'messages'), 'POST', {
        text: input.text,
        attachments: (input.attachments ?? []).map(a => a.id),
        replyToId: input.replyTo?.id,
        clientId,
        customerText: input.customerText ?? null,
      })
      if (r.ok && r.data.message) {
        pending.current.delete(clientId)
        upsert([r.data.message])
      } else setMessages(prev => prev.map(x => (x.clientId === clientId && x.status === 'sending' ? { ...x, status: 'failed', error: r.error } : x)))
    },
    [chatId, upsert]
  )

  const send = useCallback(
    (input: SendInput) => {
      if (!input.text.trim() && !input.attachments?.length) return
      const clientId = uid()
      pending.current.set(clientId, input)
      const rt = input.replyTo
      upsert([
        {
          id: `tmp:${clientId}`,
          sessionId: chatId,
          sender: 'admin',
          senderName: 'You',
          text: input.text,
          original: null,
          lang: null,
          at: new Date().toISOString(),
          status: 'sending',
          channel,
          payloads: [],
          attachments: (input.attachments ?? []).map(a => ({ id: a.id, kind: a.kind, mime: a.mime, name: a.name, size: a.size, width: a.width ?? null, height: a.height ?? null, duration: null, url: a.previewUrl || '#', thumbUrl: a.kind === 'image' ? a.previewUrl ?? null : null })),
          clientId,
          replyTo: rt ? { id: rt.id, sender: rt.sender, senderName: rt.senderName, text: rt.text, kind: rt.attachments[0]?.kind ?? null } : null,
        },
      ])
      void post(clientId)
    },
    [chatId, channel, upsert, post]
  )

  const retry = useCallback(
    (m: SupportMessage) => {
      if (!m.clientId || !pending.current.has(m.clientId)) return
      setMessages(prev => prev.map(x => (x.clientId === m.clientId ? { ...x, status: 'sending', error: null } : x)))
      void post(m.clientId)
    },
    [post]
  )

  /** '' removes the reaction. Optimistic; the server's message replaces it, a failure puts the old one back. */
  const react = useCallback(
    async (m: SupportMessage, emoji: string): Promise<string | null> => {
      const before = m.reactions
      const patch = (reactions: SupportMessage['reactions']) => setMessages(prev => prev.map(x => (x.id === m.id ? { ...x, reactions } : x)))
      patch({ ...before, business: emoji || undefined })
      const r = await wa.api<{ message: SupportMessage }>(chatPath(chatId, `messages/${m.id}/reaction`), 'POST', { emoji })
      if (r.ok && r.data.message) upsert([r.data.message])
      else patch(before)
      return r.ok ? null : r.error
    },
    [chatId, upsert]
  )

  const setLang = useCallback((next: string) => {
    langChosen.current = true
    setLangState(next)
    void fetch('/api/admin/support/preferences', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ lang: next }) }).catch(() => {})
  }, [])

  const setAutoTranslate = useCallback((next: boolean) => {
    autoChosen.current = true
    setAutoTranslateState(next)
    if (next) setAutoPaused(false)
    void fetch('/api/admin/support/preferences', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ autoTranslate: next }) }).catch(() => {})
  }, [])

  // Customer messages the viewer cannot read are translated in the background, in one batch; rendering never waits.
  // A message is tried once per language.
  useEffect(() => {
    if (!autoTranslate || autoPaused || !lang) return
    const ids = messages
      .filter(x => x.sender === 'customer' && !x.id.startsWith('tmp:') && !!x.text && !isPhoneOnlyText(x.text) && x.translation?.lang !== lang && !tried.current.has(`${x.id}:${lang}`) && needsTranslation(x.text, lang))
      .slice(-AUTO_BATCH)
      .map(x => x.id)
    if (!ids.length) return
    const timer = setTimeout(async () => {
      ids.forEach(id => tried.current.add(`${id}:${lang}`))
      const r = await wa.api<{ translations: Record<string, string>; walletEmpty?: boolean }>(chatPath(chatId, 'translate'), 'POST', { lang, ids })
      if (idRef.current !== chatId) return
      if (r.ok) {
        if (Object.keys(r.data.translations ?? {}).length) setTranslations(prev => ({ ...prev, ...r.data.translations }))
        if (r.data.walletEmpty) setAutoPaused(true)
      } else if (r.status === 402) setAutoPaused(true)
    }, 250)
    return () => clearTimeout(timer)
  }, [messages, autoTranslate, autoPaused, lang, chatId])

  /** The message in `to`, or null when it could not be translated. Cached server-side per language. */
  const translate = useCallback(
    async (m: SupportMessage, to: string): Promise<string | null> => {
      if (m.translation?.lang === to) return m.translation.text
      const r = await wa.api<{ translation: { text: string; lang: string } }>(chatPath(chatId, `messages/${m.id}/translate`), 'POST', { lang: to })
      return r.ok && r.data.translation?.text ? r.data.translation.text : null
    },
    [chatId]
  )

  return { messages, hasMore, loading, loadingOlder, error: error === '' ? t('waThread.thread.loadFailed') : error, typing, lang, setLang, translate, autoTranslate, setAutoTranslate, autoPaused, translations, load, loadOlder, upsert, send, retry, react }
}
