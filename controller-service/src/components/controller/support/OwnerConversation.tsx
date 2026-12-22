'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { ArrowLeft, ChevronDown, Paperclip, PanelRight, Sparkles } from 'lucide-react'
import AIEnrichButton, { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import { Badge } from '@/components/admin/kit/core'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { FormButton, TextArea } from '@/components/admin/kit/form'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import { JumpToLatest, OlderHistory } from '@/components/chat/OlderHistory'
import { useOlderHistory } from '@/components/chat/useOlderHistory'
import { historyParams, prependOlder, type HistoryPage } from '@/lib/shared/chat-history'
import {
  MAX_BODY,
  SUPPORT_STATUSES,
  type CannedReply,
  type ConversationDetailResponse,
  type OwnerConversation as Conversation,
  type OwnerMessage,
  type SendMessageResponse,
  type SupportStatus,
  type TenantOption,
} from '@controller/lib/owner-support/types'
import TenantSearch from './TenantSearch'
import Popover from '@/components/ui/Popover'
import { channelText, statusText, type Translate } from './text'

const BASE = '/api/admin/ecom/support'
const POLL_MS = 10_000
/** Assignee choices: controller users (controller_users.id). TODO(controller_users): load them once that branch merges. */
export const PLATFORM_MEMBERS: { id: string; name: string }[] = []

const JSON_HDR = { 'content-type': 'application/json' }
const CLOCK: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit', hour12: true }
async function errorOf(t: Translate, r: Response) {
  const d = await r.json().catch(() => null)
  return d?.error || t('support.requestFailed', { status: r.status })
}

type Mode = 'message' | 'note'

const isTmp = (m: OwnerMessage) => m.id.startsWith('tmp-')
const byTime = (a: OwnerMessage, b: OwnerMessage) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** A poll's newest page into what is held: replaced by id (status changes), new ones added, a send in flight kept last. */
function mergeThread(held: OwnerMessage[], page: OwnerMessage[]): OwnerMessage[] {
  const ids = new Set(page.map(m => m.id))
  const kept = held.filter(m => !ids.has(m.id))
  return [...[...kept.filter(m => !isTmp(m)), ...page].sort(byTime), ...kept.filter(isTmp)]
}

export default function OwnerConversation({
  conversationId,
  me,
  meName,
  onChange,
  onClose,
  infoOpen = false,
  onToggleInfo,
}: {
  conversationId: string
  me: string | null
  meName: string | null
  onChange: (c: Conversation) => void
  onClose: () => void
  infoOpen?: boolean
  onToggleInfo?: () => void
}) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const f = createFormatters(useLocale())
  const [conv, setConv] = useState<Conversation | null>(null)
  const [messages, setMessages] = useState<OwnerMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [mode, setMode] = useState<Mode>('message')
  const [aiDrafted, setAiDrafted] = useState(false)
  const [sending, setSending] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const [composeError, setComposeError] = useState<string | null>(null)
  const [metaError, setMetaError] = useState<string | null>(null)
  const [retryError, setRetryError] = useState<Record<string, string>>({})
  const [assignOpen, setAssignOpen] = useState(false)
  const [cannedOpen, setCannedOpen] = useState(false)
  const assignBtn = useRef<HTMLButtonElement>(null)
  const composeBox = useRef<HTMLDivElement>(null)
  const [canned, setCanned] = useState<CannedReply[] | null>(null)
  const [cannedQ, setCannedQ] = useState('')
  const threadRef = useRef<HTMLDivElement>(null)
  const held = useRef(messages)
  held.current = messages
  const busy = useRef(false)
  const tmp = useRef(0)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const load = useCallback(async () => {
    if (busy.current) return
    const r = await fetch(`${BASE}/conversations/${conversationId}?${historyParams(null)}`).catch(() => null)
    if (busy.current) return
    if (!r?.ok) {
      setLoadError(r ? await errorOf(t, r) : t('support.conversation.loadError'))
      return
    }
    const d = (await r.json()) as ConversationDetailResponse & Partial<HistoryPage<OwnerMessage>>
    setLoadError(null)
    setConv(d.conversation)
    // The newest page: a poll that reaches what is held keeps the older pages already loaded; a gap starts over.
    const joins = d.messages.some(m => held.current.some(x => x.id === m.id))
    setMessages(prev => (joins ? mergeThread(prev, d.messages) : d.messages))
    if (!joins) setHasMore(!!d.hasMore)
    onChangeRef.current(d.conversation)
  }, [conversationId, t])

  const loadOlder = useCallback(async () => {
    const first = held.current.find(m => !isTmp(m))
    if (!first) return false
    const r = await fetch(`${BASE}/conversations/${conversationId}/messages?${historyParams(first.id)}`)
    if (!r.ok) throw new Error(await errorOf(t, r))
    const d = (await r.json()) as HistoryPage<OwnerMessage>
    setMessages(prev => prependOlder(prev, d.messages, m => m.id))
    setHasMore(d.hasMore)
    return d.messages.length > 0
  }, [conversationId, t])

  useEffect(() => {
    void load()
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') void load()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [load])

  const history = useOlderHistory({ scrollRef: threadRef, firstKey: messages[0]?.id ?? null, hasMore, loadOlder, enabled: !!conv, resetKey: conversationId })
  // New messages follow you only at the bottom (your own send always); older pages keep your place.
  const newest = messages.at(-1)
  useLayoutEffect(() => {
    if (threadRef.current && (history.atBottom || (newest && isTmp(newest)))) history.toBottom()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest?.id, !!conv])

  const patch = async (body: Record<string, unknown>) => {
    setMetaError(null)
    const r = await fetch(`${BASE}/conversations/${conversationId}`, { method: 'PATCH', headers: JSON_HDR, body: JSON.stringify(body) }).catch(() => null)
    if (!r?.ok) {
      setMetaError(r ? await errorOf(t, r) : t('support.conversation.saveError'))
      return
    }
    const { conversation } = (await r.json()) as { conversation: Conversation }
    setConv(conversation)
    onChange(conversation)
  }

  const edit = (v: string) => {
    setText(v)
    if (!v) setAiDrafted(false)
  }

  const send = async () => {
    const body = text.trim()
    if (!body || sending || !conv) return
    const kind = mode
    const id = `tmp-${++tmp.current}`
    const optimistic: OwnerMessage = {
      id,
      conversationId,
      sender: 'admin',
      kind,
      channel: conv.channel,
      body,
      authorId: me,
      authorName: meName,
      status: kind === 'note' ? 'internal' : 'sending',
      error: null,
      aiDrafted,
      attachments: [],
      createdAt: new Date().toISOString(),
    }
    const wasAi = aiDrafted
    setSending(true)
    busy.current = true
    setComposeError(null)
    setMessages(prev => [...prev, optimistic])
    setText('')
    setAiDrafted(false)
    const r = await fetch(`${BASE}/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers: JSON_HDR,
      body: JSON.stringify({ body, kind, ...(wasAi ? { aiDrafted: true } : {}) }),
    }).catch(() => null)
    busy.current = false
    setSending(false)
    if (!r?.ok) {
      setMessages(prev => prev.filter(m => m.id !== id))
      setText(body)
      setAiDrafted(wasAi)
      setComposeError(r ? await errorOf(t, r) : t('support.conversation.sendError'))
      return
    }
    const d = (await r.json()) as SendMessageResponse
    setMessages(prev => prev.map(m => (m.id === id ? d.message : m)))
    setConv(d.conversation)
    onChange(d.conversation)
  }

  const retry = async (m: OwnerMessage) => {
    setRetryError(p => ({ ...p, [m.id]: '' }))
    setMessages(prev => prev.map(x => (x.id === m.id ? { ...x, status: 'sending', error: null } : x)))
    const r = await fetch(`${BASE}/conversations/${conversationId}/messages/${m.id}/retry`, { method: 'POST' }).catch(() => null)
    if (!r?.ok) {
      const why = r ? t('support.conversation.retryFailed', { reason: await errorOf(t, r) }) : t('support.conversation.retryOffline')
      setMessages(prev => prev.map(x => (x.id === m.id ? m : x)))
      setRetryError(p => ({ ...p, [m.id]: why }))
      return
    }
    const d = (await r.json()) as SendMessageResponse
    setMessages(prev => prev.map(x => (x.id === m.id ? d.message : x)))
    setConv(d.conversation)
    onChange(d.conversation)
  }

  const draft = async () => {
    setDrafting(true)
    setComposeError(null)
    const r = await fetch(`${BASE}/conversations/${conversationId}/draft`, { method: 'POST' }).catch(() => null)
    setDrafting(false)
    if (!r?.ok) {
      setComposeError(r ? await errorOf(t, r) : t('support.conversation.draftError'))
      return
    }
    const d = (await r.json()) as { text: string }
    setMode('message')
    setText(d.text)
    setAiDrafted(!!d.text)
  }

  const toggleCanned = async () => {
    const open = !cannedOpen
    setCannedOpen(open)
    if (open && !canned) {
      const r = await fetch(`${BASE}/canned`).catch(() => null)
      setCanned(r?.ok ? ((await r.json()).replies ?? []) : [])
    }
  }
  const insert = (c: CannedReply) => {
    setText(prev => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n${c.body}` : c.body))
    setCannedOpen(false)
    setCannedQ('')
  }

  const linkTenant = (store: TenantOption) => void patch({ tenantId: store.id })

  if (!conv) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col">
        <div className="border-b border-border-default bg-surface-elevated p-2 lg:hidden">
          <button type="button" onClick={onClose} className="inline-flex h-9 max-md:h-11 items-center gap-1 whitespace-nowrap px-2 text-xs text-foreground-muted">
            <ArrowLeft className="w-4 h-4" /> {t('support.inboxBack')}
          </button>
        </div>
        <p className={`m-auto p-6 text-sm ${loadError ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`} role={loadError ? 'alert' : undefined}>
          {loadError ?? tc('status.loading')}
        </p>
      </div>
    )
  }

  const name = conv.ownerName || conv.contactName || conv.contactPhone || conv.contactEmail || t('support.unknownContact')
  const assignee = conv.assigneeId ? (conv.assigneeId === me ? t('support.you') : conv.assigneeName ?? t('support.teammate')) : t('support.unassigned')
  const members = PLATFORM_MEMBERS.filter(m => m.id !== me)
  const channelLine =
    conv.channel === 'whatsapp'
      ? conv.waWindowOpen
        ? t('support.conversation.waOpen')
        : t('support.conversation.waClosed')
      : conv.channel === 'email'
        ? t('support.conversation.emailLine')
        : t('support.conversation.chatLine')
  const contactLine = [conv.tenantId ? conv.tenantName ?? conv.tenantSlug ?? conv.tenantId : null, conv.contactPhone, conv.contactEmail ?? conv.ownerEmail, channelText(t, conv.channel)].filter(Boolean).join(' · ')
  const shownCanned = (canned ?? []).filter(c => c.title.toLowerCase().includes(cannedQ.trim().toLowerCase()))

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-surface-secondary">
      <header className="shrink-0 space-y-2 border-b border-border-default bg-surface-elevated px-2 py-2 sm:px-3">
        <div className="flex items-center gap-x-2">
          <button type="button" onClick={onClose} aria-label={t('support.conversation.backToInbox')} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary lg:hidden">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <button type="button" onClick={onToggleInfo} aria-pressed={infoOpen} aria-label={t('support.storeInfo')} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-0.5 text-left hover:bg-surface-secondary">
            <WaAvatar name={name} colorKey={conv.ownerId ?? conv.id} size="sm" className="!h-9 !w-9" />
            <span className="min-w-0">
              <span title={name} className="block truncate text-sm font-semibold text-foreground">{name}</span>
              <span title={contactLine} className="block truncate text-[11px] text-foreground-muted">
                {contactLine}
              </span>
            </span>
          </button>
          {onToggleInfo && (
            <button
              type="button"
              onClick={onToggleInfo}
              aria-pressed={infoOpen}
              aria-label={infoOpen ? t('support.conversation.hideStoreInfo') : t('support.conversation.showStoreInfo')}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary"
            >
              <PanelRight className="h-4 w-4" />
            </button>
          )}
        </div>
        {!conv.tenantId && (
          <div className="max-w-sm">
            <p className="mb-1 text-[11px] text-foreground-muted">{t('support.conversation.notLinked')}</p>
            <TenantSearch onPick={linkTenant} placeholder={t('support.conversation.linkPlaceholder')} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<SupportStatus>
            ariaLabel={t('support.conversation.status')}
            value={conv.status}
            onChange={s => void patch({ status: s })}
            options={SUPPORT_STATUSES.map(s => ({ value: s, label: statusText(t, s) }))}
          />
          <div className="relative min-w-0 max-w-full">
            <button
              ref={assignBtn}
              type="button"
              aria-haspopup="menu"
              aria-expanded={assignOpen}
              onClick={() => setAssignOpen(o => !o)}
              className="h-control inline-flex min-w-0 max-w-full items-center gap-1 whitespace-nowrap rounded-lg border border-border-default bg-surface-elevated px-2.5 text-xs text-foreground-secondary hover:text-foreground"
            >
              <span className="truncate" title={assignee}>{t.rich('support.conversation.assignee', { name: assignee, b: chunks => <span className="font-medium text-foreground">{chunks}</span> })}</span> <ChevronDown className="w-3 h-3 shrink-0" />
            </button>
            <Popover as="ul" open={assignOpen} anchor={assignBtn} placement="bottom-start" onDismiss={() => setAssignOpen(false)} role="menu" className="w-max min-w-40 max-w-[16rem] break-words rounded-lg border border-border-default bg-surface-elevated shadow-lg py-1">
                {me && (
                  <li role="none">
                    <button type="button" role="menuitem" onClick={() => { setAssignOpen(false); void patch({ assigneeId: me }) }} className="w-full text-left px-3 py-1.5 text-xs hover:bg-surface-secondary">
                      {t('support.conversation.assignToMe')}
                    </button>
                  </li>
                )}
                {members.map(m => (
                  <li key={m.id} role="none">
                    <button type="button" role="menuitem" onClick={() => { setAssignOpen(false); void patch({ assigneeId: m.id }) }} className="w-full text-left px-3 py-1.5 text-xs hover:bg-surface-secondary">
                      {m.name}
                    </button>
                  </li>
                ))}
                <li role="none">
                  <button type="button" role="menuitem" onClick={() => { setAssignOpen(false); void patch({ assigneeId: null }) }} className="w-full text-left px-3 py-1.5 text-xs hover:bg-surface-secondary">
                    {t('support.unassigned')}
                  </button>
                </li>
            </Popover>
          </div>
        </div>
        {metaError && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {metaError}
          </p>
        )}
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={threadRef} aria-label={t('support.conversation.messages')} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2 py-3 sm:px-4">
        <OlderHistory {...history} hasMore={hasMore} />
        {messages.length === 0 && <p className="py-8 text-center text-xs text-foreground-muted">{t('support.conversation.empty')}</p>}
        {messages.map(m => {
          if (m.sender === 'system') {
            return (
              <p key={m.id} data-history-key={m.id} className="break-words text-center text-[11px] text-foreground-muted">
                {m.body}
              </p>
            )
          }
          const note = m.kind === 'note'
          const mine = m.sender === 'admin'
          const bubble = note
            ? 'bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 text-foreground rounded-br-md'
            : mine
              ? 'bg-primary-100 dark:bg-primary-900/40 text-foreground rounded-br-md'
              : 'bg-surface-elevated border border-border-default text-foreground rounded-bl-md'
          return (
            <div key={m.id} data-history-key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] min-w-0 rounded-2xl px-3 py-1.5 text-sm ${bubble}`}>
                {note && <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('support.conversation.internalNote')}</p>}
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                {m.attachments.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {m.attachments.map((a, i) => (
                      <li key={i} className="flex items-center gap-1 text-xs text-foreground-muted">
                        <Paperclip className="w-3 h-3 shrink-0" /> <span className="min-w-0 break-all">{a.name ?? t('support.conversation.attachment')}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-foreground-muted">
                  {mine && <span>{m.authorId && m.authorId === me ? t('support.you') : m.authorName ?? t('support.conversation.team')}</span>}
                  <span title={m.createdAt}>{f.date(m.createdAt, CLOCK)}</span>
                  {m.aiDrafted && <Badge tone="blue">{t('support.conversation.aiDraft')}</Badge>}
                  {mine && !note && m.status === 'sending' && <span>{t('support.conversation.sending')}</span>}
                  {mine && !note && m.status === 'sent' && <span>{t('support.conversation.sent')}</span>}
                </p>
                {mine && !note && m.status === 'failed' && (
                  <div role="alert" className="mt-1.5 break-words rounded-lg border border-red-500/30 bg-red-500/5 px-2 py-1.5 text-xs text-red-600 dark:text-red-400">
                    <p className="font-medium">{t('support.conversation.couldNotSend')}</p>
                    {m.error && <p>{m.error}</p>}
                    {retryError[m.id] && <p>{retryError[m.id]}</p>}
                    <button type="button" onClick={() => retry(m)} className="mt-1 control-xs max-md:h-11 max-md:px-3 border border-red-500/40 hover:bg-red-500/10">
                      {t('support.conversation.retry')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <JumpToLatest show={!history.atBottom} onClick={() => history.toBottom(true)} />
      </div>

      <footer className="shrink-0 space-y-2 border-t border-border-default bg-surface-elevated p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl<Mode>
            ariaLabel={t('support.conversation.messageType')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'message', label: t('support.conversation.reply') },
              { value: 'note', label: t('support.conversation.internalNote') },
            ]}
          />
          <p className="min-w-0 break-words text-[11px] text-foreground-muted">{mode === 'note' ? t('support.conversation.notesOnly') : channelLine}</p>
        </div>
        <div ref={composeBox} className="relative">
          <Popover open={cannedOpen} anchor={composeBox} placement="top-start" sameWidth className="max-w-sm rounded-lg border border-border-default bg-surface-elevated shadow-lg">
              <input
                autoFocus
                value={cannedQ}
                onChange={e => setCannedQ(e.target.value)}
                onKeyDown={e => e.key === 'Escape' && setCannedOpen(false)}
                aria-label={t('support.conversation.filterCanned')}
                placeholder={t('support.conversation.filterCanned')}
                className="w-full h-9 px-3 rounded-t-lg border-b border-border-default bg-surface text-sm text-foreground placeholder:text-foreground-muted focus:outline-none"
              />
              <ul className="max-h-56 overflow-y-auto">
                {canned === null && <li className="px-3 py-2 text-xs text-foreground-muted">{tc('status.loading')}</li>}
                {canned !== null && shownCanned.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">{t('support.conversation.noCanned')}</li>}
                {shownCanned.map(c => (
                  <li key={c.id}>
                    <button type="button" onClick={() => insert(c)} className="w-full break-words text-left px-3 py-2 text-sm text-foreground hover:bg-surface-secondary">
                      {c.title}
                    </button>
                  </li>
                ))}
              </ul>
          </Popover>
          <AIEnrichButton
            fieldLabel={mode === 'note' ? t('support.conversation.internalNote') : t('support.conversation.reply')}
            value={text}
            onChange={edit}
            scope="settings:write"
            endpoint={controllerEnrichEndpoint('support')}
            format="plain"
            multiline
            write
            maxLength={MAX_BODY}
            context={`${mode === 'note' ? 'An internal note on' : 'A reply from the Jeffi Stores support team to a store owner in'} a support conversation on the ${conv?.channel ?? 'chat'} channel.${conv?.subject ? ` Subject: ${conv.subject}.` : ''} Last message from the owner: ${[...messages].reverse().find(m => m.sender === 'owner')?.body.slice(0, 600) ?? '(none)'}`}
          >
          <TextArea
            aria-label={mode === 'note' ? t('support.conversation.internalNote') : t('support.conversation.reply')}
            value={text}
            maxLength={MAX_BODY}
            rows={3}
            placeholder={mode === 'note' ? t('support.conversation.writeNote') : t('support.conversation.writeReply')}
            onChange={e => edit(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                void send()
              }
            }}
          />
          </AIEnrichButton>
        </div>
        {composeError && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {composeError}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <FormButton type="button" variant="secondary" className="whitespace-nowrap" pending={drafting} pendingLabel={t('support.conversation.drafting')} onClick={draft}>
            <Sparkles className="w-3.5 h-3.5 mr-1" /> {t('support.conversation.aiDraft')}
          </FormButton>
          <FormButton type="button" variant="secondary" className="whitespace-nowrap" aria-expanded={cannedOpen} onClick={toggleCanned}>
            {t('support.cannedReplies')}
          </FormButton>
          {text.length > MAX_BODY - 400 && (
            <span className={`text-[11px] tabular-nums ${text.length >= MAX_BODY ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>
              {text.length}/{MAX_BODY}
            </span>
          )}
          <FormButton type="button" className="ml-auto whitespace-nowrap" pending={sending} pendingLabel={t('support.conversation.sending')} disabled={!text.trim()} onClick={send}>
            {mode === 'note' ? t('support.conversation.addNote') : t('support.conversation.send')}
          </FormButton>
        </div>
      </footer>
    </div>
  )
}
