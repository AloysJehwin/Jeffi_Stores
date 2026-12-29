'use client'

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { SupportMessage } from '@/lib/support/types'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import MessageBubble from './MessageBubble'
import { JumpToLatest, OlderHistory } from './OlderHistory'
import { dayLabel, sameDay } from './format'
import { useOlderHistory } from './useOlderHistory'

interface Props {
  messages: SupportMessage[]
  isMine: (m: SupportMessage) => boolean
  /** Sender label above a bubble (null to omit). */
  labelFor?: (m: SupportMessage) => string | null
  showTicks?: (m: SupportMessage) => boolean
  onRetry?: (m: SupportMessage) => void
  onDecide?: (actionId: string, d: 'confirm' | 'decline') => Promise<void>
  onChip?: (text: string) => void
  orderHref?: (id: string) => string
  /** Shown under the last message (typing dots). */
  footer?: ReactNode
  /** Shown when there are no messages yet. */
  empty?: ReactNode
  className?: string
  /** Older history above the first message (chat-history contract); loads on the way up. */
  hasMore?: boolean
  loadOlder?: () => Promise<boolean>
  /** False while the newest page is loading. */
  ready?: boolean
  /** The conversation; a new one starts clean. */
  conversationKey?: string | null
}

const NEAR_BOTTOM = 96
const keyOf = (m: SupportMessage) => (m.clientId ? `c:${m.clientId}` : m.id)
const noOlder = async () => false

/**
 * The scrolling conversation: older pages on the way up, day separators, bubbles, and a jump-to-latest pill. Only the
 * list scrolls (never the page), and it follows new messages only when you are already at the bottom.
 */
export default function MessageList({ messages, isMine, labelFor, showTicks, onRetry, onDecide, onChip, orderHref, footer, empty, className = '', hasMore = false, loadOlder = noOlder, ready = true, conversationKey = null }: Props) {
  const t = useTranslations('ui.chat.list')
  const locale = useLocale()
  // The store's clock; with no store config (the controller console) the labels keep India's.
  const { timeZone, country } = useStoreConfig().region ?? {}
  const box = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const lastKey = useRef<string | null>(null)
  const first = useRef(true)
  const [unseen, setUnseen] = useState(0)
  const history = useOlderHistory({ scrollRef: box, firstKey: messages[0]?.id ?? null, hasMore, loadOlder, enabled: ready, resetKey: conversationKey })

  const toBottom = useCallback((smooth: boolean) => {
    const el = box.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
    atBottom.current = true
    setUnseen(0)
  }, [])

  useEffect(() => {
    first.current = true
    lastKey.current = null
    setUnseen(0)
  }, [conversationKey])

  // New messages are the ones after the previous last; an older page lands above it and changes nothing here.
  useLayoutEffect(() => {
    const last = messages[messages.length - 1]
    const key = last ? keyOf(last) : null
    if (first.current) {
      if (last) {
        first.current = false
        toBottom(false)
      }
      lastKey.current = key
      return
    }
    const at = lastKey.current ? messages.findIndex(m => keyOf(m) === lastKey.current) : -1
    const added = at >= 0 ? messages.slice(at + 1) : []
    lastKey.current = key
    if (!added.length) {
      if (atBottom.current) toBottom(false)
      return
    }
    if (atBottom.current || added.some(isMine)) toBottom(true)
    else setUnseen(u => u + added.length)
  }, [messages, isMine, toBottom])

  // Typing dots appearing shouldn't leave the last line hidden.
  useEffect(() => {
    if (footer && atBottom.current) toBottom(true)
  }, [footer, toBottom])

  const onScroll = () => {
    const el = box.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM
    atBottom.current = near
    if (near && unseen) setUnseen(0)
  }

  return (
    <div data-content="" className={`relative min-h-0 flex-1 ${className}`}>
      <div ref={box} onScroll={onScroll} className="absolute inset-0 overflow-y-auto overscroll-contain px-3 sm:px-4 py-3 space-y-1.5">
        {ready && <OlderHistory {...history} hasMore={hasMore} />}
        {messages.length === 0 && empty}
        {messages.map((m, i) => {
          const prev = messages[i - 1]
          const newDay = !prev || !sameDay(prev.at, m.at, timeZone)
          const label = labelFor?.(m) ?? null
          const sameRun = prev && !newDay && prev.sender === m.sender && prev.senderName === m.senderName && prev.sender !== 'system'
          return (
            <Fragment key={m.clientId ? `c:${m.clientId}` : m.id}>
              {newDay && (
                <div className="flex justify-center py-2 sticky top-0 z-[1] pointer-events-none">
                  <span className="text-[11px] font-medium text-foreground-secondary bg-surface-secondary/95 backdrop-blur border border-border-default rounded-full px-3 py-0.5 shadow-sm">
                    {dayLabel(m.at, undefined, locale, { today: t('today'), yesterday: t('yesterday') }, timeZone, country)}
                  </span>
                </div>
              )}
              <div data-history-key={m.id} className={sameRun ? '' : 'pt-1.5'}>
                <MessageBubble
                  m={m}
                  mine={isMine(m)}
                  label={sameRun ? null : label}
                  showTicks={showTicks?.(m)}
                  onRetry={onRetry}
                  onDecide={onDecide}
                  onChip={onChip}
                  orderHref={orderHref}
                />
              </div>
            </Fragment>
          )
        })}
        {footer}
      </div>
      <JumpToLatest show={unseen > 0 || (!history.atBottom && messages.length > 0)} count={unseen} onClick={() => toBottom(true)} />
    </div>
  )
}
