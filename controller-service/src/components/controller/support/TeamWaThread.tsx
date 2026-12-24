'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ArrowLeft, ChevronDown, Hand, PanelRight, Paperclip, Undo2 } from 'lucide-react'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { FormButton, TextArea } from '@/components/admin/kit/form'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import Popover from '@/components/ui/Popover'
import { JumpToLatest, OlderHistory } from '@/components/chat/OlderHistory'
import { useOlderHistory } from '@/components/chat/useOlderHistory'
import { historyParams, prependOlder, type HistoryPage } from '@/lib/shared/chat-history'
import { CONTROLLER_ROLES, type ControllerRole } from '@/lib/controller-auth/roles'
import TeamWaMessageRow from './TeamWaMessageRow'
import { TEAM_WA_BASE, TEAM_WA_STATUSES, teamWaName, type TeamWaContactPane, type TeamWaConversation, type TeamWaMessage, type TeamWaStatus } from '@controller/lib/team-whatsapp/types'

const POLL_MS = 10_000
const MAX_BODY = 4000
const JSON_HDR = { 'content-type': 'application/json' }

type Mode = 'text' | 'note'
type Member = { id: string; name: string; role: string }
type Translate = ReturnType<typeof useTranslations>

// i18n-keys: controller.console.teamWa.block.*
// i18n-keys: controller.console.teamWa.status.*

async function errorOf(t: Translate, r: Response) {
  const d = await r.json().catch(() => null)
  return d?.error || t('support.requestFailed', { status: r.status })
}

const isTmp = (m: TeamWaMessage) => m.id.startsWith('tmp-')
const byTime = (a: TeamWaMessage, b: TeamWaMessage) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** A poll's newest page into what is held: replaced by id, new ones added, a send in flight kept last. */
function mergeThread(held: TeamWaMessage[], page: TeamWaMessage[]): TeamWaMessage[] {
  const ids = new Set(page.map(m => m.id))
  const kept = held.filter(m => !ids.has(m.id))
  return [...[...kept.filter(m => !isTmp(m)), ...page].sort(byTime), ...kept.filter(isTmp)]
}

/** One Team WhatsApp chat: messages (lazy history), status, assignment to a team or member, replies and notes. */
export default function TeamWaThread({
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
  onChange: (c: TeamWaConversation, contact?: TeamWaContactPane | null) => void
  onClose: () => void
  infoOpen?: boolean
  onToggleInfo?: () => void
}) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [conv, setConv] = useState<TeamWaConversation | null>(null)
  const [messages, setMessages] = useState<TeamWaMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [mode, setMode] = useState<Mode>('text')
  const [sending, setSending] = useState(false)
  const [composeError, setComposeError] = useState<string | null>(null)
  const [metaError, setMetaError] = useState<string | null>(null)
  const [assignOpen, setAssignOpen] = useState(false)
  const [members, setMembers] = useState<Member[] | null>(null)
  const assignBtn = useRef<HTMLButtonElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const threadRef = useRef<HTMLDivElement>(null)
  const held = useRef(messages)
  held.current = messages
  const busy = useRef(false)
  const tmp = useRef(0)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const load = useCallback(async () => {
    if (busy.current) return
    const [cr, mr] = await Promise.all([
      fetch(`${TEAM_WA_BASE}/conversations/${conversationId}`).catch(() => null),
      fetch(`${TEAM_WA_BASE}/conversations/${conversationId}/messages?${historyParams(null)}`).catch(() => null),
    ])
    if (busy.current) return
    if (!cr?.ok || !mr?.ok) {
      const bad = !cr?.ok ? cr : mr
      setLoadError(bad ? await errorOf(t, bad) : t('teamWa.thread.loadError'))
      return
    }
    const d = (await cr.json()) as { conversation: TeamWaConversation; contact: TeamWaContactPane | null }
    const page = (await mr.json()) as HistoryPage<TeamWaMessage>
    setLoadError(null)
    setConv(d.conversation)
    const joins = page.messages.some(m => held.current.some(x => x.id === m.id))
    setMessages(prev => (joins ? mergeThread(prev, page.messages) : page.messages))
    if (!joins) setHasMore(page.hasMore)
    onChangeRef.current(d.conversation, d.contact)
    // Open means read.
    if (d.conversation.unread > 0) void fetch(`${TEAM_WA_BASE}/conversations/${conversationId}`, { method: 'PATCH', headers: JSON_HDR, body: JSON.stringify({ read: true }) }).catch(() => null)
  }, [conversationId, t])

  const loadOlder = useCallback(async () => {
    const first = held.current.find(m => !isTmp(m))
    if (!first) return false
    const r = await fetch(`${TEAM_WA_BASE}/conversations/${conversationId}/messages?${historyParams(first.id)}`)
    if (!r.ok) throw new Error(await errorOf(t, r))
    const d = (await r.json()) as HistoryPage<TeamWaMessage>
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
  const newest = messages.at(-1)
  useLayoutEffect(() => {
    if (threadRef.current && (history.atBottom || (newest && isTmp(newest)))) history.toBottom()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest?.id, !!conv])

  const patch = async (body: Record<string, unknown>) => {
    setMetaError(null)
    const r = await fetch(`${TEAM_WA_BASE}/conversations/${conversationId}`, { method: 'PATCH', headers: JSON_HDR, body: JSON.stringify(body) }).catch(() => null)
    if (!r?.ok) {
      setMetaError(r ? await errorOf(t, r) : t('teamWa.thread.saveError'))
      return
    }
    const { conversation } = (await r.json()) as { conversation: TeamWaConversation }
    setConv(conversation)
    onChange(conversation)
  }

  const toggleAssign = async () => {
    const open = !assignOpen
    setAssignOpen(open)
    if (open && !members) {
      const r = await fetch(`${TEAM_WA_BASE}/members`).catch(() => null)
      setMembers(r?.ok ? (((await r.json()) as { members?: Member[] }).members ?? []) : [])
    }
  }
  const assign = (body: { assigneeRole?: ControllerRole | null; assigneeId?: string | null }) => {
    setAssignOpen(false)
    void patch(body)
  }

  const optimistic = (kind: TeamWaMessage['kind'], body: string): TeamWaMessage => ({
    id: `tmp-${++tmp.current}`,
    conversationId,
    direction: 'out',
    kind,
    body,
    templateSlug: null,
    media: null,
    status: kind === 'note' ? null : 'queued',
    error: null,
    authorId: me,
    authorName: meName,
    sender: 'team',
    workflowId: null,
    workflowName: null,
    runId: null,
    runHref: null,
    call: null,
    createdAt: new Date().toISOString(),
  })

  const settle = async (id: string, r: Response | null, restore: () => void) => {
    busy.current = false
    setSending(false)
    if (!r?.ok) {
      setMessages(prev => prev.filter(m => m.id !== id))
      restore()
      setComposeError(r ? await errorOf(t, r) : t('teamWa.thread.sendError'))
      return
    }
    const d = (await r.json()) as { message: TeamWaMessage }
    setMessages(prev => prev.map(m => (m.id === id ? d.message : m)))
    void load()
  }

  const send = async () => {
    const body = text.trim()
    if (!body || sending || !conv) return
    const kind = mode
    const temp = optimistic(kind, body)
    setSending(true)
    busy.current = true
    setComposeError(null)
    setMessages(prev => [...prev, temp])
    setText('')
    const r = await fetch(`${TEAM_WA_BASE}/conversations/${conversationId}/messages`, { method: 'POST', headers: JSON_HDR, body: JSON.stringify({ kind, body }) }).catch(() => null)
    await settle(temp.id, r, () => setText(body))
  }

  const attach = async (file: File | undefined) => {
    if (!file || sending || !conv) return
    const caption = text.trim()
    const temp = { ...optimistic('media', caption), media: { kind: 'document' as const, mime: file.type || null, name: file.name, size: file.size, url: null } }
    setSending(true)
    busy.current = true
    setComposeError(null)
    setMessages(prev => [...prev, temp])
    setText('')
    const form = new FormData()
    form.set('file', file)
    if (caption) form.set('caption', caption)
    const r = await fetch(`${TEAM_WA_BASE}/conversations/${conversationId}/media`, { method: 'POST', body: form }).catch(() => null)
    if (fileInput.current) fileInput.current.value = ''
    await settle(temp.id, r, () => setText(caption))
  }

  if (!conv) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col">
        <div className="border-b border-border-default bg-surface-elevated p-2 lg:hidden">
          <button type="button" onClick={onClose} className="inline-flex h-9 max-md:h-11 items-center gap-1 whitespace-nowrap px-2 text-xs text-foreground-muted">
            <ArrowLeft className="h-4 w-4" /> {t('support.inboxBack')}
          </button>
        </div>
        <p className={`m-auto p-6 text-sm ${loadError ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`} role={loadError ? 'alert' : undefined}>
          {loadError ?? tc('status.loading')}
        </p>
      </div>
    )
  }

  const name = teamWaName(conv)
  const assignee = conv.assigneeId
    ? conv.assigneeId === me
      ? t('support.you')
      : conv.assigneeName ?? t('support.teammate')
    : conv.assigneeRole
      ? t('teamWa.thread.teamName', { team: t(`roles.${conv.assigneeRole}`) })
      : t('support.unassigned')
  const blocked = conv.block !== null
  const canSend = mode === 'note' || !blocked
  const canAttach = mode === 'text' && !blocked && conv.waWindowOpen
  const subline = [conv.businessName && conv.businessName !== name ? conv.businessName : null, conv.phone].filter(Boolean).join(' · ')
  const takenBy = conv.takenOverBy ? (conv.takenOverBy === me ? t('support.you') : conv.takenOverByName ?? t('support.teammate')) : null

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-surface-secondary">
      <header className="shrink-0 space-y-2 border-b border-border-default bg-surface-elevated px-2 py-2 sm:px-3">
        <div className="flex items-center gap-x-2">
          <button type="button" onClick={onClose} aria-label={t('support.conversation.backToInbox')} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary lg:hidden">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <button type="button" onClick={onToggleInfo} aria-pressed={infoOpen} aria-label={t('teamWa.thread.contactInfo')} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-0.5 text-left hover:bg-surface-secondary">
            <WaAvatar name={name} colorKey={conv.contactId ?? conv.id} size="sm" className="!h-9 !w-9" />
            <span className="min-w-0">
              <span title={name} className="block truncate text-sm font-semibold text-foreground">{name}</span>
              <span title={subline} className="block truncate text-[11px] text-foreground-muted">{subline}</span>
            </span>
          </button>
          {onToggleInfo && (
            <button
              type="button"
              onClick={onToggleInfo}
              aria-pressed={infoOpen}
              aria-label={infoOpen ? t('teamWa.thread.hideContact') : t('teamWa.thread.showContact')}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary"
            >
              <PanelRight className="h-4 w-4" />
            </button>
          )}
        </div>
        {conv.handoffReason && <p className="break-words text-[11px] text-foreground-muted">{t('teamWa.thread.handoff', { reason: conv.handoffReason })}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<TeamWaStatus>
            ariaLabel={t('teamWa.thread.status')}
            value={conv.status}
            onChange={s => void patch({ status: s })}
            options={TEAM_WA_STATUSES.map(s => ({ value: s, label: t(`teamWa.status.${s}`) }))}
          />
          <div className="relative min-w-0 max-w-full">
            <button
              ref={assignBtn}
              type="button"
              aria-haspopup="menu"
              aria-expanded={assignOpen}
              onClick={() => void toggleAssign()}
              className="h-control inline-flex min-w-0 max-w-full items-center gap-1 whitespace-nowrap rounded-lg border border-border-default bg-surface-elevated px-2.5 text-xs text-foreground-secondary hover:text-foreground"
            >
              <span className="truncate" title={assignee}>{t.rich('support.conversation.assignee', { name: assignee, b: chunks => <span className="font-medium text-foreground">{chunks}</span> })}</span> <ChevronDown className="h-3 w-3 shrink-0" />
            </button>
            <Popover as="ul" open={assignOpen} anchor={assignBtn} placement="bottom-start" onDismiss={() => setAssignOpen(false)} role="menu" className="max-h-80 w-max min-w-44 max-w-[18rem] overflow-y-auto break-words rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
              {me && (
                <li role="none">
                  <button type="button" role="menuitem" onClick={() => assign({ assigneeId: me })} className="w-full px-3 py-1.5 text-left text-xs hover:bg-surface-secondary">
                    {t('support.conversation.assignToMe')}
                  </button>
                </li>
              )}
              <li role="presentation" className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('teamWa.thread.teams')}</li>
              {CONTROLLER_ROLES.map(role => (
                <li key={role} role="none">
                  <button type="button" role="menuitem" aria-checked={conv.assigneeRole === role && !conv.assigneeId} onClick={() => assign({ assigneeRole: role, assigneeId: null })} className="w-full px-3 py-1.5 text-left text-xs hover:bg-surface-secondary">
                    {t(`roles.${role}`)}
                  </button>
                </li>
              ))}
              <li role="presentation" className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('teamWa.thread.members')}</li>
              {members === null && <li className="px-3 py-1.5 text-xs text-foreground-muted">{tc('status.loading')}</li>}
              {members?.filter(m => m.id !== me).map(m => (
                <li key={m.id} role="none">
                  <button type="button" role="menuitem" onClick={() => assign({ assigneeId: m.id })} className="w-full px-3 py-1.5 text-left text-xs hover:bg-surface-secondary">
                    {m.name}
                  </button>
                </li>
              ))}
              <li role="none">
                <button type="button" role="menuitem" onClick={() => assign({ assigneeRole: null, assigneeId: null })} className="w-full px-3 py-1.5 text-left text-xs hover:bg-surface-secondary">
                  {t('support.unassigned')}
                </button>
              </li>
            </Popover>
          </div>
        </div>
        <div className={`flex flex-wrap items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs ${conv.takenOverAt ? 'bg-primary-500/10 text-foreground-secondary' : 'bg-surface-secondary text-foreground-muted'}`}>
          <span className="min-w-0 flex-1 break-words">
            {conv.takenOverAt ? (takenBy ? t('teamWa.thread.takenOverBy', { name: takenBy }) : t('teamWa.thread.takenOver')) : t('teamWa.thread.withWorkflow')}
          </span>
          {conv.takenOverAt ? (
            <FormButton type="button" variant="secondary" className="whitespace-nowrap" onClick={() => void patch({ takeover: false })}>
              <Undo2 className="mr-1 h-3.5 w-3.5" /> {t('teamWa.thread.handBack')}
            </FormButton>
          ) : (
            <FormButton type="button" variant="secondary" className="whitespace-nowrap" onClick={() => void patch({ takeover: true })}>
              <Hand className="mr-1 h-3.5 w-3.5" /> {t('teamWa.thread.takeOver')}
            </FormButton>
          )}
        </div>
        {metaError && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {metaError}
          </p>
        )}
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={threadRef} aria-label={t('teamWa.thread.messages')} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2 py-3 sm:px-4">
          <OlderHistory {...history} hasMore={hasMore} />
          {messages.length === 0 && <p className="py-8 text-center text-xs text-foreground-muted">{t('teamWa.thread.empty')}</p>}
          {messages.map(m => (
            <TeamWaMessageRow key={m.id} m={m} me={me} />
          ))}
        </div>
        <JumpToLatest show={!history.atBottom} onClick={() => history.toBottom(true)} />
      </div>

      <footer className="shrink-0 space-y-2 border-t border-border-default bg-surface-elevated p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-3">
        {blocked && (
          <div role="status" className="break-words rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300">
            {t(`teamWa.block.${conv.block}`)}
            {conv.block === 'no_number' && (
              <Link href="/providers/numbers#team" className="ml-1 font-medium text-primary-600 hover:underline dark:text-primary-400">
                {t('teamWa.inbox.bindNumber')}
              </Link>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl<Mode>
            ariaLabel={t('support.conversation.messageType')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'text', label: t('support.conversation.reply') },
              { value: 'note', label: t('support.conversation.internalNote') },
            ]}
          />
          <p className="min-w-0 break-words text-[11px] text-foreground-muted">
            {mode === 'note' ? t('support.conversation.notesOnly') : conv.waWindowOpen ? t('teamWa.thread.windowOpen') : t('teamWa.thread.windowClosed')}
          </p>
        </div>
        <TextArea
          aria-label={mode === 'note' ? t('support.conversation.internalNote') : t('support.conversation.reply')}
          value={text}
          maxLength={MAX_BODY}
          rows={3}
          placeholder={mode === 'note' ? t('support.conversation.writeNote') : t('teamWa.thread.writeReply')}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              void send()
            }
          }}
        />
        {composeError && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {composeError}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileInput} type="file" className="hidden" aria-hidden tabIndex={-1} onChange={e => void attach(e.target.files?.[0])} />
          <FormButton type="button" variant="secondary" className="whitespace-nowrap" disabled={!canAttach || sending} title={canAttach ? undefined : t('teamWa.thread.attachClosed')} onClick={() => fileInput.current?.click()}>
            <Paperclip className="mr-1 h-3.5 w-3.5" /> {t('teamWa.thread.attach')}
          </FormButton>
          <FormButton type="button" className="ml-auto whitespace-nowrap" pending={sending} pendingLabel={t('support.conversation.sending')} disabled={!text.trim() || !canSend} onClick={send}>
            {mode === 'note' ? t('support.conversation.addNote') : t('support.conversation.send')}
          </FormButton>
        </div>
      </footer>
    </div>
  )
}
