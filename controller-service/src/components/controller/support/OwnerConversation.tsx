'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronDown, Paperclip, PanelRight, Sparkles } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { FormButton, TextArea } from '@/components/admin/kit/form'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import { timeLabel } from '@/components/chat/format'
import {
  CHANNEL_LABEL,
  MAX_BODY,
  STATUS_LABEL,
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

const BASE = '/api/admin/ecom/support'
const POLL_MS = 10_000
/** Assignee choices: controller users (controller_users.id). TODO(controller_users): load them once that branch merges. */
export const PLATFORM_MEMBERS: { id: string; name: string }[] = []

const JSON_HDR = { 'content-type': 'application/json' }
async function errorOf(r: Response) {
  const d = await r.json().catch(() => null)
  return d?.error || `Request failed (${r.status})`
}

type Mode = 'message' | 'note'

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
  const [conv, setConv] = useState<Conversation | null>(null)
  const [messages, setMessages] = useState<OwnerMessage[]>([])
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
  const [canned, setCanned] = useState<CannedReply[] | null>(null)
  const [cannedQ, setCannedQ] = useState('')
  const threadRef = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  const tmp = useRef(0)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const load = useCallback(async () => {
    if (busy.current) return
    const r = await fetch(`${BASE}/conversations/${conversationId}`).catch(() => null)
    if (busy.current) return
    if (!r?.ok) {
      setLoadError(r ? await errorOf(r) : 'Could not load this conversation.')
      return
    }
    const d = (await r.json()) as ConversationDetailResponse
    setLoadError(null)
    setConv(d.conversation)
    setMessages(d.messages)
    onChangeRef.current(d.conversation)
  }, [conversationId])

  useEffect(() => {
    void load()
    const t = setInterval(() => {
      if (document.visibilityState !== 'hidden') void load()
    }, POLL_MS)
    return () => clearInterval(t)
  }, [load])

  useEffect(() => {
    const el = threadRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length])

  const patch = async (body: Record<string, unknown>) => {
    setMetaError(null)
    const r = await fetch(`${BASE}/conversations/${conversationId}`, { method: 'PATCH', headers: JSON_HDR, body: JSON.stringify(body) }).catch(() => null)
    if (!r?.ok) {
      setMetaError(r ? await errorOf(r) : 'Could not save the change.')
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
      setComposeError(r ? await errorOf(r) : 'Could not send. Check your connection.')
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
      const why = r ? `Retry failed: ${await errorOf(r)}` : 'Retry failed. Check your connection.'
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
      setComposeError(r ? await errorOf(r) : 'Could not draft a reply.')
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

  const linkTenant = (t: TenantOption) => void patch({ tenantId: t.id })

  if (!conv) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col">
        <div className="border-b border-border-default bg-surface-elevated p-2 lg:hidden">
          <button type="button" onClick={onClose} className="inline-flex h-9 items-center gap-1 whitespace-nowrap px-2 text-xs text-foreground-muted">
            <ArrowLeft className="w-4 h-4" /> Inbox
          </button>
        </div>
        <p className={`m-auto p-6 text-sm ${loadError ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`} role={loadError ? 'alert' : undefined}>
          {loadError ?? 'Loading...'}
        </p>
      </div>
    )
  }

  const name = conv.ownerName || conv.contactName || conv.contactPhone || conv.contactEmail || 'Unknown contact'
  const assignee = conv.assigneeId ? (conv.assigneeId === me ? 'You' : conv.assigneeName ?? 'Teammate') : 'Unassigned'
  const members = PLATFORM_MEMBERS.filter(m => m.id !== me)
  const channelLine =
    conv.channel === 'whatsapp'
      ? conv.waWindowOpen
        ? 'Replies go out by WhatsApp'
        : "Outside WhatsApp's 24-hour window: the reply goes out as the approved support template"
      : conv.channel === 'email'
        ? 'Replies go out by email'
        : 'Replies go out in the Help chat'
  const contactLine = [conv.tenantId ? conv.tenantName ?? conv.tenantSlug ?? conv.tenantId : null, conv.contactPhone, conv.contactEmail ?? conv.ownerEmail, CHANNEL_LABEL[conv.channel]].filter(Boolean).join(' · ')
  const shownCanned = (canned ?? []).filter(c => c.title.toLowerCase().includes(cannedQ.trim().toLowerCase()))

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-surface-secondary">
      <header className="shrink-0 space-y-2 border-b border-border-default bg-surface-elevated px-2 py-2 sm:px-3">
        <div className="flex items-center gap-x-2">
          <button type="button" onClick={onClose} aria-label="Back to inbox" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary lg:hidden">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <button type="button" onClick={onToggleInfo} aria-pressed={infoOpen} aria-label="Store info" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-0.5 text-left hover:bg-surface-secondary">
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
              aria-label={infoOpen ? 'Hide store info' : 'Show store info'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary"
            >
              <PanelRight className="h-4 w-4" />
            </button>
          )}
        </div>
        {!conv.tenantId && (
          <div className="max-w-sm">
            <p className="mb-1 text-[11px] text-foreground-muted">Not linked to a store. Link one:</p>
            <TenantSearch onPick={linkTenant} placeholder="Link to a store" />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<SupportStatus>
            ariaLabel="Status"
            value={conv.status}
            onChange={s => void patch({ status: s })}
            options={SUPPORT_STATUSES.map(s => ({ value: s, label: STATUS_LABEL[s] }))}
          />
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={assignOpen}
              onClick={() => setAssignOpen(o => !o)}
              className="h-control inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-border-default bg-surface-elevated px-2.5 text-xs text-foreground-secondary hover:text-foreground"
            >
              Assignee: <span className="font-medium text-foreground">{assignee}</span> <ChevronDown className="w-3 h-3" />
            </button>
            {assignOpen && (
              <ul role="menu" className="absolute z-20 left-0 mt-1 min-w-40 rounded-lg border border-border-default bg-surface-elevated shadow-lg py-1">
                {me && (
                  <li role="none">
                    <button type="button" role="menuitem" onClick={() => { setAssignOpen(false); void patch({ assigneeId: me }) }} className="w-full text-left px-3 py-1.5 text-xs hover:bg-surface-secondary">
                      Assign to me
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
                    Unassigned
                  </button>
                </li>
              </ul>
            )}
          </div>
        </div>
        {metaError && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {metaError}
          </p>
        )}
      </header>

      <div ref={threadRef} aria-label="Messages" className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2 py-3 sm:px-4">
        {messages.length === 0 && <p className="py-8 text-center text-xs text-foreground-muted">No messages yet.</p>}
        {messages.map(m => {
          if (m.sender === 'system') {
            return (
              <p key={m.id} className="text-center text-[11px] text-foreground-muted">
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
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] min-w-0 rounded-2xl px-3 py-1.5 text-sm ${bubble}`}>
                {note && <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">Internal note</p>}
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                {m.attachments.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {m.attachments.map((a, i) => (
                      <li key={i} className="flex items-center gap-1 text-xs text-foreground-muted">
                        <Paperclip className="w-3 h-3" /> {a.name ?? 'Attachment'}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-foreground-muted">
                  {mine && <span>{m.authorId && m.authorId === me ? 'You' : m.authorName ?? 'Team'}</span>}
                  <span title={m.createdAt}>{timeLabel(m.createdAt)}</span>
                  {m.aiDrafted && <Badge tone="blue">AI draft</Badge>}
                  {mine && !note && m.status === 'sending' && <span>Sending...</span>}
                  {mine && !note && m.status === 'sent' && <span>Sent</span>}
                </p>
                {mine && !note && m.status === 'failed' && (
                  <div role="alert" className="mt-1.5 rounded-lg border border-red-500/30 bg-red-500/5 px-2 py-1.5 text-xs text-red-600 dark:text-red-400">
                    <p className="font-medium">Couldn&apos;t send</p>
                    {m.error && <p>{m.error}</p>}
                    {retryError[m.id] && <p>{retryError[m.id]}</p>}
                    <button type="button" onClick={() => retry(m)} className="mt-1 control-xs border border-red-500/40 hover:bg-red-500/10">
                      Retry
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <footer className="shrink-0 space-y-2 border-t border-border-default bg-surface-elevated p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl<Mode>
            ariaLabel="Message type"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'message', label: 'Reply' },
              { value: 'note', label: 'Internal note' },
            ]}
          />
          <p className="text-[11px] text-foreground-muted">{mode === 'note' ? 'Only the team sees notes.' : channelLine}</p>
        </div>
        <div className="relative">
          {cannedOpen && (
            <div className="absolute bottom-full mb-1 left-0 z-20 w-full max-w-sm rounded-lg border border-border-default bg-surface-elevated shadow-lg">
              <input
                autoFocus
                value={cannedQ}
                onChange={e => setCannedQ(e.target.value)}
                onKeyDown={e => e.key === 'Escape' && setCannedOpen(false)}
                aria-label="Filter canned replies"
                placeholder="Filter canned replies"
                className="w-full h-9 px-3 rounded-t-lg border-b border-border-default bg-surface text-sm text-foreground placeholder:text-foreground-muted focus:outline-none"
              />
              <ul className="max-h-56 overflow-y-auto">
                {canned === null && <li className="px-3 py-2 text-xs text-foreground-muted">Loading...</li>}
                {canned !== null && shownCanned.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">No canned replies.</li>}
                {shownCanned.map(c => (
                  <li key={c.id}>
                    <button type="button" onClick={() => insert(c)} className="w-full text-left px-3 py-2 text-sm text-foreground hover:bg-surface-secondary">
                      {c.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <TextArea
            aria-label={mode === 'note' ? 'Internal note' : 'Reply'}
            value={text}
            maxLength={MAX_BODY}
            rows={3}
            placeholder={mode === 'note' ? 'Write an internal note' : 'Write a reply'}
            onChange={e => edit(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                void send()
              }
            }}
          />
        </div>
        {composeError && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {composeError}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <FormButton type="button" variant="secondary" className="whitespace-nowrap" pending={drafting} pendingLabel="Drafting..." onClick={draft}>
            <Sparkles className="w-3.5 h-3.5 mr-1" /> AI draft
          </FormButton>
          <FormButton type="button" variant="secondary" className="whitespace-nowrap" aria-expanded={cannedOpen} onClick={toggleCanned}>
            Canned replies
          </FormButton>
          {text.length > MAX_BODY - 400 && (
            <span className={`text-[11px] tabular-nums ${text.length >= MAX_BODY ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>
              {text.length}/{MAX_BODY}
            </span>
          )}
          <FormButton type="button" className="ml-auto whitespace-nowrap" pending={sending} pendingLabel="Sending..." disabled={!text.trim()} onClick={send}>
            {mode === 'note' ? 'Add note' : 'Send'}
          </FormButton>
        </div>
      </footer>
    </div>
  )
}
