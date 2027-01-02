'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import {
  CheckCircle,
  XCircle,
  Loader2,
  Paperclip,
  HardDrive,
  X,
  Send,
  Square,
  Copy,
  Check,
  RotateCcw,
  ChevronRight,
  Wrench,
  AlertTriangle,
  Users,
  Link2,
  Pencil,
  Trash2,
  Lock,
  MessageCircle,
} from 'lucide-react'
import AdminAgentMessage, { AdminAgentUserMessage, internalMessageLabel } from '../AdminAgentMessage'
import AdminAgentBlocks, { type UiBlock } from '../AdminAgentBlocks'
import Surface from './a2ui/Surface'
import { JumpToLatest, OlderHistory } from '@/components/chat/OlderHistory'
import { useOlderHistory } from '@/components/chat/useOlderHistory'
import ActionUpdateBubble from './ActionUpdateBubble'
import { isActionUpdate } from '@/lib/admin-agent/action-update'
import { card, surface } from '@/lib/admin-agent/a2ui/build'
import { confirmationSurface, splitProposalBlocks } from '@/lib/admin-agent/a2ui/confirmation'
import { pickerNode, type Data } from '@/lib/admin-agent/a2ui/from-blocks'
import { useConfirm, usePrompt } from '@/contexts/ConfirmContext'
import AutoGrowTextarea from '@/components/ui/AutoGrowTextarea'
import { useChatEnter } from '@/components/chat/useChatEnter'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { useDrivePicker } from '@/components/admin/drive/DrivePicker'
import { ACCEPTED_EXTENSIONS, MAX_ATTACHMENT_BYTES, splitAttachmentNotes } from '@/lib/admin-agent/file-types'
import { useToast } from '@/contexts/ToastContext'
import { ap } from '@/lib/shared/admin-path'
import { useAdminHost } from '@/contexts/AdminHostContext'
import type {
  AdminAgentChat, ChatTurn, ConversationListItem, Picker, ProposedAction, QueuedMessage, TimelineItem, ToolStep,
} from '@/hooks/useAdminAgentChat'

const ALL_ON = { attachments: true, drive: true, approvals: true }

// Chat transcript + composer (+ optional history list) shared by the bottom-right dock and the
// /admin/agent page; each keeps its own chrome.

interface Props {
  chat: AdminAgentChat
  variant: 'dock' | 'page' | 'home'
  showHistory: boolean
  onConversationPicked?: () => void
  /** The home composer's hint (default: the store one). */
  placeholder?: string
  /** Wraps the approve-all bar (the page gates it on agent:write, as each card does). */
  approveWrapper?: (node: ReactNode) => ReactNode
  empty: ReactNode
  /** Drawn between the transcript and the composer (Home's prompt cards). */
  aboveComposer?: ReactNode
  /** Home only: drawn above the transcript (the greeting) and under the composer (glance pills, shortcuts). */
  before?: ReactNode
  belowComposer?: ReactNode
}

/** A chat's display name: its title without attachment markers, or a control message's label. English without `t`. */
export function chatTitle(title: string | null | undefined, t?: (key: string, values?: Record<string, number>) => string): string {
  const label = internalMessageLabel(title, t)
  if (label) return label
  // A long title can cut its attachment note off half way.
  const { text, files } = splitAttachmentNotes((title ?? '').replace(/\s*\[attachment_id=[^\]]*$/, ''))
  return text || files[0] || (t ? t('agent.untitledChat') : 'Untitled chat')
}

export default function AgentChatPanel({ chat, variant, showHistory, onConversationPicked, placeholder, approveWrapper, empty, aboveComposer, before, belowComposer }: Props) {
  const t = useTranslations('admin.core')
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const { turns, loading } = chat
  const readOnly = chat.info.readOnly
  const history = useOlderHistory({ scrollRef, firstKey: turns[0]?.id ?? null, hasMore: !!chat.hasMore, loadOlder: chat.loadOlder, enabled: !!chat.conversationId, resetKey: chat.conversationId })

  // A new turn (sent, or another chat opened) goes to the bottom; a streaming one is followed only while there.
  // Older pages prepend without moving the last turn, so they leave the reader where they were.
  const lastTurn = turns.at(-1)
  const lastId = useRef<string | null>(null)
  useLayoutEffect(() => {
    const fresh = (lastTurn?.id ?? null) !== lastId.current
    lastId.current = lastTurn?.id ?? null
    if (fresh || history.atBottom) history.toBottom()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastTurn, loading])

  useEffect(() => {
    if (variant === 'home') return // no keyboard popping up on arrival
    const timer = setTimeout(() => inputRef.current?.focus(), 50)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const page = variant === 'page'
  const home = variant === 'home'
  const started = turns.length > 0

  return (
    // min-w-0: one long link or id would otherwise set the panel's width and push every line off a phone
    <div className="flex flex-1 min-h-0 min-w-0">
      {showHistory && (
        <aside
          className={`${page ? 'flex w-full md:w-56 lg:w-64 md:border-e' : 'flex w-full'} border-border-default bg-surface-secondary/50 flex-col shrink-0`}
        >
          <div className="px-3 py-2 border-b border-border-default flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{t('agent.yourChats')}</p>
            <button
              onClick={chat.loadConversations}
              disabled={chat.loadingHistory}
              className="text-[10px] text-foreground-muted hover:text-foreground max-md:-my-2 max-md:-me-2 max-md:px-2 max-md:py-2"
            >
              {chat.loadingHistory ? '...' : t('agent.chat.refresh')}
            </button>
          </div>
          <div className="overflow-y-auto flex-1 p-2 space-y-1">
            {chat.conversations.length === 0 && !chat.loadingHistory && (
              <p className="text-[11px] text-foreground-muted p-2">{t('agent.chat.noPast')}</p>
            )}
            {chat.conversations.map(c => (
              <HistoryItem key={c.id} item={c} chat={chat} page={page} onPicked={onConversationPicked} />
            ))}
          </div>
          <p className="px-3 py-2 border-t border-border-default text-[10px] text-foreground-muted">
            {t('agent.chat.privacy')}
          </p>
        </aside>
      )}

      <div
        className={`${showHistory ? (page ? 'hidden md:flex' : 'hidden') : 'flex'} flex-1 flex-col min-w-0 ${
          home ? `mx-auto w-full ${started ? 'max-w-3xl' : 'max-w-[44rem] md:justify-center'}` : ''
        }`}
      >
        {home && before}
        <div className={`relative flex min-h-0 flex-col ${home && !started ? 'h-0 flex-none' : 'flex-1'}`}>
          <div
            ref={scrollRef}
            data-chat-log=""
            className={
              home
                ? `min-h-0 ${started ? 'flex-1 overflow-y-auto px-4 py-3 space-y-3' : 'h-0 flex-none overflow-hidden'}`
                : `overflow-y-auto p-4 space-y-3 flex-1 min-h-0 ${page ? 'pb-[max(1rem,env(safe-area-inset-bottom))]' : ''}`
            }
          >
            {chat.conversationId && <OlderHistory {...history} hasMore={!!chat.hasMore} />}
            {turns.length === 0 && !loading && empty}
            {turns.map(turn => (
              <div key={turn.id} data-history-key={turn.id}>
                <TurnView turn={turn} chat={chat} approveWrapper={readOnly ? () => null : approveWrapper} />
              </div>
            ))}
          </div>
          <JumpToLatest show={started && !history.atBottom} onClick={() => history.toBottom(true)} />
        </div>
        {!readOnly && aboveComposer}
        {readOnly ? (
          <ReadOnlyBar chat={chat} page={page} />
        ) : home ? (
          <div
            data-tour="home.agent"
            className={`shrink-0 px-3 max-md:px-4 pt-1 md:order-1 md:px-0 md:pt-0 ${
              started ? 'pb-[max(1.25rem,env(safe-area-inset-bottom))] md:pb-8' : 'pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-0'
            }`}
          >
            <Composer chat={chat} inputRef={inputRef} page={false} hero={started ? 'compact' : 'full'} placeholder={placeholder} />
          </div>
        ) : (
          <Composer chat={chat} inputRef={inputRef} page={page} />
        )}
        {home && belowComposer}
      </div>
    </div>
  )
}

function HistoryItem({
  item: c,
  chat,
  page,
  onPicked,
}: {
  item: ConversationListItem
  chat: AdminAgentChat
  page: boolean
  onPicked?: () => void
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const locale = useLocale()
  const region = useStoreConfig().region
  const confirm = useConfirm()
  const prompt = usePrompt()
  const { showToast } = useToast()
  const host = useAdminHost()
  const title = chatTitle(c.title || c.preview, t)

  async function share() {
    if (c.shared) {
      if (await chat.patchConversation(c.id, { shared: false })) showToast(t('agent.chat.privateAgain'), 'success')
      return
    }
    if (!(await chat.patchConversation(c.id, { shared: true }))) return
    const url = `${window.location.origin}${ap(`/admin/agent?c=${c.id}`, host)}`
    try {
      await navigator.clipboard.writeText(url)
      showToast(t('agent.chat.sharedCopied'), 'success')
    } catch {
      showToast(t('agent.chat.sharedReadOnly'), 'success')
    }
  }

  async function rename() {
    const next = await prompt({ title: t('agent.chat.renameTitle'), message: t('agent.chat.renameMessage'), defaultValue: title, confirmLabel: tc('actions.save') })
    if (next?.trim()) await chat.patchConversation(c.id, { title: next.trim() })
  }

  async function remove() {
    const ok = await confirm({
      title: t('agent.chat.deleteTitle'),
      message: c.shared ? t('agent.chat.deleteSharedMessage', { title }) : t('agent.chat.deleteMessage', { title }),
      confirmLabel: tc('actions.delete'),
      variant: 'danger',
    })
    if (ok) await chat.deleteConversation(c.id)
  }

  const action = 'p-1 max-md:p-2 max-md:relative max-md:hit-44 rounded text-foreground-muted hover:text-foreground hover:bg-surface'
  return (
    <div
      className={`group/item relative rounded transition-colors ${
        c.id === chat.conversationId ? 'bg-accent-500/10 border border-accent-500/30' : 'hover:bg-surface-secondary'
      }`}
    >
      <button
        onClick={async () => {
          if (await chat.loadConversation(c.id)) onPicked?.()
        }}
        className={`w-full text-start px-2 [@media(hover:none)]:pe-20 max-md:!pe-24 ${page ? 'py-2.5 max-md:min-h-control md:py-1.5 text-sm md:text-xs' : 'py-1.5 max-md:min-h-control text-xs'}`}
      >
        <p title={title} className="font-medium text-foreground truncate">{title}</p>
        <p className="flex items-center gap-1 text-[10px] text-foreground-muted">
          {c.shared && <Users className="w-3 h-3 text-accent-500" aria-label={t('agent.chat.sharedBadge')} />}
          {c.channel === 'whatsapp' && <MessageCircle className="w-3 h-3 text-emerald-600" aria-label="WhatsApp" />}
          {formatDate(c.last_message_at, locale, { dateStyle: 'medium', timeStyle: 'short' }, region?.timeZone, region?.country)} · {t('agent.chat.messageCount', { count: c.message_count })}
        </p>
      </button>
      <div className="absolute end-1 top-1/2 -translate-y-1/2 flex items-center rounded bg-surface-elevated/95 shadow-sm opacity-0 pointer-events-none group-hover/item:opacity-100 group-hover/item:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:bg-transparent [@media(hover:none)]:shadow-none transition-opacity">
        <button onClick={share} className={action} aria-label={c.shared ? t('agent.chat.stopSharing') : t('agent.chat.share')} title={c.shared ? t('agent.chat.stopSharing') : t('agent.chat.share')}>
          <Link2 className={`w-3.5 h-3.5 ${c.shared ? 'text-accent-500' : ''}`} />
        </button>
        <button onClick={rename} className={action} aria-label={t('agent.chat.rename')} title={t('agent.chat.rename')}>
          <Pencil className="w-3.5 h-3.5" />
        </button>
        <button onClick={remove} className={action} aria-label={tc('actions.delete')} title={tc('actions.delete')}>
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
}

/** In place of the composer on another admin's shared chat. */
function ReadOnlyBar({ chat, page }: { chat: AdminAgentChat; page: boolean }) {
  const t = useTranslations('admin.core')
  const { ownerName, title } = chat.info
  return (
    <div
      className={`border-t border-border-default ${page ? 'p-3 pb-[max(0.5rem,env(safe-area-inset-bottom))]' : 'p-2'} flex flex-wrap items-center gap-2 text-xs shrink-0`}
    >
      <Lock className="w-3.5 h-3.5 text-foreground-muted shrink-0" />
      <span className="flex-1 min-w-0 text-foreground-muted">
        {t('agent.sharedBy', { name: ownerName || t('agent.anotherAdmin') })}
      </span>
      <button
        onClick={() => {
          chat.reset()
          chat.setInput(t('agent.chat.followUp', { title: chatTitle(title, t) }))
        }}
        className="px-2.5 py-1.5 max-md:min-h-control rounded-lg bg-accent-500 hover:bg-accent-600 text-white font-semibold"
      >
        {t('agent.chat.continueNew')}
      </button>
    </div>
  )
}

function TurnView({
  turn,
  chat,
  approveWrapper,
}: {
  turn: ChatTurn
  chat: AdminAgentChat
  approveWrapper?: (node: ReactNode) => ReactNode
}) {
  const t = useTranslations('admin.core')
  const { rest: blocks, byAction } = useMemo(
    () => splitProposalBlocks<UiBlock, ProposedAction>(turn.uiBlocks, turn.proposedActions),
    [turn.uiBlocks, turn.proposedActions]
  )

  if (turn.role === 'user') {
    if (isActionUpdate(turn.content)) return <ActionUpdateBubble text={turn.content} />
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] min-w-0 rounded-lg px-3 py-2 text-sm bg-accent-500 text-white [overflow-wrap:anywhere]">
          <AdminAgentUserMessage text={turn.content} />
        </div>
      </div>
    )
  }

  // While streaming, hide a <ui_blocks> payload the model is still writing.
  const text = turn.streaming ? turn.content.replace(/<ui_blocks>[\s\S]*?(<\/ui_blocks>|$)/g, '') : turn.content
  const waiting = turn.streaming && !text && !turn.timeline?.length
  // A surface's answer is only taken when the chat can send it now.
  const busy = chat.loading || !!chat.info.readOnly
  // Cards (documents, resolvers, proposals) get the full width on a narrow panel.
  const rich = !!(turn.uiBlocks?.length || turn.proposedActions?.length)

  return (
    <div className="group">
      <div className={`${rich ? 'max-w-full sm:max-w-[85%]' : 'max-w-[85%]'} min-w-0 rounded-lg px-3 py-2 text-sm bg-surface-secondary text-foreground [overflow-wrap:anywhere]`}>
        {turn.timeline && turn.timeline.length > 0 && (
          <ToolTimeline items={turn.timeline} live={!!turn.streaming} />
        )}
        {waiting && (
          <p className="flex items-center gap-2 text-foreground-muted">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> {t('agent.thinking')}
          </p>
        )}
        {text && (
          <div className={turn.timeline?.length ? 'mt-2' : ''}>
            <AdminAgentMessage text={text} cursor={turn.streaming} />
          </div>
        )}
        {!text && turn.streaming && !!turn.timeline?.length && (
          <span className="inline-block w-1.5 h-4 mt-1 bg-foreground-muted animate-pulse align-middle" aria-hidden="true" />
        )}
        {blocks.length > 0 && (
          <div className={text ? 'mt-3' : 'mt-1'}>
            <AdminAgentBlocks
              blocks={blocks}
              pickerResolved={turn.pickerResolved}
              onPickOption={(kind, option) => {
                if (busy) return false
                chat.pick(turn.id, kind, option)
              }}
              onSendMessage={msg => {
                if (busy) return false
                chat.setTurns(prev => prev.map(t => (t.id !== turn.id ? t : { ...t, pickerResolved: true })))
                chat.sendMessage(msg)
              }}
            />
          </div>
        )}
        {turn.error && (
          <div className="mt-2 flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/5 px-2 py-1.5 text-xs text-red-600 dark:text-red-400">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span className="flex-1 [overflow-wrap:anywhere]">{turn.error}</span>
            {turn.retryText && (
              <button
                onClick={() => chat.retry(turn.id)}
                disabled={chat.loading}
                className="flex items-center gap-1 font-semibold hover:underline disabled:opacity-50 shrink-0 max-md:-my-2 max-md:py-2"
              >
                <RotateCcw className="w-3 h-3" /> {t('agent.retry')}
              </button>
            )}
          </div>
        )}
        {turn.pickers && turn.pickers.length > 0 && !turn.pickerResolved && (
          <div className="mt-3 space-y-2">
            {turn.pickers.map((picker, pi) => (
              <PickerCard
                key={pi}
                id={`pick_${pi}`}
                picker={picker}
                onPick={option => {
                  if (busy) return false
                  chat.pick(turn.id, picker.choice_kind, option)
                }}
              />
            ))}
          </div>
        )}
        {(chat.features ?? ALL_ON).approvals && turn.proposedActions && turn.proposedActions.length > 0 && (
          <div className={`${text || blocks.length ? 'mt-3' : 'mt-1'} space-y-2`}>
            <BatchBar turn={turn} chat={chat} approveWrapper={approveWrapper} />
            {turn.proposedActions.map(action => (
              <ConfirmationCard key={action.id} turnId={turn.id} action={action} blocks={byAction[action.id]} chat={chat} />
            ))}
          </div>
        )}
      </div>
      {!turn.streaming && (turn.content || turn.model) && <TurnMeta turn={turn} />}
    </div>
  )
}

/** A choice the agent asked for while running a tool. */
function PickerCard({
  id,
  picker,
  onPick,
}: {
  id: string
  picker: Picker
  onPick: (option: { id: string; label: string }) => boolean | void
}) {
  const messages = useMemo(() => {
    const data: Data = {}
    const root = card(pickerNode(picker, data), { tone: 'info' })
    return surface({ kind: 'pick', id, origin: 'server', root, data })
  }, [id, picker])
  return <Surface messages={messages} onIntent={intent => (intent.type === 'pick' ? onPick({ id: intent.id, label: intent.label }) : false)} />
}

/** One proposed change as a confirmation surface, the only surface that can approve or reject it. */
function ConfirmationCard({
  turnId,
  action,
  blocks,
  chat,
}: {
  turnId: string
  action: ProposedAction
  blocks?: UiBlock[]
  chat: AdminAgentChat
}) {
  const canWrite = useCanWrite('agent:write')
  const canDecide = canWrite && !chat.info.readOnly
  const messages = useMemo(() => confirmationSurface(action, { canDecide, blocks }), [action, canDecide, blocks])
  return (
    <div className="max-w-2xl">
      <Surface
        messages={messages}
        decides={action.id}
        onIntent={intent => {
          if (intent.type !== 'decide' || !canDecide) return false
          chat.decideAction(turnId, action.id, intent.decision)
        }}
      />
    </div>
  )
}

/** Approve or reject every change still waiting in a turn (e.g. one per row of a list). */
function BatchBar({
  turn,
  chat,
  approveWrapper,
}: {
  turn: ChatTurn
  chat: AdminAgentChat
  approveWrapper?: (node: ReactNode) => ReactNode
}) {
  const t = useTranslations('admin.core')
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null)
  const pending = turn.proposedActions?.filter(a => a.status === 'proposed').length ?? 0
  if (pending < 2 && !busy) return null
  const run = async (d: 'approve' | 'reject') => {
    setBusy(d)
    await chat.decideAll(turn.id, d)
    setBusy(null)
  }
  const bar = (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-accent-500/40 bg-accent-500/5 px-3 py-2 text-xs">
      <span className="flex-1 min-w-0 font-medium text-foreground">{busy ? t('agent.batch.working') : t('agent.batch.waiting', { count: pending })}</span>
      <button
        onClick={() => run('reject')}
        disabled={!!busy}
        className="px-2.5 py-1 max-md:min-h-control rounded-md border border-border-default text-foreground hover:bg-surface disabled:opacity-50"
      >
        {busy === 'reject' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : t('agent.batch.rejectAll')}
      </button>
      <button
        onClick={() => run('approve')}
        disabled={!!busy}
        className="px-2.5 py-1 max-md:min-h-control rounded-md border border-transparent bg-accent-500 hover:bg-accent-600 text-white font-semibold disabled:opacity-50"
      >
        {busy === 'approve' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : t('agent.batch.approveAll', { count: pending })}
      </button>
    </div>
  )
  return <>{approveWrapper ? approveWrapper(bar) : bar}</>
}

function TurnMeta({ turn }: { turn: ChatTurn }) {
  const t = useTranslations('admin.core')
  const [copied, setCopied] = useState(false)
  const u = turn.usage
  const tokens = u && (u.promptTokens || u.completionTokens) ? t('agent.meta.tokens', { input: fmtK(u.promptTokens), output: fmtK(u.completionTokens) }) : ''
  const cost = u?.priceInr != null && u.priceInr > 0 ? `₹${u.priceInr.toFixed(2)}` : ''
  const meta = [turn.provider === 'anthropic' ? 'Claude' : turn.provider, turn.model, tokens, cost].filter(Boolean).join(' · ')
  return (
    <div className="mt-1 flex items-center gap-2 text-[10px] text-foreground-muted opacity-60 group-hover:opacity-100 transition-opacity">
      {turn.content && (
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(turn.content)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            } catch {
              /* clipboard blocked */
            }
          }}
          className="flex items-center gap-1 hover:text-foreground"
          title={t('agent.meta.copyMessage')}
          aria-label={t('agent.meta.copyMessage')}
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
        </button>
      )}
      {meta && <span className="[overflow-wrap:anywhere]">{meta}</span>}
    </div>
  )
}

function fmtK(n?: number): string {
  const v = Number(n || 0)
  return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)
}

function ToolTimeline({ items, live }: { items: TimelineItem[]; live: boolean }) {
  const t = useTranslations('admin.core')
  const [open, setOpen] = useState(false)
  const steps = items.filter((i): i is { kind: 'tool'; step: ToolStep } => i.kind === 'tool')
  const ms = steps.reduce((a, s) => a + (s.step.durationMs || 0), 0)
  const errors = steps.filter(s => s.step.status === 'error').length
  const running = live ? steps.findLast(s => s.step.status === 'running' || s.step.status === 'pending')?.step.name : undefined
  return (
    <div className="text-[11px] mb-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        className="flex max-w-full flex-wrap items-center gap-1 text-start text-foreground-muted hover:text-foreground max-md:py-2"
      >
        <ChevronRight className={`w-3 h-3 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
        {running ? <Loader2 className="w-3 h-3 shrink-0 animate-spin" /> : <Wrench className="w-3 h-3 shrink-0" />}
        {t('agent.meta.toolCalls', { count: steps.length })}
        {ms > 0 && ` · ${(ms / 1000).toFixed(1)}s`}
        {errors > 0 && <span className="text-red-500"> · {t('agent.meta.failed', { count: errors })}</span>}
        {running && !open && <span className="min-w-0 truncate font-mono">{running}</span>}
      </button>
      {open && (
        <ol className="mt-1 ms-1 min-w-0 border-s border-border-default ps-2 space-y-1">
          {items.map((item, i) =>
            item.kind === 'note' ? (
              <li key={i} className="italic text-foreground-muted whitespace-pre-wrap [overflow-wrap:anywhere]">
                {item.text}
              </li>
            ) : (
              <StepRow key={item.step.id} step={item.step} />
            )
          )}
        </ol>
      )}
    </div>
  )
}

function StepRow({ step }: { step: ToolStep }) {
  const [open, setOpen] = useState(false)
  const icon =
    step.status === 'ok' ? (
      <CheckCircle className="w-3 h-3 text-green-600 shrink-0" />
    ) : step.status === 'error' ? (
      <XCircle className="w-3 h-3 text-red-500 shrink-0" />
    ) : (
      <Loader2 className="w-3 h-3 animate-spin text-foreground-muted shrink-0" />
    )
  const args = step.input ? summarize(step.input) : ''
  const result = step.output !== undefined ? pretty(step.output) : step.preview
  return (
    <li className="min-w-0">
      <button onClick={() => setOpen(o => !o)} className="w-full min-w-0 flex items-center gap-1.5 text-start hover:text-foreground max-md:py-1.5">
        {icon}
        <span title={step.name} className="max-w-[60%] shrink-0 truncate font-mono font-medium text-foreground">{step.name}</span>
        {args && <span title={args} className="min-w-0 flex-1 truncate font-mono text-foreground-muted">{args}</span>}
        {step.durationMs != null && (
          <span className="ms-auto text-foreground-muted shrink-0">{(step.durationMs / 1000).toFixed(1)}s</span>
        )}
      </button>
      {open && (
        <div className="mt-1 mb-1.5 space-y-1">
          {step.input && (
            <pre className="max-w-full text-[10px] font-mono bg-surface rounded p-1.5 overflow-auto max-h-48">
              {pretty(step.input)}
            </pre>
          )}
          {result && (
            <pre
              className={`max-w-full text-[10px] font-mono rounded p-1.5 overflow-auto max-h-64 ${step.status === 'error' ? 'bg-red-500/5 text-red-600 dark:text-red-400' : 'bg-surface'}`}
            >
              {result}
            </pre>
          )}
        </div>
      )}
    </li>
  )
}

function summarize(input: Record<string, unknown>): string {
  const s = Object.entries(input)
    .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join(', ')
  return s.length > 80 ? `${s.slice(0, 80)}…` : s
}

function pretty(v: unknown): string {
  const s = typeof v === 'string' ? v : JSON.stringify(v, null, 2)
  return s.length > 4000 ? `${s.slice(0, 4000)}\n…` : s
}

/** The message box. `hero` is Home's rounded start-page look (`compact`: one line at rest, once the chat has begun). */
export function Composer({
  chat,
  inputRef,
  page,
  hero,
  placeholder: hint,
}: {
  chat: AdminAgentChat
  inputRef: React.RefObject<HTMLTextAreaElement>
  page: boolean
  hero?: 'full' | 'compact'
  placeholder?: string
}) {
  const t = useTranslations('admin.core')
  const { pendingFile, uploading, attachmentId, loading, input } = chat
  const canDrive = useHasScope('drive:read')
  const drive = useDrivePicker()
  const fromDrive = async () => {
    const f = (await drive.pick({ title: t('agent.composer.attachDrive'), multiple: false, kinds: ['image', 'pdf', 'doc', 'other'], maxBytes: MAX_ATTACHMENT_BYTES }))?.[0]
    if (f) chat.attachFromDrive(f)
  }
  // While the agent answers, Send queues the message (Stop stays beside it).
  const sendLabel = loading ? t('agent.composer.queue') : t('agent.composer.send')
  const placeholder = pendingFile ? t('agent.composer.addInstruction') : hero ? hint ?? t('home.ask') : t('agent.composer.askAnything')
  const sendDisabled = uploading || (!pendingFile && input.trim().length < 2)
  const enter = useChatEnter(() => {
    if (!sendDisabled) chat.sendMessage(input)
  })
  const attachment = pendingFile && (
    <div className="flex items-center gap-2 px-2 py-1.5 bg-surface-secondary rounded-lg text-xs">
      <Paperclip className="w-3.5 h-3.5 text-foreground-muted shrink-0" />
      <span title={pendingFile.name} className="truncate flex-1 min-w-0 text-foreground">{pendingFile.name}</span>
      <span className="text-[10px] text-foreground-muted shrink-0">{(pendingFile.size / 1024).toFixed(0)} KB</span>
      {uploading && <Loader2 className="w-3 h-3 animate-spin text-foreground-muted" />}
      {attachmentId && <CheckCircle className="w-3 h-3 text-green-600" />}
      <button
        type="button"
        onClick={chat.clearAttachment}
        className="p-0.5 max-md:-m-2 max-md:p-2.5 text-foreground-muted hover:text-foreground"
        aria-label={t('agent.composer.removeAttachment')}
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  )
  const { attachments, drive: driveOn } = chat.features ?? ALL_ON
  const fileInput = attachments && (
    <input ref={chat.fileInputRef} type="file" accept={ACCEPTED_EXTENSIONS.join(',')} onChange={chat.onPickFile} className="hidden" />
  )
  const tool = `w-9 max-md:w-control h-9 max-md:h-control flex items-center justify-center text-foreground-muted hover:text-foreground hover:bg-surface-secondary ${hero ? 'rounded-full' : 'rounded-lg'} disabled:opacity-50 shrink-0`
  const attach = attachments && (
    <button
      type="button"
      onClick={() => chat.fileInputRef.current?.click()}
      disabled={uploading}
      className={tool}
      aria-label={t('agent.composer.attachFile')}
      title={t('agent.composer.attachHint')}
    >
      <Paperclip className="w-4 h-4" />
    </button>
  )
  const fromDriveButton = driveOn && canDrive && (
    <button type="button" onClick={fromDrive} disabled={uploading} className={tool} aria-label={t('agent.composer.attachDrive')} title={t('agent.composer.attachDrive')}>
      <HardDrive className="w-4 h-4" />
    </button>
  )

  if (hero) {
    const compact = hero === 'compact'
    return (
      <div className="flex min-w-0 flex-col gap-2 rounded-3xl border border-border-default bg-surface-elevated p-3 shadow-sm focus-within:ring-2 focus-within:ring-fuchsia-400/40">
        <QueuedMessages chat={chat} />
        {attachment}
        {fileInput}
        <AutoGrowTextarea
          ref={inputRef}
          value={input}
          minRows={compact ? 1 : 2}
          maxRows={compact ? 6 : 10}
          onChange={e => chat.setInput(e.target.value)}
          {...enter}
          maxLength={2000}
          placeholder={placeholder}
          className="w-full min-w-0 bg-transparent px-2 py-1 text-base leading-6 text-foreground placeholder:text-foreground-muted focus:outline-none"
        />
        <div className="flex items-center gap-1">
          {attach}
          {fromDriveButton}
          {driveOn && drive.node}
          <span className="flex-1" />
          {loading && (
            <button
              onClick={chat.stop}
              className="w-9 max-md:w-control h-9 max-md:h-control flex items-center justify-center rounded-full border border-border-default bg-surface-secondary text-foreground hover:bg-surface shrink-0"
              aria-label={t('agent.composer.stop')}
              title={t('agent.composer.stop')}
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          )}
          {(!loading || !sendDisabled) && (
            <button
              onClick={() => chat.sendMessage(input)}
              disabled={sendDisabled}
              className="w-9 max-md:w-control h-9 max-md:h-control flex items-center justify-center rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-orange-400 text-white hover:brightness-110 disabled:opacity-50 shrink-0"
              aria-label={sendLabel}
              title={sendLabel}
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      className={`border-t border-border-default ${page ? 'p-3 pb-[max(1rem,env(safe-area-inset-bottom))] shrink-0' : 'p-2 pb-3'} flex flex-col gap-2`}
    >
      <QueuedMessages chat={chat} />
      {attachment}
      <div className="flex items-end gap-2">
        {fileInput}
        <AutoGrowTextarea
          ref={inputRef}
          value={input}
          maxRows={10}
          onChange={e => chat.setInput(e.target.value)}
          {...enter}
          maxLength={2000}
          placeholder={placeholder}
          className="flex-1 min-w-0 px-3 py-[7px] max-md:py-[5px] text-sm leading-5 bg-surface text-foreground placeholder:text-foreground-muted rounded-lg border border-border-secondary focus:outline-none focus:ring-2 focus:ring-accent-500"
        />
        {attach}
        {fromDriveButton}
        {driveOn && drive.node}
        {loading && (
          <button
            onClick={chat.stop}
            className="w-9 max-md:w-control h-9 max-md:h-control flex items-center justify-center bg-surface-secondary hover:bg-surface text-foreground rounded-lg border border-border-default shrink-0"
            aria-label={t('agent.composer.stop')}
            title={t('agent.composer.stop')}
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        )}
        {(!loading || !sendDisabled) && (
          <button
            onClick={() => chat.sendMessage(input)}
            disabled={sendDisabled}
            className="w-9 max-md:w-control h-9 max-md:h-control flex items-center justify-center bg-accent-500 hover:bg-accent-600 text-white rounded-lg disabled:opacity-50 shrink-0"
            aria-label={sendLabel}
            title={sendLabel}
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  )
}

/** Messages written while the agent answers: each can go now (stopping the answer), back to the box, or away. */
function QueuedMessages({ chat }: { chat: AdminAgentChat }) {
  const t = useTranslations('admin.core')
  if (!chat.queued.length) return null
  const icon = 'p-1 max-md:p-2 rounded text-foreground-muted hover:text-foreground hover:bg-surface shrink-0'
  // One header and one Send now: the queue goes as a single turn.
  return (
    <div className="flex min-w-0 flex-col gap-1.5" aria-live="polite">
      <div className="flex min-w-0 items-center gap-2">
        <p className="min-w-0 flex-1 text-[10px] font-medium uppercase tracking-wide text-foreground-muted">
          {chat.loading ? t('agent.composer.queued') : t('agent.composer.notSent')}
        </p>
        <button
          type="button"
          onClick={chat.sendNow}
          className="flex shrink-0 items-center gap-1 rounded-md bg-accent-500 px-2 py-1 max-md:min-h-control max-md:py-2 text-xs font-semibold text-white hover:bg-accent-600"
        >
          <Send className="w-3 h-3" /> {t('agent.composer.sendNow')}
        </button>
      </div>
      <ul className="flex min-w-0 flex-col gap-1.5">
        {chat.queued.map((m: QueuedMessage) => (
          <li key={m.id} className="flex min-w-0 items-start gap-1 rounded-lg border border-dashed border-border-default bg-surface-secondary/60 py-1 ps-2.5 pe-1 text-xs">
            <div className="min-w-0 flex-1 py-0.5 max-md:py-1.5">
              {m.text && <p className="line-clamp-3 whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]">{m.text}</p>}
              {m.file && (
                <p className="flex min-w-0 items-center gap-1 text-foreground-muted">
                  <Paperclip className="w-3 h-3 shrink-0" />
                  <span className="truncate">{m.file.name}</span>
                </p>
              )}
            </div>
            <button type="button" onClick={() => chat.editQueued(m.id)} className={icon} aria-label={t('agent.composer.editQueued')} title={t('agent.composer.editQueued')}>
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => chat.removeQueued(m.id)} className={icon} aria-label={t('agent.composer.removeQueued')} title={t('agent.composer.removeQueued')}>
              <X className="w-3.5 h-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
