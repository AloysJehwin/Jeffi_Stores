'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Bot, Globe, Mail, MessageSquareText, PanelRight, Smartphone, Sparkles, Undo2, UserRoundCheck, X } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useToast } from '@/contexts/ToastContext'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { driveToAttachment } from '@/components/admin/drive/api'
import { useDrivePicker } from '@/components/admin/drive/DrivePicker'
import ChatShell from '@/components/chat/ChatShell'
import Composer, { type ComposerHandle, type ReadyAttachment } from '@/components/chat/Composer'
import LanguagePicker from '@/components/chat/LanguagePicker'
import MessageList from '@/components/chat/MessageList'
import PresenceBadge from '@/components/chat/PresenceBadge'
import TypingIndicator from '@/components/chat/TypingIndicator'
import { useSupportChat } from '@/components/chat/useSupportChat'
import { waChatHref } from '@/lib/whatsapp/scope'
import { languageLabel, type SupportChannel, type SupportEvent, type SupportMessage, type SupportSession } from '@/lib/support/types'
import type { SupportNote } from '@/lib/support/inbox-types'
import AssignMenu from './AssignMenu'
import { useOpsApi } from './ops-api'
import { ConversationLoading, MessagesLoading } from './SupportInboxLoading'
import SupportOpsPanel from './SupportOpsPanel'
import TemplatePicker from './TemplatePicker'
import { windowInfo } from './window'

const QUICK_REPLIES = [
  { category: 'Greeting', replies: ['Hello! Thank you for reaching out to {store} support. How can I help you today?', "Hi! I'm here to help. Let me look into this for you right away."] },
  {
    category: 'Order',
    replies: [
      'Could you share your order number so I can check the details?',
      'Your order is confirmed and being processed. You will get a shipping update shortly.',
      'Your order has shipped. It should reach you within 3–7 business days.',
      'I have escalated this to our fulfilment team. You will hear back within 24 hours.',
    ],
  },
  {
    category: 'Payment',
    replies: [
      'Your payment has been received and your order is confirmed.',
      'I can see a payment discrepancy. Our finance team will resolve it within 2 business days.',
      'Refunds are processed within 5–7 business days to the original payment method.',
    ],
  },
  { category: 'Closing', replies: ['Is there anything else I can help you with?', 'Thank you for contacting {store} support. Have a great day!'] },
]

export const CHANNEL_ICON: Record<SupportChannel, typeof Globe> = { web: Globe, app: Smartphone, whatsapp: MessageSquareText, email: Mail }
export const CHANNEL_LABEL: Record<SupportChannel, string> = { web: 'Website', app: 'App', whatsapp: 'WhatsApp', email: 'Email' }

function QuickReplies({ onPick }: { onPick: (t: string) => void }) {
  const [open, setOpen] = useState(false)
  const [cat, setCat] = useState(QUICK_REPLIES[0].category)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [open])
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        title="Quick replies"
        aria-label="Quick replies"
        className="h-10 w-10 rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary"
      >
        <MessageSquareText className="w-5 h-5" />
      </button>
      {open && (
        <div className="absolute bottom-12 left-0 z-20 w-[min(22rem,80vw)] rounded-xl border border-border-default bg-surface-elevated shadow-xl overflow-hidden">
          <div className="flex gap-1 overflow-x-auto px-2 pt-2">
            {QUICK_REPLIES.map(q => (
              <button
                key={q.category}
                type="button"
                onClick={() => setCat(q.category)}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-medium ${cat === q.category ? 'bg-primary-500 text-white' : 'bg-surface-secondary text-foreground-secondary'}`}
              >
                {q.category}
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
                className="w-full text-left text-xs text-foreground-secondary hover:text-foreground hover:bg-surface-secondary rounded-lg px-2.5 py-2"
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

type Listener = (e: SupportEvent) => void

function useMediaQuery(query: string) {
  const [match, setMatch] = useState(false)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setMatch(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

/** The 24-hour window as a chip that ticks. */
export function WindowChip({ expiresAt }: { expiresAt: string | null }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  const w = windowInfo(expiresAt, now)
  return (
    <span
      title="WhatsApp lets you write freely for 24 hours after the customer's last message; after that only approved templates"
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${w.open ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'bg-surface-secondary text-foreground-muted'}`}
    >
      {w.label}
    </span>
  )
}

function ModeSwitch({ mode, onChange }: { mode: 'reply' | 'note'; onChange: (m: 'reply' | 'note') => void }) {
  return (
    <div className="flex items-center gap-2 border-t border-border-default bg-surface px-3 pt-2">
      <div role="tablist" aria-label="Message type" className="inline-flex rounded-lg bg-surface-secondary p-0.5 text-xs font-medium">
        {(['reply', 'note'] as const).map(m => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => onChange(m)}
            className={`px-3 h-6 rounded-md ${mode === m ? (m === 'note' ? 'bg-amber-500 text-white' : 'bg-surface-elevated text-foreground shadow-sm') : 'text-foreground-muted hover:text-foreground'}`}
          >
            {m === 'reply' ? 'Reply' : 'Note'}
          </button>
        ))}
      </div>
      {mode === 'note' && <span className="text-[11px] text-amber-700 dark:text-amber-400">Only your team sees notes</span>}
    </div>
  )
}

interface Props {
  sessionId: string
  /** The inbox keeps its row in step with what this pane learns. */
  onSession?: (s: SupportSession) => void
  onClose?: () => void
  /** Hide the customer link (already on the customer's page). */
  inCustomerPage?: boolean
  onPickFromDrive?: () => Promise<ReadyAttachment[] | null>
  /** Show the customer & operations panel (default: on in the inbox, off on the customer's own page). */
  ops?: boolean
}

/** One support conversation for an agent: the chat, who's handling it, and what they can do. */
export default function SupportConversation({ sessionId, onSession, onClose, inCustomerPage, onPickFromDrive, ops }: Props) {
  const { api } = useOpsApi()
  const listeners = useRef(new Set<Listener>())
  const subscribe = useCallback((fn: Listener) => {
    listeners.current.add(fn)
    return () => {
      listeners.current.delete(fn)
    }
  }, [])
  const emit = useCallback((e: SupportEvent) => listeners.current.forEach(l => l(e)), [])
  const chat = useSupportChat({ sessionId, role: 'admin', onEvent: emit })
  const s = chat.session
  const canWrite = useCanWrite('customers')
  const canDrive = useHasScope('drive:read')
  const drive = useDrivePicker()
  const pickFromDrive = useCallback(async () => (await drive.pick({ title: 'Attach from Drive' }))?.map(driveToAttachment) ?? null, [drive.pick])
  const storeName = useStoreConfig().identity.name
  const { showToast } = useToast()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const composer = useRef<ComposerHandle>(null)
  const [mode, setMode] = useState<'reply' | 'note'>('reply')
  const [legacyReply, setLegacyReply] = useState(false)
  const [opsOpen, setOpsOpen] = useState(true)
  const [tab, setTab] = useState<'chat' | 'customer'>('chat')
  const [now, setNow] = useState(() => Date.now())
  const isXl = useMediaQuery('(min-width: 1280px)')
  const showOps = ops ?? !inCustomerPage
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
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
      if (!r.ok) throw new Error(d?.error || 'Could not do that')
      if (d.session) chat.setSession(() => d.session)
      if (what === 'close') chat.setSession(x => (x ? { ...x, status: 'closed' } : x))
      if (what === 'join') composer.current?.focus()
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not do that', 'error')
    } finally {
      setBusy(null)
    }
  }

  const sendNote = async (body: string) => {
    const r = await api(`sessions/${sessionId}/notes`, 'POST', { body })
    if (r.ok && r.data.note) emit({ kind: 'note', sessionId, note: r.data.note as SupportNote })
    else {
      showToast(r.error ?? 'Could not save the note', 'error')
      setText(body)
    }
  }

  const sendTemplate = async (slug: string, variables: Record<string, string>) => {
    const r = await api(`sessions/${sessionId}/template`, 'POST', { slug, variables })
    if (!r.ok) {
      showToast(r.error ?? 'Could not send the template', 'error')
      return false
    }
    showToast('Template sent', 'success')
    chat.reload()
    return true
  }

  const upload = useCallback(
    (file: File, onProgress: (pct: number) => void) => chat.upload(file, onProgress),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chat.upload]
  )

  const isMine = useCallback((m: SupportMessage) => m.sender !== 'customer' && m.sender !== 'system', [])
  const labelFor = useCallback((m: SupportMessage) => (m.sender === 'customer' ? null : m.origin === 'phone' ? 'WhatsApp app' : m.origin === 'auto' ? 'Assistant · auto' : m.senderName === 'You' ? null : m.senderName), [])
  const showTicks = useCallback((m: SupportMessage) => m.sender !== 'customer' && m.sender !== 'system', [])
  const orderHref = useCallback((id: string) => ap(`/admin/orders/${id}`), [])

  if (chat.error && !s) return <div className="h-full flex items-center justify-center text-sm text-foreground-muted p-6 text-center">{chat.error}</div>
  if (!s) return <ConversationLoading />

  const closed = s.status === 'closed'
  const mineToHandle = s.handler === 'human' && s.assignedAdminId === chat.me
  const someoneElse = s.handler === 'human' && s.assignedAdminId && s.assignedAdminId !== chat.me
  const ChannelIcon = CHANNEL_ICON[s.channel]
  const waClosed = s.channel === 'whatsapp' && s.waWindowExpiresAt && new Date(s.waWindowExpiresAt).getTime() < Date.now()
  const win = windowInfo(s.waWindowExpiresAt, now)
  const isWa = s.channel === 'whatsapp'
  const templateMode = isWa && !closed && canWrite && !win.open && mode === 'reply' && !(s.waProvider !== 'meta' && legacyReply)
  const lastCustomer = [...chat.messages].reverse().find(m => m.sender === 'customer')?.text ?? ''
  const typingLabel = chat.typing ? (chat.typing.who === 'ai' ? 'Assistant is replying' : chat.typing.who === 'customer' ? `${s.customer.name} is typing` : null) : null

  const header = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 sm:px-4 py-2.5 border-b border-border-default bg-surface-elevated">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 min-w-0">
          {inCustomerPage || !s.customer.id ? (
            <p className="font-semibold text-sm text-foreground truncate">{s.customer.name}</p>
          ) : (
            <a href={ap(`/admin/customers/${s.customer.id}/view`)} className="font-semibold text-sm text-foreground truncate hover:underline">
              {s.customer.name}
            </a>
          )}
          <span title={CHANNEL_LABEL[s.channel]} className="text-foreground-muted">
            <ChannelIcon className="w-3.5 h-3.5" />
          </span>
          {s.ticket && <span className="text-[11px] text-foreground-muted font-mono">{s.ticket}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
          {s.channel === 'whatsapp' ? (
            <span className="text-[11px] text-foreground-muted">{s.customer.phone ?? 'WhatsApp'}</span>
          ) : (
            <PresenceBadge lastSeenAt={s.customerLastSeenAt} />
          )}
          <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${s.handler === 'ai' ? 'text-violet-600 dark:text-violet-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
            {s.handler === 'ai' ? <Bot className="w-3.5 h-3.5" /> : <UserRoundCheck className="w-3.5 h-3.5" />}
            {closed ? 'Closed' : s.handler === 'ai' ? 'Assistant is handling' : mineToHandle ? 'You are handling' : s.adminName ? `${s.adminName} is handling` : 'Waiting for an agent'}
          </span>
          {isWa && <WindowChip expiresAt={s.waWindowExpiresAt} />}
          {isWa && s.waProvider === 'meta' && <span title="Replies go out from your own WhatsApp Business number" className="inline-flex items-center rounded-full bg-primary-50 dark:bg-primary-900/20 px-2 py-0.5 text-[11px] font-medium text-primary-700 dark:text-primary-300">Your number</span>}
          {s.customerLang && s.customerLang !== chat.lang && <span className="text-[11px] text-foreground-muted">Customer writes in {languageLabel(s.customerLang)}</span>}
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <LanguagePicker value={chat.lang} onChange={chat.setLanguage} title="Your chat language" />
        {!closed && <AssignMenu session={s} me={chat.me} canWrite={canWrite} onAssigned={ns => chat.setSession(() => ns)} />}
        {!closed && canWrite && !mineToHandle && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => act('join')}
            className="h-8 px-3 rounded-lg bg-primary-500 hover:bg-primary-600 text-white text-xs font-semibold disabled:opacity-60 inline-flex items-center gap-1"
          >
            <UserRoundCheck className="w-3.5 h-3.5" />
            {someoneElse ? 'Take over' : 'Join chat'}
          </button>
        )}
        {!closed && canWrite && s.handler === 'human' && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => act('handback')}
            title="Hand back to the assistant"
            aria-label="Hand back to the assistant"
            className="h-8 w-8 rounded-lg border border-border-default flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary disabled:opacity-60"
          >
            <Undo2 className="w-4 h-4" />
          </button>
        )}
        {!closed && canWrite && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => act('close')}
            className="h-8 px-2.5 rounded-lg border border-border-default text-xs font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-60"
          >
            Close chat
          </button>
        )}
        {showOps && isXl && (
          <button
            type="button"
            onClick={() => setOpsOpen(v => !v)}
            aria-pressed={opsOpen}
            title={opsOpen ? 'Hide customer panel' : 'Show customer panel'}
            aria-label={opsOpen ? 'Hide customer panel' : 'Show customer panel'}
            className={`h-8 w-8 rounded-lg border flex items-center justify-center ${opsOpen ? 'border-primary-300 bg-primary-50 text-primary-600 dark:border-primary-800 dark:bg-primary-900/20' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
          >
            <PanelRight className="w-4 h-4" />
          </button>
        )}
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close conversation" className="h-8 w-8 rounded-lg flex items-center justify-center text-foreground-muted hover:bg-surface-secondary lg:hidden">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  )

  const tabs =
    showOps && !isXl ? (
      <div role="tablist" aria-label="Conversation view" className="flex border-b border-border-default bg-surface-elevated px-3 gap-4 text-xs font-medium">
        {(['chat', 'customer'] as const).map(t => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`py-2 border-b-2 -mb-px ${tab === t ? 'border-primary-500 text-foreground' : 'border-transparent text-foreground-muted hover:text-foreground'}`}>
            {t === 'chat' ? 'Chat' : 'Customer'}
          </button>
        ))}
      </div>
    ) : null

  const banner = (
    <>
      {tabs}
      {s.handler === 'human' && !closed && (s.handoffSummary || s.handoffReason) && (
        <div className="px-4 py-2 border-b border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/15 text-xs text-amber-900 dark:text-amber-200">
          <p className="font-semibold flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5" />
            Handed over by the assistant{s.handoffReason ? `: ${s.handoffReason}` : ''}
          </p>
          {s.handoffSummary && <p className="mt-0.5 whitespace-pre-wrap">{s.handoffSummary}</p>}
        </div>
      )}
      {waClosed && !closed && s.waProvider !== 'meta' && !templateMode && (
        <div className="px-4 py-1.5 border-b border-border-default bg-surface-secondary text-[11px] text-foreground-muted">
          The customer last wrote over 24 hours ago, so WhatsApp only allows a template message. Your reply goes out as the support template with a link to the chat.
        </div>
      )}
    </>
  )

  // A chat on the store's own WhatsApp number lives on the WhatsApp page (the session GET's `movedTo`, derived here).
  const movedTo = s.channel === 'whatsapp' && s.waProvider === 'meta' ? waChatHref(s.id) : null
  const composerNode = movedTo ? (
    <div className="shrink-0 border-t border-border-default bg-surface-secondary px-4 py-3 text-center text-sm text-foreground-secondary">
      This chat is on your linked WhatsApp number now.{' '}
      <a href={ap(movedTo)} className="font-medium text-primary-600 hover:underline dark:text-primary-400">Open in WhatsApp</a>
    </div>
  ) : (
    <div className="shrink-0 [&>:last-child]:border-t-0">
      {!closed && canWrite && <ModeSwitch mode={mode} onChange={setMode} />}
      {templateMode ? (
        <>
          <TemplatePicker
            onSend={sendTemplate}
            customerName={s.customer.name}
            intro={s.waWindowExpiresAt ? 'The customer last wrote over 24 hours ago, so WhatsApp only allows an approved template. Pick one to start the conversation again.' : 'No message from this customer yet, so start with an approved template.'}
          />
          {s.waProvider !== 'meta' && (
            <button type="button" onClick={() => setLegacyReply(true)} className="block w-full border-t border-border-default bg-surface px-3 py-1.5 text-center text-[11px] text-foreground-muted hover:text-foreground">
              Write a reply instead (sent as the support template with a link to the chat)
            </button>
          )}
        </>
      ) : (
        <Composer
          ref={composer}
          text={text}
          setText={setText}
          onSend={(t, a) => (mode === 'note' ? sendNote(t) : chat.send(t, a))}
          upload={mode === 'note' ? undefined : upload}
          allowVoice={mode === 'reply'}
          note={mode === 'note'}
          onVoiceError={m => showToast(m, 'error')}
          onPickFromDrive={mode === 'note' ? undefined : onPickFromDrive ?? (canDrive ? pickFromDrive : undefined)}
          onTyping={mode === 'note' ? undefined : chat.notifyTyping}
          notice={closed ? 'This chat is closed.' : !canWrite ? 'You can read this chat but not reply.' : undefined}
          placeholder={mode === 'note' ? 'Only your team sees notes' : s.handler === 'ai' ? 'Reply to take over from the assistant…' : 'Type a reply'}
          accessory={mode === 'note' ? undefined : <QuickReplies onPick={t => setText(t.replaceAll('{store}', storeName))} />}
          inField={
            mode === 'note' ? undefined : (
              <AIEnrichButton
                placement="in-field"
                anchorClassName="absolute right-2 bottom-1.5"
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

  const panel = showOps ? <SupportOpsPanel sessionId={sessionId} session={s} subscribe={subscribe} className={isXl ? 'h-full' : 'flex-1'} /> : null
  const inTab = showOps && !isXl
  const chatPane = (
    <ChatShell header={header} banner={banner} composer={inTab && tab === 'customer' ? undefined : composerNode}>
      <div className={inTab && tab === 'customer' ? 'hidden' : 'contents'}>
        <MessageList
          messages={chat.messages}
          isMine={isMine}
          labelFor={labelFor}
          showTicks={showTicks}
          onRetry={chat.retry}
          orderHref={orderHref}
          empty={chat.loading ? <MessagesLoading /> : <p className="text-center text-xs text-foreground-muted pt-8">No messages yet</p>}
          footer={typingLabel ? <TypingIndicator label={typingLabel} /> : null}
        />
      </div>
      {inTab && tab === 'customer' && panel}
      {drive.node}
    </ChatShell>
  )

  if (!(showOps && isXl)) return chatPane
  return (
    <div className="flex h-full min-h-0 min-w-0">
      <div className="min-w-0 flex-1">{chatPane}</div>
      {opsOpen && <div className="hidden xl:block w-[22rem] shrink-0 border-l border-border-default min-h-0">{panel}</div>}
    </div>
  )
}
