'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bot, Globe, Mail, MessageSquareText, PanelRight, Smartphone, Sparkles, Undo2, UserRoundCheck } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useToast } from '@/contexts/ToastContext'
import Popover from '@/components/ui/Popover'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { driveToAttachment } from '@/components/admin/drive/api'
import { useDrivePicker } from '@/components/admin/drive/DrivePicker'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import Composer, { type ComposerHandle, type ReadyAttachment } from '@/components/chat/Composer'
import LanguagePicker from '@/components/chat/LanguagePicker'
import MessageList from '@/components/chat/MessageList'
import PresenceBadge from '@/components/chat/PresenceBadge'
import TypingIndicator from '@/components/chat/TypingIndicator'
import { useSupportChat } from '@/components/chat/useSupportChat'
import { waChatHref } from '@/lib/whatsapp/scope'
import { languageLabel, type SupportChannel, type SupportMessage, type SupportSession } from '@/lib/support/types'
import type { SupportNote } from '@/lib/support/inbox-types'
import AssignMenu from './AssignMenu'
import { useOpsApi } from './ops-api'
import { ConversationLoading, MessagesLoading } from './SupportInboxLoading'
import { useSupportBus, type SupportBus } from './support-bus'
import TemplatePicker from './TemplatePicker'
import { WaActiveDot, WaActivity, WaWindowChip } from './WaStatus'
import { windowInfo } from './window'

// The replies go to customers and stay as written; only the category chips are translated.
// i18n-keys: admin.customers.support.conversation.quickCategory.*
// i18n-keys: admin.customers.support.channel.*
const QUICK_REPLIES = [
  { category: 'greeting', replies: ['Hello! Thank you for reaching out to {store} support. How can I help you today?', "Hi! I'm here to help. Let me look into this for you right away."] },
  {
    category: 'order',
    replies: [
      'Could you share your order number so I can check the details?',
      'Your order is confirmed and being processed. You will get a shipping update shortly.',
      'Your order has shipped. It should reach you within 3–7 business days.',
      'I have escalated this to our fulfilment team. You will hear back within 24 hours.',
    ],
  },
  {
    category: 'payment',
    replies: [
      'Your payment has been received and your order is confirmed.',
      'I can see a payment discrepancy. Our finance team will resolve it within 2 business days.',
      'Refunds are processed within 5–7 business days to the original payment method.',
    ],
  },
  { category: 'closing', replies: ['Is there anything else I can help you with?', 'Thank you for contacting {store} support. Have a great day!'] },
]

export const CHANNEL_ICON: Record<SupportChannel, typeof Globe> = { web: Globe, app: Smartphone, whatsapp: MessageSquareText, email: Mail }
export const CHANNEL_LABEL: Record<SupportChannel, string> = { web: 'Website', app: 'App', whatsapp: 'WhatsApp', email: 'Email' }

function QuickReplies({ onPick }: { onPick: (reply: string) => void }) {
  const t = useTranslations('admin.customers')
  const [open, setOpen] = useState(false)
  const [cat, setCat] = useState(QUICK_REPLIES[0].category)
  const btn = useRef<HTMLButtonElement>(null)
  return (
    <div className="shrink-0">
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen(v => !v)}
        title={t('support.conversation.quickReplies')}
        aria-label={t('support.conversation.quickReplies')}
        className="h-10 max-md:h-control w-10 max-md:w-control rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary"
      >
        <MessageSquareText className="w-5 h-5" />
      </button>
      {open && (
        <Popover open anchor={btn} placement="top-start" onDismiss={() => setOpen(false)} className="w-[min(22rem,80vw)] rounded-xl border border-border-default bg-surface-elevated shadow-xl overflow-hidden">
          <div className="flex gap-1 overflow-x-auto px-2 pt-2 max-md:py-2.5">
            {QUICK_REPLIES.map(q => (
              <button
                key={q.category}
                type="button"
                onClick={() => setCat(q.category)}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-medium max-md:relative max-md:hit-44 ${cat === q.category ? 'bg-primary-500 text-white' : 'bg-surface-secondary text-foreground-secondary'}`}
              >
                {t(`support.conversation.quickCategory.${q.category}`)}
              </button>
            ))}
          </div>
          <div className="max-h-56 overflow-y-auto p-2 space-y-1">
            {QUICK_REPLIES.find(q => q.category === cat)?.replies.map(r => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  onPick(r)
                  setOpen(false)
                }}
                className="w-full text-start text-xs text-foreground-secondary hover:text-foreground hover:bg-surface-secondary rounded-lg px-2.5 py-2 max-md:min-h-control"
              >
                {r}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </div>
  )
}

function ModeSwitch({ mode, onChange }: { mode: 'reply' | 'note'; onChange: (m: 'reply' | 'note') => void }) {
  const t = useTranslations('admin.customers')
  return (
    <div className="flex items-center gap-2 border-t border-border-default bg-surface px-3 pt-2">
      <div role="tablist" aria-label={t('support.conversation.messageType')} className="inline-flex rounded-lg bg-surface-secondary p-0.5 text-xs font-medium max-md:h-control max-md:p-1">
        {(['reply', 'note'] as const).map(m => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => onChange(m)}
            className={`px-3 h-6 max-md:h-full rounded-md max-md:relative max-md:hit-44 ${mode === m ? (m === 'note' ? 'bg-amber-500 text-white' : 'bg-surface-elevated text-foreground shadow-sm') : 'text-foreground-muted hover:text-foreground'}`}
          >
            {m === 'reply' ? t('support.conversation.reply') : t('support.conversation.note')}
          </button>
        ))}
      </div>
      {mode === 'note' && <span className="text-[11px] text-amber-700 dark:text-amber-400">{t('support.conversation.teamOnly')}</span>}
    </div>
  )
}

interface Props {
  sessionId: string
  /** The inbox keeps its row (and the info pane) in step with what this pane learns. */
  onSession?: (s: SupportSession) => void
  /** Phone width: back to the chat list. */
  onBack?: () => void
  /** Shows the customer-panel toggle in the header; the panel itself lives beside the thread (see SupportInfoPane). */
  onToggleInfo?: () => void
  infoOpen?: boolean
  /** Where this chat's live events go (the info pane listens); defaults to a private bus. */
  bus?: SupportBus
  /** Hide the customer link (already on the customer's page). */
  inCustomerPage?: boolean
  onPickFromDrive?: () => Promise<ReadyAttachment[] | null>
}

/** One support conversation for an agent: the chat, who's handling it, and what they can do. */
export default function SupportConversation({ sessionId, onSession, onBack, onToggleInfo, infoOpen = false, bus: busProp, inCustomerPage, onPickFromDrive }: Props) {
  const t = useTranslations('admin.customers')
  const { api } = useOpsApi()
  const ownBus = useSupportBus()
  const { emit } = busProp ?? ownBus
  const chat = useSupportChat({ sessionId, role: 'admin', onEvent: emit })
  const s = chat.session
  const canWrite = useCanWrite('customers')
  const canDrive = useHasScope('drive:read')
  const drive = useDrivePicker()
  const pickFromDrive = useCallback(async () => (await drive.pick({ title: t('support.conversation.attachFromDrive') }))?.map(driveToAttachment) ?? null, [drive.pick, t])
  const storeName = useStoreConfig().identity.name
  const { showToast } = useToast()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const composer = useRef<ComposerHandle>(null)
  const [mode, setMode] = useState<'reply' | 'note'>('reply')
  const [legacyReply, setLegacyReply] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (s) onSession?.(s)
  }, [s, onSession])

  const act = async (what: 'join' | 'handback' | 'close') => {
    setBusy(what)
    try {
      const r =
        what === 'close'
          ? await fetch(`/api/admin/support/sessions/${sessionId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'closed' }) })
          : await fetch(`/api/admin/support/sessions/${sessionId}/${what}`, { method: 'POST' })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d?.error || t('support.conversation.actionFailed'))
      if (d.session) chat.setSession(() => d.session)
      if (what === 'close') chat.setSession(x => (x ? { ...x, status: 'closed' } : x))
      if (what === 'join') composer.current?.focus()
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('support.conversation.actionFailed'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const sendNote = async (body: string) => {
    const r = await api(`sessions/${sessionId}/notes`, 'POST', { body })
    if (r.ok && r.data.note) emit({ kind: 'note', sessionId, note: r.data.note as SupportNote })
    else {
      showToast(r.error ?? t('support.conversation.noteFailed'), 'error')
      setText(body)
    }
  }

  const sendTemplate = async (slug: string, variables: Record<string, string>) => {
    const r = await api(`sessions/${sessionId}/template`, 'POST', { slug, variables })
    if (!r.ok) {
      showToast(r.error ?? t('support.conversation.templateFailed'), 'error')
      return false
    }
    showToast(t('support.templateSent'), 'success')
    chat.reload()
    return true
  }

  const upload = useCallback(
    (file: File, onProgress: (pct: number) => void) => chat.upload(file, onProgress),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chat.upload]
  )

  const isMine = useCallback((m: SupportMessage) => m.sender !== 'customer' && m.sender !== 'system', [])
  const labelFor = useCallback((m: SupportMessage) => (m.sender === 'customer' ? null : m.origin === 'phone' ? t('support.conversation.whatsappApp') : m.origin === 'auto' ? t('support.conversation.assistantAuto') : m.senderName === 'You' ? null : m.senderName), [t])
  const showTicks = useCallback((m: SupportMessage) => m.sender !== 'customer' && m.sender !== 'system', [])
  const orderHref = useCallback((id: string) => ap(`/admin/orders/${id}`), [])

  if (chat.error && !s) return <div className="h-full flex items-center justify-center text-sm text-foreground-muted p-6 text-center [overflow-wrap:anywhere]">{chat.error}</div>
  if (!s) return <ConversationLoading />

  const closed = s.status === 'closed'
  const mineToHandle = s.handler === 'human' && s.assignedAdminId === chat.me
  const someoneElse = s.handler === 'human' && s.assignedAdminId && s.assignedAdminId !== chat.me
  const ChannelIcon = CHANNEL_ICON[s.channel]
  const waClosed = s.channel === 'whatsapp' && s.waWindowExpiresAt && new Date(s.waWindowExpiresAt).getTime() < Date.now()
  const win = windowInfo(s.waWindowExpiresAt, now)
  const isWa = s.channel === 'whatsapp'
  const present = !isWa && !!(s.customer.id || s.customerLastSeenAt)
  const templateMode = isWa && !closed && canWrite && !win.open && mode === 'reply' && !(s.waProvider !== 'meta' && legacyReply)
  const lastCustomer = [...chat.messages].reverse().find(m => m.sender === 'customer')?.text ?? ''
  const typingLabel = chat.typing ? (chat.typing.who === 'ai' ? t('support.conversation.assistantReplying') : chat.typing.who === 'customer' ? t('support.conversation.typing', { name: s.customer.name }) : null) : null

  const header = (
    <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border-default bg-surface-elevated px-2 py-2 sm:px-3">
      {onBack && (
        <button type="button" onClick={onBack} aria-label={t('support.conversation.back')} className="flex h-9 max-md:h-control w-9 max-md:w-control shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary lg:hidden">
          <ArrowLeft className="h-5 w-5" />
        </button>
      )}
      <div className="flex min-w-0 flex-1 basis-52 items-center gap-2.5 px-1">
        <span className="relative shrink-0">
          <WaAvatar name={s.customer.name} colorKey={s.customer.phone ?? s.customer.id ?? s.id} size="sm" className="h-9 w-9" />
          <span className="absolute -bottom-0.5 -end-0.5">
            {isWa && <WaActiveDot expiresAt={s.waWindowExpiresAt} />}
            {present && <PresenceBadge compact lastSeenAt={s.customerLastSeenAt} />}
          </span>
        </span>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            {inCustomerPage || !s.customer.id ? (
              <p className="truncate text-sm font-semibold text-foreground">{s.customer.name}</p>
            ) : (
              <a href={ap(`/admin/customers/${s.customer.id}/view`)} className="truncate text-sm font-semibold text-foreground hover:underline">
                {s.customer.name}
              </a>
            )}
            <span title={t(`support.channel.${s.channel}`)} className="shrink-0 text-foreground-muted">
              <ChannelIcon className="h-3.5 w-3.5" />
            </span>
            {s.ticket && <span className="shrink-0 font-mono text-[11px] text-foreground-muted">{s.ticket}</span>}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
            {isWa && (
              <>
                <span className="truncate text-[11px] text-foreground-muted">{s.customer.phone ?? 'WhatsApp'}</span>
                <WaActivity expiresAt={s.waWindowExpiresAt} />
              </>
            )}
            {present && <PresenceBadge lastSeenAt={s.customerLastSeenAt} />}
            <span className={`inline-flex min-w-0 max-w-full items-center gap-1 whitespace-nowrap text-[11px] font-medium ${s.handler === 'ai' ? 'text-violet-600 dark:text-violet-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {s.handler === 'ai' ? <Bot className="h-3.5 w-3.5 shrink-0" /> : <UserRoundCheck className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate">{closed ? t('support.filter.closed') : s.handler === 'ai' ? t('support.conversation.assistantHandling') : mineToHandle ? t('support.conversation.youHandling') : s.adminName ? t('support.conversation.nameHandling', { name: s.adminName }) : t('support.conversation.waitingAgent')}</span>
            </span>
            {isWa && <WaWindowChip expiresAt={s.waWindowExpiresAt} />}
            {isWa && s.waProvider === 'meta' && <span title={t('support.conversation.ownNumberTitle')} className="inline-flex items-center whitespace-nowrap rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-medium text-primary-700 dark:bg-primary-900/20 dark:text-primary-300">{t('support.conversation.yourNumber')}</span>}
            {s.customerLang && s.customerLang !== chat.lang && <span className="whitespace-nowrap text-[11px] text-foreground-muted">{t('support.conversation.writesIn', { language: languageLabel(s.customerLang) })}</span>}
          </div>
        </div>
      </div>
      <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5">
        <LanguagePicker value={chat.lang} onChange={chat.setLanguage} title={t('support.conversation.chatLanguage')} />
        {!closed && <AssignMenu session={s} me={chat.me} canWrite={canWrite} onAssigned={ns => chat.setSession(() => ns)} />}
        {!closed && canWrite && !mineToHandle && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => act('join')}
            className="inline-flex h-control items-center gap-1 whitespace-nowrap rounded-lg bg-primary-500 px-3 text-xs font-semibold text-white hover:bg-primary-600 disabled:opacity-60"
          >
            <UserRoundCheck className="h-3.5 w-3.5" />
            {someoneElse ? t('support.conversation.takeOver') : t('support.conversation.join')}
          </button>
        )}
        {!closed && canWrite && s.handler === 'human' && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => act('handback')}
            title={t('support.conversation.handBack')}
            aria-label={t('support.conversation.handBack')}
            className="flex h-control w-control items-center justify-center rounded-lg border border-border-default text-foreground-secondary hover:bg-surface-secondary disabled:opacity-60 max-md:relative max-md:hit-44"
          >
            <Undo2 className="h-4 w-4" />
          </button>
        )}
        {!closed && canWrite && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => act('close')}
            className="h-control whitespace-nowrap rounded-lg border border-border-default px-2.5 text-xs font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-60"
          >
            {t('support.conversation.close')}
          </button>
        )}
        {onToggleInfo && (
          <button
            type="button"
            onClick={onToggleInfo}
            aria-pressed={infoOpen}
            title={infoOpen ? t('support.conversation.hidePanel') : t('support.conversation.showPanel')}
            aria-label={infoOpen ? t('support.conversation.hidePanel') : t('support.conversation.showPanel')}
            className={`flex h-control w-control items-center justify-center rounded-full max-md:relative max-md:hit-44 ${infoOpen ? 'bg-primary-500/15 text-primary-700 dark:text-primary-300' : 'text-foreground-secondary hover:bg-surface-secondary'}`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </header>
  )

  const banner = (
    <>
      {s.handler === 'human' && !closed && (s.handoffSummary || s.handoffReason) && (
        <div className="px-4 py-2 shrink-0 border-b border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/15 text-xs text-amber-900 dark:text-amber-200">
          <p className="font-semibold flex items-center gap-1 [overflow-wrap:anywhere]">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            {s.handoffReason ? t('support.conversation.handedOverReason', { reason: s.handoffReason }) : t('support.conversation.handedOver')}
          </p>
          {s.handoffSummary && <p className="mt-0.5 max-h-32 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{s.handoffSummary}</p>}
        </div>
      )}
      {waClosed && !closed && s.waProvider !== 'meta' && !templateMode && (
        <div className="px-4 py-1.5 border-b border-border-default bg-surface-secondary text-[11px] text-foreground-muted">
          {t('support.conversation.windowNotice')}
        </div>
      )}
    </>
  )

  // A chat on the store's own WhatsApp number lives on the WhatsApp page (the session GET's `movedTo`, derived here).
  const movedTo = s.channel === 'whatsapp' && s.waProvider === 'meta' ? waChatHref(s.id) : null
  const composerNode = movedTo ? (
    <div className="shrink-0 border-t border-border-default bg-surface-secondary px-4 py-3 text-center text-sm text-foreground-secondary">
      {t.rich('support.conversation.movedTo', {
        link: chunks => <a href={ap(movedTo)} className="font-medium text-primary-600 hover:underline dark:text-primary-400">{chunks}</a>,
      })}
    </div>
  ) : (
    <div data-tour="support.reply" className="shrink-0 [&>:last-child]:border-t-0">
      {!closed && canWrite && <ModeSwitch mode={mode} onChange={setMode} />}
      {templateMode ? (
        <>
          <TemplatePicker
            onSend={sendTemplate}
            customerName={s.customer.name}
            intro={s.waWindowExpiresAt ? t('support.conversation.introExpired') : t('support.conversation.introNew')}
          />
          {s.waProvider !== 'meta' && (
            <button type="button" onClick={() => setLegacyReply(true)} className="block w-full border-t border-border-default bg-surface px-3 py-1.5 max-md:min-h-control text-center text-[11px] text-foreground-muted hover:text-foreground">
              {t('support.conversation.writeInstead')}
            </button>
          )}
        </>
      ) : (
        <Composer
          ref={composer}
          text={text}
          setText={setText}
          onSend={(body, a) => (mode === 'note' ? sendNote(body) : chat.send(body, a))}
          upload={mode === 'note' ? undefined : upload}
          allowVoice={mode === 'reply'}
          note={mode === 'note'}
          onVoiceError={m => showToast(m, 'error')}
          onPickFromDrive={mode === 'note' ? undefined : onPickFromDrive ?? (canDrive ? pickFromDrive : undefined)}
          onTyping={mode === 'note' ? undefined : chat.notifyTyping}
          notice={closed ? t('support.conversation.closedNotice') : !canWrite ? t('support.conversation.readOnlyNotice') : undefined}
          placeholder={mode === 'note' ? t('support.conversation.teamOnly') : s.handler === 'ai' ? t('support.conversation.takeOverPlaceholder') : t('support.conversation.replyPlaceholder')}
          accessory={mode === 'note' ? undefined : <QuickReplies onPick={reply => setText(reply.replaceAll('{store}', storeName))} />}
          inField={
            mode === 'note' ? undefined : (
              <AIEnrichButton
                placement="in-field"
                anchorClassName="absolute end-2 bottom-1.5"
                fieldLabel="Support chat reply"
                value={text}
                onChange={setText}
                scope="customers:write"
                write={!!lastCustomer}
                context={`Live support chat reply from ${storeName} to a customer; short and friendly.${lastCustomer ? ` The customer wrote: "${lastCustomer.slice(0, 600)}"` : ''}`}
              />
            )
          }
        />
      )}
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-surface-secondary">
      {header}
      {banner}
      <MessageList
        messages={chat.messages}
        hasMore={chat.hasMore}
        loadOlder={chat.loadOlder}
        ready={!chat.loading}
        conversationKey={sessionId}
        isMine={isMine}
        labelFor={labelFor}
        showTicks={showTicks}
        onRetry={chat.retry}
        orderHref={orderHref}
        empty={chat.loading ? <MessagesLoading /> : <p className="pt-8 text-center text-xs text-foreground-muted">{t('support.noMessages')}</p>}
        footer={typingLabel ? <TypingIndicator label={typingLabel} /> : null}
      />
      {composerNode}
      {drive.node}
    </div>
  )
}
