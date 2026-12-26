'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import Ltr from '@/components/ui/Ltr'
import Link from '@/components/i18n/LocaleLink'
import { Send, ThumbsUp, ThumbsDown, X, Bot, User } from 'lucide-react'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import AutoGrowTextarea from '@/components/ui/AutoGrowTextarea'
import { useChatEnter } from '@/components/chat/useChatEnter'
import { useDialogA11y } from '@/lib/a11y/use-dialog'
import { useShopperPrices, type ShopperPrices } from '@/components/visitor/useShopperPrices'

interface SearchHit {
  slug: string
  name: string
  price?: string
}

interface ChatMessage {
  /** 'notice': the store's own message when no model could answer (never shown as the assistant). */
  role: 'user' | 'assistant' | 'notice'
  content: string
  id: string
  query?: string
  results?: SearchHit[]
}

interface Props {
  isOpen: boolean
  onClose: () => void
}

type Verdict = 'helpful' | 'not_helpful'

// Sent as the shopper's own message, in their language.
// i18n-keys: storefront.assistant.prompts.*
const SAMPLE_PROMPTS = ['gift', 'new', 'popular', 'orders', 'recommend']

const STATUS_STYLES: Record<string, string> = {
  delivered: 'bg-green-500/15 text-green-600 dark:text-green-400',
  granted: 'bg-green-500/15 text-green-600 dark:text-green-400',
  shipped: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
  processing: 'bg-yellow-500/15 text-yellow-600 dark:text-yellow-400',
  confirmed: 'bg-accent-500/15 text-accent-600 dark:text-accent-400',
  pending: 'bg-foreground-muted/15 text-foreground-muted',
  cancelled: 'bg-red-500/15 text-red-600 dark:text-red-400',
}

type Token =
  | { kind: 'text'; value: string }
  | { kind: 'product'; slug: string; name: string; price?: string }
  | { kind: 'order'; number: string; status: string; amount: string; date: string }

function tokenize(text: string): Token[] {
  const re =
    /\[\[(product):([^\]|]+)\|([^\]|]+)(?:\|([^\]]*))?\]\]|\[\[(order):([^\]|]+)\|([^\]|]+)\|([^\]|]+)\|([^\]]+)\]\]/g
  const tokens: Token[] = []
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) tokens.push({ kind: 'text', value: text.slice(last, m.index) })
    if (m[1] === 'product') {
      tokens.push({ kind: 'product', slug: m[2], name: m[3], price: m[4] || undefined })
    } else {
      tokens.push({ kind: 'order', number: m[6], status: m[7], amount: m[8], date: m[9] })
    }
    last = m.index + m[0].length
  }
  if (last < text.length) tokens.push({ kind: 'text', value: text.slice(last) })
  return tokens
}

/** An answer's price in the shopper's words: "from 100.00 / pair" reads "From ₹100.00 / pair". */
function useAnswerPrice() {
  const prices = useShopperPrices()
  const t = useTranslations('ui.productCard')
  return (price: string) => (price.startsWith('from ') ? t('fromPrice', { price: prices.withSign(price.slice(5)) }) : prices.withSign(price))
}

// i18n-keys: storefront.assistant.status.*
function parseContent(text: string, onClose: () => void, t: ReturnType<typeof useTranslations>, prices: ShopperPrices, priceText: (price: string) => string): React.ReactNode {
  const tokens = tokenize(text)
  // Lines listing prices are dropped once the cards show them; the store's sign marks them.
  const sign = prices.sign.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const numberedPrice = new RegExp(`^\\d+\\.\\s*[-–]?\\s*${sign}`)
  const dashedPrice = new RegExp(`^[-–]\\s*${sign}`)
  const allTextParts: { node: React.ReactNode; raw: string }[] = []
  const productCards: { slug: string; name: string; price?: string }[] = []
  const orderCards: { number: string; status: string; amount: string; date: string }[] = []

  tokens.forEach((token, i) => {
    if (token.kind === 'text') {
      const v = token.value.trimEnd()
      if (v) allTextParts.push({ node: <span key={i}>{v}</span>, raw: v })
    } else if (token.kind === 'product') {
      productCards.push({ slug: token.slug, name: token.name, price: token.price })
    } else {
      orderCards.push({ number: token.number, status: token.status, amount: token.amount, date: token.date })
    }
  })

  const hasCards = productCards.length > 0 || orderCards.length > 0

  const visibleText = hasCards
    ? allTextParts
        .filter(({ raw }) => {
          if (numberedPrice.test(raw)) return false
          if (dashedPrice.test(raw)) return false
          if (/these items|can help|for the assembly|assembl/i.test(raw)) return false
          return true
        })
        .map(({ node }) => node)
    : allTextParts.map(({ node }) => node)

  return (
    <div className="w-full min-w-0">
      <span className="whitespace-pre-wrap break-words block max-w-full">{visibleText}</span>
      {hasCards && (
        <div className="mt-2 flex flex-col gap-2 w-full">
          {productCards.map(({ slug, name, price }) => (
            <Link
              key={slug}
              href={`/products/${slug}`}
              onClick={onClose}
              className="ui-card flex items-center gap-2 px-3 py-2 max-md:min-h-control rounded-xl border border-border-default bg-surface hover:bg-surface-secondary hover:border-accent-500 transition-colors group min-w-0 overflow-hidden"
            >
              <div className="w-7 h-7 rounded-lg bg-accent-500/10 flex items-center justify-center shrink-0">
                <svg
                  className="w-3.5 h-3.5 text-accent-500"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2} aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 10V11"
                  />
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground group-hover:text-accent-600 dark:group-hover:text-accent-400 truncate">
                  {name}
                </p>
                {price && <p className="text-xs text-foreground-muted">{priceText(price)}</p>}
              </div>
              <svg
                className="w-3.5 h-3.5 text-foreground-muted shrink-0 rtl:-scale-x-100"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </Link>
          ))}
          {orderCards.map(({ number, status, amount, date }) => (
            <Link
              key={number}
              href={`/account/orders`}
              onClick={onClose}
              className="ui-card flex items-center gap-2 px-3 py-2 max-md:min-h-control rounded-xl border border-border-default bg-surface hover:bg-surface-secondary transition-colors group min-w-0 overflow-hidden"
            >
              <div className="w-7 h-7 rounded-lg bg-foreground/5 flex items-center justify-center shrink-0">
                <svg
                  className="w-3.5 h-3.5 text-foreground-muted"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2} aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                  />
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground truncate"><Ltr>#{number}</Ltr></p>
                <p className="text-xs text-foreground-muted">
                  {date} · {prices.withSign(amount)}
                </p>
              </div>
              <span
                className={`ui-badge text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize shrink-0 ${STATUS_STYLES[status] ?? STATUS_STYLES.pending}`}
              >
                {STATUS_STYLES[status] ? t(`status.${status}`) : status}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

function UnavailableNotice({ msg, onClose }: { msg: ChatMessage; onClose: () => void }) {
  const t = useTranslations('storefront.assistant')
  const priceText = useAnswerPrice()
  return (
    <div role="status" className="ui-card rounded-xl border border-border-default bg-surface px-3.5 py-3 text-sm">
      <p className="text-foreground-secondary">{msg.content}</p>
      {!!msg.results?.length && (
        <div className="mt-3">
          <p className="text-[11px] uppercase tracking-widest font-semibold text-foreground-muted">
            {t('resultsFor', { query: msg.query ?? '' })}
          </p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {msg.results.map(p => (
              <li key={p.slug}>
                <Link
                  href={`/products/${p.slug}`}
                  onClick={onClose}
                  className="ui-card flex items-center justify-between gap-2 px-3 py-2 max-md:min-h-control rounded-lg border border-border-default hover:border-accent-500 hover:bg-surface-secondary transition-colors"
                >
                  <span className="truncate text-foreground">{p.name}</span>
                  {p.price && <span className="shrink-0 text-xs text-foreground-muted">{priceText(p.price)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

let idCounter = 0
function uid() {
  return `msg-${++idCounter}-${Date.now()}`
}

export default function CustomerChatModal({ isOpen, onClose }: Props) {
  const t = useTranslations('storefront.assistant')
  const prices = useShopperPrices()
  const priceText = useAnswerPrice()
  const tCommon = useTranslations('common.actions')
  const { flags, identity } = useStoreConfig()
  const aiEnabled = flags.aiStorefrontEnabled
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({})
  // Typing stays open while an answer loads; it sends once the answer is in.
  const enter = useChatEnter(() => submit())

  useEffect(() => {
    if (!isOpen) return
    const timer = setTimeout(() => inputRef.current?.focus(), 50)
    return () => clearTimeout(timer)
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) {
      setInput('')
      setMessages([])
      setLoading(false)
      setVerdicts({})
    }
  }, [isOpen])

  const panelRef = useRef<HTMLDivElement>(null)
  useDialogA11y(isOpen && aiEnabled, panelRef, onClose, inputRef)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  async function sendFeedback(msgId: string, signal: 'helpful' | 'not_helpful') {
    setVerdicts(prev => ({ ...prev, [msgId]: signal }))
    try {
      await fetch('/api/ai-assistant/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ signal }),
      })
    } catch {}
  }

  async function submit(text?: string) {
    const q = (text ?? input).trim()
    if (!q || loading) return
    setInput('')

    const userMsg: ChatMessage = { role: 'user', content: q, id: uid() }
    const next = [...messages, userMsg]
    setMessages(next)
    setLoading(true)

    // Send last 10 messages as history (excluding the new user message we just added)
    const history = next
      .slice(-11, -1)
      .filter(m => m.role !== 'notice')
      .map(m => ({ role: m.role, content: m.content }))

    try {
      const res = await fetch('/api/customer-agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ message: q, history }),
      })
      if (res.status === 403) {
        setMessages(prev => [
          ...prev,
          { role: 'assistant', content: t('unavailable'), id: uid() },
        ])
        return
      }
      const data = await res.json()
      if (data?.unavailable) {
        setMessages(prev => [
          ...prev,
          { role: 'notice', content: data.message, id: uid(), query: q, results: Array.isArray(data.searchResults) ? data.searchResults : [] },
        ])
        return
      }
      // Prefer the assistant message. Never render a raw server `error` string to
      // the customer — fall back to a fixed friendly line for any failure.
      const assistantMsg: ChatMessage = {
        role: 'assistant',
        content: res.ok && data.message ? data.message : t('trouble'),
        id: uid(),
      }
      setMessages(prev => [...prev, assistantMsg])
    } catch {
      setMessages(prev => [...prev, { role: 'assistant', content: t('network'), id: uid() }])
    } finally {
      setLoading(false)
    }
  }

  if (!aiEnabled) return null

  return (
    <>
      {/* Backdrop */}
      <div
        className={`fixed inset-0 z-30 transition-opacity duration-300 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        style={{
          backdropFilter: 'blur(6px)',
          WebkitBackdropFilter: 'blur(6px)',
          backgroundColor: 'rgba(15,23,42,0.45)',
        }}
        aria-hidden="true"
        onClick={onClose}
      />

      {/* Modal */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="customer-chat-title"
        {...(isOpen ? {} : ({ inert: true } as object))}
        className={`fixed left-1/2 -translate-x-1/2 top-3 sm:top-3 lg:top-5 z-50 w-[min(720px,calc(100vw-2rem))] transition-all duration-300 ease-out ${
          isOpen ? 'opacity-100 scale-100 pointer-events-auto' : 'opacity-0 scale-95 pointer-events-none'
        }`}
      >
        <div className="ui-raised bg-surface-elevated rounded-2xl border border-border-default shadow-2xl flex flex-col max-h-[min(700px,calc(100dvh-4rem))]">
          {/* Header */}
          <div className="flex items-center gap-2.5 px-4 py-3 border-b border-border-default shrink-0">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-500 to-blue-500 flex items-center justify-center shrink-0">
              <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
              </svg>
            </div>
            <div className="flex-1 min-w-0">
              <p id="customer-chat-title" className="text-sm font-semibold text-foreground">
                {identity.name ? t('titleNamed', { store: identity.name }) : t('title')}
              </p>
              <p className="text-xs text-foreground-muted">{t('subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="ui-btn relative hit-44 p-1.5 rounded-lg text-foreground-muted hover:text-foreground hover:bg-surface-secondary transition-colors"
              aria-label={tCommon('close')}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Messages */}
          <div role="log" aria-live="polite" aria-relevant="additions" className="flex-1 overflow-y-auto overflow-x-hidden p-4 space-y-4 min-h-0">
            {messages.length === 0 && !loading && (
              <div className="hidden sm:block space-y-3">
                <p className="text-xs text-foreground-muted uppercase tracking-widest font-semibold">{t('tryAsking')}</p>
                {SAMPLE_PROMPTS.map(p => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => submit(t(`prompts.${p}`))}
                    className="ui-btn w-full text-start text-sm px-3 py-2.5 max-md:min-h-control rounded-lg border border-border-default hover:border-accent-500 hover:bg-surface-secondary text-foreground-secondary transition-colors"
                  >
                    {t(`prompts.${p}`)}
                  </button>
                ))}
              </div>
            )}

            {messages.map(msg => msg.role === 'notice' ? (
              <UnavailableNotice key={msg.id} msg={msg} onClose={onClose} />
            ) : (
              <div
                key={msg.id}
                className={`flex gap-2.5 min-w-0 ${msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
              >
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                    msg.role === 'user'
                      ? 'bg-surface-secondary text-accent-600 dark:text-accent-400'
                      : 'bg-gradient-to-br from-purple-500 to-blue-500 text-white'
                  }`}
                >
                  {msg.role === 'user' ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                </div>
                <div
                  className={`flex flex-col gap-1 max-w-[82%] min-w-0 ${msg.role === 'user' ? 'items-end' : 'items-start w-full'}`}
                >
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words overflow-hidden ${
                      msg.role === 'user'
                        ? 'bg-accent-500 text-white rounded-se-sm'
                        : 'bg-surface-secondary text-foreground rounded-ss-sm w-full'
                    }`}
                  >
                    {msg.role === 'assistant' ? parseContent(msg.content, onClose, t, prices, priceText) : msg.content}
                  </div>
                  {msg.role === 'assistant' && (
                    <div className="flex items-center gap-5 px-1">
                      <button
                        type="button"
                        onClick={() => sendFeedback(msg.id, 'helpful')}
                        disabled={!!verdicts[msg.id]}
                        className={`ui-btn relative hit-44 p-1.5 rounded transition-colors ${
                          verdicts[msg.id] === 'helpful'
                            ? 'bg-accent-100 text-accent-600 dark:bg-accent-900/40 dark:text-accent-400'
                            : 'text-foreground-muted hover:text-accent-500 hover:bg-surface disabled:opacity-30'
                        }`}
                        aria-label={t('helpful')}
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => sendFeedback(msg.id, 'not_helpful')}
                        disabled={!!verdicts[msg.id]}
                        className={`ui-btn relative hit-44 p-1.5 rounded transition-colors ${
                          verdicts[msg.id] === 'not_helpful'
                            ? 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400'
                            : 'text-foreground-muted hover:text-red-500 hover:bg-surface disabled:opacity-30'
                        }`}
                        aria-label={t('notHelpful')}
                      >
                        <ThumbsDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex gap-2.5">
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-purple-500 to-blue-500 flex items-center justify-center shrink-0">
                  <Bot className="w-3.5 h-3.5 text-white" />
                </div>
                <div className="bg-surface-secondary rounded-2xl rounded-ss-sm px-3.5 py-3 flex items-center gap-1">
                  {[0, 1, 2].map(i => (
                    <span
                      key={i}
                      className="w-1.5 h-1.5 rounded-full bg-foreground-muted animate-bounce"
                      style={{ animationDelay: `${i * 150}ms` }}
                    />
                  ))}
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <div className="border-t border-border-default px-3 py-2.5 shrink-0">
            <form
              onSubmit={e => {
                e.preventDefault()
                submit()
              }}
              className="flex items-end gap-2"
            >
              <AutoGrowTextarea
                ref={inputRef}
                value={input}
                maxRows={6}
                onChange={e => setInput(e.target.value)}
                {...enter}
                placeholder={t('placeholder')}
                aria-label={t('placeholder')}
                maxLength={2000}
                className="flex-1 min-w-0 text-sm leading-5 bg-transparent text-foreground placeholder:text-foreground-muted focus:outline-none py-1.5"
              />
              <button
                type="submit"
                disabled={loading || input.trim().length === 0}
                className="ui-btn p-2 min-w-control min-h-control md:min-w-0 md:min-h-0 flex items-center justify-center rounded-xl bg-gradient-to-br from-purple-500 to-blue-500 hover:from-purple-600 hover:to-blue-600 text-white transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                aria-label={t('send')}
              >
                <Send className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </>
  )
}
