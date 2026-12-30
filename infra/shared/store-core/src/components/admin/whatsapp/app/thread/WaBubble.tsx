'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { ChevronDown, Copy, Loader2, FileText, ListChecks, Mic, Smartphone, Image as ImageIcon, Plus, RotateCcw, Reply, Sparkles, Video, CheckSquare, Square } from 'lucide-react'
import { useTranslations } from 'next-intl'
import PayloadView from '@/components/chat/PayloadView'
import Ticks from '@/components/chat/Ticks'
import { isSticker } from '@/components/chat/AttachmentView'
import { timeLabel, fullTimeLabel } from '@/components/chat/format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { classifyText, needsTranslation } from '@/lib/support/lang-detect'
import { isPhoneOnlyText } from '@/lib/support/phone-only'
import { languageLabel, type AttachmentKind, type SupportMessage } from '@/lib/support/types'
import Popover from '@/components/ui/Popover'
import EmojiPicker, { QUICK_EMOJIS } from './EmojiPicker'
import CartCard from './CartCard'
import ProductRefCard from './ProductRefCard'
import MessageMedia, { ContactCards, LocationCard, type MediaView } from './MessageMedia'
import { linkify } from './api'

export interface BubbleProps {
  m: SupportMessage
  canWrite: boolean
  selectMode: boolean
  selected: boolean
  highlighted: boolean
  onToggleSelect: (id: string) => void
  onReply: (m: SupportMessage) => void
  onReact: (m: SupportMessage, emoji: string) => void
  onQuote: (m: SupportMessage) => void
  onSelect: (m: SupportMessage) => void
  onRetry: (m: SupportMessage) => void
  onJump: (id: string) => void
  onView: (v: MediaView | null) => void
  /** The chat this thread shows (the message may belong to an older session of the contact). */
  chatId?: string
  /** The language the agent reads in, and how to get a message in it (null = failed). */
  targetLang?: string
  onTranslate?: (m: SupportMessage, to: string) => Promise<string | null>
  /** Auto-translate is on: a translation made for this message (or kept from before) shows at once. */
  autoOn?: boolean
  autoTranslation?: string | null
}

const KIND_ICON: Partial<Record<AttachmentKind, typeof ImageIcon>> = { image: ImageIcon, video: Video, audio: Mic, pdf: FileText, doc: FileText }

export const isMine = (m: SupportMessage) => m.sender !== 'customer' && m.sender !== 'system'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

export function senderLabel(m: SupportMessage, t?: T): string | null {
  if (!isMine(m)) return null
  if (m.origin === 'phone') return t ? t('waThread.bubble.whatsappApp') : 'WhatsApp app'
  if (m.origin === 'auto') return t ? t('waThread.bubble.aiAuto') : 'AI · auto'
  if (m.sender === 'ai' || m.sender === 'bot') return 'AI'
  return m.senderName && m.senderName !== 'You' ? m.senderName : null
}

function Text({ text }: { text: string }) {
  return (
    <p className="text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
      {linkify(text).map((p, i) =>
        p.href ? (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="underline text-primary-700 dark:text-primary-300">{p.text}</a>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </p>
  )
}

/** In place of the stored marker: the message exists only in WhatsApp on the phone. */
function PhoneOnlyNotice() {
  const t = useTranslations('admin.customers')
  return (
    <div className="flex items-start gap-2 min-w-0">
      <Smartphone className="w-4 h-4 mt-0.5 shrink-0 text-foreground-muted" aria-hidden />
      <div className="min-w-0">
        <p className="text-sm text-foreground break-words [overflow-wrap:anywhere]">{t('waThread.bubble.phoneOnlyTitle')}</p>
        <p className="text-xs text-foreground-muted break-words [overflow-wrap:anywhere]">{t('waThread.bubble.phoneOnlyHint')}</p>
      </div>
    </div>
  )
}

function BubbleMenu({ m, mine, canWrite, anchor, onClose, ...cb }: Pick<BubbleProps, 'onReply' | 'onReact' | 'onQuote' | 'onSelect'> & { m: SupportMessage; mine: boolean; canWrite: boolean; anchor: RefObject<HTMLElement | null>; onClose: () => void }) {
  const t = useTranslations('admin.customers')
  const [picker, setPicker] = useState(false)
  const item = 'w-full flex items-center gap-2 px-3 py-1.5 max-md:min-h-11 text-xs text-foreground hover:bg-surface-secondary text-start'
  const run = (fn: () => void) => () => {
    fn()
    onClose()
  }
  return (
    <Popover open anchor={anchor} placement={mine ? 'bottom-end' : 'bottom-start'} onDismiss={onClose} role="menu" aria-label={t('waThread.bubble.actions')} className="w-56 rounded-xl border border-border-default bg-surface-elevated shadow-xl overflow-hidden">
      {canWrite && (
        <div className="flex items-center gap-0.5 px-2 py-1.5 border-b border-border-default">
          {QUICK_EMOJIS.map(e => (
            <button key={e} type="button" aria-label={t('waThread.bubble.react', { emoji: e })} onClick={run(() => cb.onReact(m, e))} className={`h-control w-control rounded-full text-lg hover:bg-surface-secondary ${m.reactions?.business === e ? 'bg-primary-100 dark:bg-primary-900/40' : ''}`}>
              {e}
            </button>
          ))}
          <button type="button" aria-label={t('waThread.bubble.moreEmojis')} aria-expanded={picker} onClick={() => setPicker(v => !v)} className="h-control w-control rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary">
            <Plus className="w-4 h-4" />
          </button>
        </div>
      )}
      {picker && <EmojiPicker className="!w-full !rounded-none !border-0 !shadow-none" onPick={e => run(() => cb.onReact(m, e))()} />}
      {canWrite && (
        <button type="button" role="menuitem" className={item} onClick={run(() => cb.onReply(m))}>
          <Reply className="w-3.5 h-3.5" /> {t('waThread.bubble.reply')}
        </button>
      )}
      {!isPhoneOnlyText(m.text) && (
        <button type="button" role="menuitem" className={item} onClick={run(() => navigator.clipboard?.writeText(m.text || m.attachments.map(a => a.name).join(', ')).catch(() => {}))}>
          <Copy className="w-3.5 h-3.5" /> {t('waThread.bubble.copy')}
        </button>
      )}
      {canWrite && (
        <>
          <button type="button" role="menuitem" className={item} onClick={run(() => cb.onQuote(m))}>
            <Sparkles className="w-3.5 h-3.5 text-violet-500" /> {t('waThread.bubble.aiQuote')}
          </button>
          <button type="button" role="menuitem" className={item} onClick={run(() => cb.onSelect(m))}>
            <ListChecks className="w-3.5 h-3.5" /> {t('waThread.bubble.select')}
          </button>
        </>
      )}
    </Popover>
  )
}

/** One message: WhatsApp-style bubble (customer left, business right) with quote, media, reactions, ticks and an inline menu. */
export default function WaBubble(p: BubbleProps) {
  const { timeZone, country } = useStoreConfig().region ?? {}
  const t = useTranslations('admin.customers')
  const { m, canWrite, selectMode, selected, highlighted } = p
  const [menu, setMenu] = useState(false)
  const [original, setOriginal] = useState(false)
  const [tr, setTr] = useState<string | null>(null)
  const [showTr, setShowTr] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const press = useRef<ReturnType<typeof setTimeout> | null>(null)
  const menuBtn = useRef<HTMLButtonElement>(null)

  // A new target language drops the shown translation.
  useEffect(() => {
    setTr(null)
    setShowTr(false)
    setFailed(false)
  }, [p.targetLang])
  // Every message, sent or received, can be read in the viewer's language unless it already is.
  const cls = classifyText(m.text ?? '')
  const phoneOnly = isPhoneOnlyText(m.text)
  const canTranslate = !phoneOnly && !!p.onTranslate &&!!p.targetLang && !!m.text && !m.id.startsWith('tmp:') && needsTranslation(m.text, p.targetLang, cls)
  const auto = p.autoOn ? p.autoTranslation ?? (m.translation && m.translation.lang === p.targetLang ? m.translation.text : null) : null
  useEffect(() => {
    if (auto && canTranslate) {
      setTr(auto)
      setShowTr(true)
    }
  }, [auto, canTranslate, p.targetLang])
  const fromLanguage = languageLabel(cls.lang ?? m.lang)
  const translate = async () => {
    if (!p.onTranslate || !p.targetLang) return
    setBusy(true)
    setFailed(false)
    const text = await p.onTranslate(m, p.targetLang).catch(() => null)
    setBusy(false)
    if (text) {
      setTr(text)
      setShowTr(true)
    } else setFailed(true)
  }

  if (m.sender === 'system') {
    return (
      <div data-mid={m.id} data-history-key={m.id} className="flex justify-center my-1">
        <span className="min-w-0 max-w-[80%] rounded-full bg-surface-secondary px-3 py-1 text-[11px] text-foreground-muted text-center [overflow-wrap:anywhere]">{m.text}</span>
      </div>
    )
  }
  const mine = isMine(m)
  if (m.deletedAt) {
    return (
      <div data-mid={m.id} data-history-key={m.id} className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'} ${highlighted ? 'rounded-lg bg-amber-100 dark:bg-amber-900/20 transition-colors' : ''}`}>
        <div className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-2.5 py-1.5 ${mine ? 'bg-primary-100/60 dark:bg-primary-900/20 rounded-ee-md' : 'bg-surface-elevated border border-border-default rounded-es-md'}`}>
          <p className="text-sm italic text-foreground-muted">{t('waThread.bubble.deleted')}</p>
          <p className="text-end text-[10px] text-foreground-muted tabular-nums" title={fullTimeLabel(m.at, 'en', timeZone, country)}>{timeLabel(m.at, 'en', timeZone, country)}</p>
        </div>
      </div>
    )
  }
  const label = senderLabel(m, t)
  // i18n-keys: admin.customers.waThread.bubble.kind.*
  const kindLabel = (k: string) => (t.has(`waThread.bubble.kind.${k}`) ? t(`waThread.bubble.kind.${k}`) : k)
  const stickerOnly = !m.text && m.attachments.length > 0 && m.attachments.every(isSticker)
  const loc = m.payloads.find(x => x.type === 'location')
  const contacts = m.payloads.find(x => x.type === 'contacts')
  const cart = m.payloads.find(x => x.type === 'cart')
  const productRef = m.payloads.find(x => x.type === 'product_ref')
  // Media and cards share one width, as on WhatsApp (height follows the content); plain text keeps to its length.
  const card = !stickerOnly && (m.attachments.some(x => !isSticker(x)) || m.payloads.length > 0)
  const reactions = [m.reactions?.customer && { who: 'customer' as const, e: m.reactions.customer }, m.reactions?.business && { who: 'business' as const, e: m.reactions.business }].filter(Boolean) as Array<{ who: 'customer' | 'business'; e: string }>
  const QIcon = m.replyTo?.kind ? KIND_ICON[m.replyTo.kind] : undefined
  const startPress = () => {
    press.current = setTimeout(() => setMenu(true), 450)
  }
  const endPress = () => press.current && clearTimeout(press.current)

  return (
    <div
      data-mid={m.id} data-history-key={m.id}
      className={`group flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'} ${highlighted ? 'rounded-lg bg-amber-100 dark:bg-amber-900/20 transition-colors' : ''}`}
      onClick={selectMode ? () => p.onToggleSelect(m.id) : undefined}
    >
      {selectMode && (
        <span className={`shrink-0 order-first self-center ${selected ? 'text-primary-600 dark:text-primary-400' : 'text-foreground-muted'}`} role="checkbox" aria-checked={selected} aria-label={t('waThread.bubble.selectMessage')}>
          {selected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5" />}
        </span>
      )}
      <div className={`relative min-w-0 ${card ? 'w-[20rem] max-w-[82%]' : 'max-w-[82%] sm:max-w-[70%]'} ${reactions.length ? 'mb-3' : ''}`} onTouchStart={!selectMode ? startPress : undefined} onTouchEnd={endPress} onTouchMove={endPress}>
        <div
          className={`rounded-2xl px-2.5 py-1.5 ${stickerOnly ? '' : mine ? 'bg-primary-100 dark:bg-primary-900/40 rounded-ee-md' : 'bg-surface-elevated border border-border-default rounded-es-md'} text-foreground space-y-1`}
        >
          {label && <p className={`text-[11px] font-semibold ${m.origin === 'auto' || m.sender === 'ai' ? 'text-violet-600 dark:text-violet-400' : 'text-primary-700 dark:text-primary-300'}`}>{label}</p>}
          {m.replyTo && (
            <button type="button" onClick={e => { e.stopPropagation(); p.onJump(m.replyTo!.id) }} aria-label={t('waThread.bubble.goToQuoted')} className="block w-full text-start rounded-lg border-s-4 border-primary-500 bg-surface-secondary px-2 py-1 max-md:min-h-control min-w-0">
              <span className="block text-[11px] font-semibold text-primary-700 dark:text-primary-300 truncate">{m.replyTo.sender === 'customer' ? m.replyTo.senderName || t('waThread.bubble.customer') : m.replyTo.senderName && m.replyTo.senderName !== 'You' ? m.replyTo.senderName : t('waThread.bubble.you')}</span>
              <span className="flex items-center gap-1 text-xs text-foreground-secondary min-w-0">
                {QIcon && <QIcon className="w-3 h-3 shrink-0" />}
                <span className="truncate">{m.replyTo.text || (m.replyTo.kind ? kindLabel(m.replyTo.kind) : t('waThread.bubble.message'))}</span>
              </span>
            </button>
          )}
          <MessageMedia items={m.attachments} mine={mine} onView={p.onView} />
          {loc?.type === 'location' && <LocationCard p={loc} />}
          {contacts?.type === 'contacts' && <ContactCards p={contacts} canWrite={canWrite} />}
          {cart?.type === 'cart' && <CartCard chatId={p.chatId ?? m.sessionId} cart={cart} onQuote={() => p.onQuote(m)} />}
          {productRef?.type === 'product_ref' && <ProductRefCard p={productRef} />}
          <PayloadView payloads={m.payloads.filter(x => x.type !== 'location' && x.type !== 'contacts' && x.type !== 'cart' && x.type !== 'product_ref')} />
          {phoneOnly ? <PhoneOnlyNotice /> : m.text && <Text text={showTr && tr ? tr : m.text} />}
          {canTranslate && (
            <div className="flex items-center gap-1.5 text-[11px] text-foreground-muted">
              {tr ? (
                <>
                  {showTr && <span>{cls.kind === 'romanised' ? t('waThread.bubble.translatedFromRomanised', { language: fromLanguage }) : cls.kind === 'mixed' ? t('waThread.bubble.translatedFromMixed', { language: fromLanguage }) : t('waThread.bubble.translatedFrom', { language: fromLanguage })}</span>}
                  <button type="button" onClick={e => { e.stopPropagation(); setShowTr(v => !v) }} className="hover:underline">{showTr ? t('waThread.bubble.showOriginal') : t('waThread.bubble.showTranslation')}</button>
                </>
              ) : (
                <button type="button" disabled={busy} onClick={e => { e.stopPropagation(); void translate() }} className="inline-flex items-center gap-1 hover:underline disabled:opacity-70">
                  {busy && <Loader2 className="w-3 h-3 animate-spin" aria-hidden />} {t('waThread.bubble.translate')}
                </button>
              )}
              {failed && <span role="alert" className="text-red-600 dark:text-red-400">{t('waThread.bubble.translateFailed')}</span>}
            </div>
          )}
          {m.original && (
            <div>
              <button type="button" onClick={() => setOriginal(v => !v)} aria-expanded={original} className="text-[11px] text-foreground-muted hover:underline">{original ? t('waThread.bubble.hideOriginal') : t('waThread.bubble.showOriginal')}</button>
              {original && <p className="text-xs italic text-foreground-secondary whitespace-pre-wrap break-words">{m.original.text}</p>}
            </div>
          )}
          <div className="flex items-center justify-end gap-1 -mb-0.5">
            {m.editedAt && <span className="text-[10px] text-foreground-muted">{t('waThread.bubble.edited')}</span>}
            <span title={fullTimeLabel(m.at, 'en', timeZone, country)} className="text-[10px] text-foreground-muted tabular-nums">{timeLabel(m.at, 'en', timeZone, country)}</span>
            {mine && <Ticks status={m.status} className="text-foreground-muted" />}
          </div>
          {m.status === 'failed' && (
            <div className="flex items-center gap-2 text-[11px] text-red-600 dark:text-red-400">
              <span className="min-w-0 break-words">{m.error || t('waThread.bubble.notSent')}</span>
              {m.clientId && (
                <button type="button" onClick={e => { e.stopPropagation(); p.onRetry(m) }} className="shrink-0 inline-flex items-center gap-1 font-semibold hover:underline">
                  <RotateCcw className="w-3 h-3" /> {t('waThread.bubble.retry')}
                </button>
              )}
            </div>
          )}
        </div>
        {reactions.length > 0 && (
          <div className={`absolute -bottom-3 ${mine ? 'end-2' : 'start-2'} flex gap-0.5 max-md:gap-3`}>
            {reactions.map(r => (
              <button
                key={r.who}
                type="button"
                disabled={!canWrite || r.who === 'customer'}
                aria-label={r.who === 'business' ? t('waThread.bubble.yourReaction', { emoji: r.e }) : t('waThread.bubble.customerReactionWith', { emoji: r.e })}
                title={r.who === 'business' ? t('waThread.bubble.removeReaction') : t('waThread.bubble.customerReaction')}
                onClick={e => { e.stopPropagation(); p.onReact(m, '') }}
                className="h-5 min-w-[1.25rem] px-1 rounded-full bg-surface-elevated border border-border-default text-xs leading-none shadow-sm whitespace-nowrap max-md:relative max-md:hit-44"
              >
                {r.e}
              </button>
            ))}
          </div>
        )}
        {!selectMode && (
          <>
            <button ref={menuBtn} type="button" onClick={() => setMenu(v => !v)} aria-label={t('waThread.bubble.actions')} aria-haspopup="menu" aria-expanded={menu} className={`absolute top-0.5 end-0.5 h-5 w-5 rounded-full bg-surface-elevated text-foreground-secondary shadow flex items-center justify-center max-md:hit-44 ${menu ? '' : 'opacity-0 group-hover:opacity-100 focus:opacity-100 max-md:[@media(hover:none)]:opacity-60'} transition-opacity`}>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {menu && <BubbleMenu m={m} mine={mine} canWrite={canWrite} anchor={menuBtn} onClose={() => setMenu(false)} onReply={p.onReply} onReact={p.onReact} onQuote={p.onQuote} onSelect={p.onSelect} />}
          </>
        )}
      </div>
    </div>
  )
}
