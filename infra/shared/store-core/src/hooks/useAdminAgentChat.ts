'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '@/contexts/ToastContext'
import type { UiBlock } from '@/components/admin/AdminAgentBlocks'
import { appendMessage } from '@/lib/admin-agent/a2ui/protocol'
import type { PageContext } from '@/lib/admin-agent/conversations'
import { announceAgentChange } from '@/lib/client/agent-events'
import { ATTACHMENT_PROMPT, MAX_ATTACHMENT_BYTES, resolveMime, unsupportedMessage } from '@/lib/admin-agent/file-types'
import { encodeActionUpdate, summarizeActionResult, type ActionUpdateItem } from '@/lib/admin-agent/action-update'
import { historyParams, prependOlder } from '@/lib/shared/chat-history'

// Admin agent chat state, one instance for the whole admin panel (AdminAgentContext). Talks to
// <apiBase>/chat (default /api/admin/agent) over SSE: text deltas, tool steps, ui blocks and actions stream in,
// then a 'done' event carries the persisted turn. Approving or rejecting action cards sends the agent an
// action update (lib/admin-agent/action-update.ts) through the same path, after any turn still streaming.
// Messages sent while a turn streams wait in a queue and go as one turn when it ends; "send now" stops it first.

export type ActionStatus = 'proposed' | 'approving' | 'approved' | 'rejected' | 'failed'

export interface ProposedAction {
  id: string
  kind: string
  payload: Record<string, unknown>
  confirmation: string
  status: ActionStatus
  /** Preview blocks carried by the action itself (document, change_summary…). */
  blocks?: UiBlock[]
  /** The decision in flight while status is 'approving'. */
  decision?: 'approve' | 'reject'
  result?: unknown
  error?: string
}

export interface ToolCall {
  id?: string
  tool: string
  input: Record<string, unknown>
  output: unknown
  isError?: boolean
  durationMs?: number
}

export interface PickerOption {
  id: string
  label: string
  sublabel?: string
}

export interface Picker {
  choice_kind: string
  options: PickerOption[]
  note?: string
}

export interface ToolStep {
  id: string
  name: string
  input?: Record<string, unknown>
  status: 'pending' | 'running' | 'ok' | 'error'
  preview?: string
  output?: unknown
  durationMs?: number
}

export type TimelineItem = { kind: 'tool'; step: ToolStep } | { kind: 'note'; text: string }

export interface TurnUsage {
  promptTokens?: number
  completionTokens?: number
  /** What the turn charged the store's wallet. */
  priceInr?: number
  calls?: number
}

export interface ChatTurn {
  id: string
  role: 'user' | 'assistant'
  content: string
  model?: string
  provider?: string
  usage?: TurnUsage
  toolCalls?: ToolCall[]
  timeline?: TimelineItem[]
  proposedActions?: ProposedAction[]
  pickers?: Picker[]
  pickerResolved?: boolean
  uiBlocks?: UiBlock[]
  streaming?: boolean
  error?: string
  /** The user text to re-send on retry. */
  retryText?: string
}

export interface ConversationListItem {
  id: string
  title: string | null
  preview: string | null
  shared: boolean
  last_message_at: string
  message_count: number
  channel?: string
}

/** Whose chat is open: the caller's own, or another admin's shared one (read-only). */
export interface ConversationInfo {
  title: string | null
  shared: boolean
  readOnly: boolean
  ownerName: string | null
}

/** A message written while the agent was answering, sent when the answer ends. */
export interface QueuedMessage {
  id: string
  text: string
  file?: { name: string; size: number; type: string; attachmentId: string }
}

/** What the agent receives for a message: its text (or the attachment prompt) and the attachment note. */
function messageText(m: QueuedMessage): string {
  const note = m.file ? ` [attachment_id=${m.file.attachmentId} filename="${m.file.name}" mime=${resolveMime(m.file.name, m.file.type) ?? m.file.type}]` : ''
  return (m.text || (m.file ? ATTACHMENT_PROMPT : '')) + note
}

const NEW_CHAT: ConversationInfo = { title: null, shared: false, readOnly: false, ownerName: null }

const uid = () => crypto.randomUUID()

/** The page's filters and search, read when a message is sent (the agent's own ?c= left out). */
function pageQuery(): string | undefined {
  const sp = new URLSearchParams(window.location.search)
  sp.delete('c')
  const q = sp.toString()
  return q && q.length <= 1000 ? q : undefined
}

const STATUSES: ActionStatus[] = ['proposed', 'approving', 'approved', 'rejected', 'failed']

function toAction(a: any, fallback: ActionStatus): ProposedAction {
  const blocks = a.blocks ?? a.ui_blocks ?? a.uiBlocks
  const status = a.status === 'executed' ? 'approved' : STATUSES.includes(a.status) ? a.status : fallback
  return { ...a, blocks: Array.isArray(blocks) && blocks.length ? blocks : undefined, status }
}

/** A stored message as a transcript turn (actions settled, pickers answered). */
function restoreTurn(m: any): ChatTurn {
  return {
    id: m.id || uid(),
    role: m.role,
    content: m.content,
    toolCalls: m.tool_calls?.length ? m.tool_calls : undefined,
    timeline: m.tool_calls?.length ? timelineFrom(m.tool_calls) : undefined,
    uiBlocks: m.ui_blocks?.length ? m.ui_blocks : undefined,
    proposedActions: m.proposed_actions?.length ? m.proposed_actions.map((a: any) => toAction(a, 'approved')) : undefined,
    pickers: m.pickers?.length ? m.pickers : undefined,
    pickerResolved: m.pickers?.length ? true : undefined,
  }
}

function timelineFrom(calls: ToolCall[] | undefined): TimelineItem[] {
  return (calls || []).map((c, i) => ({
    kind: 'tool' as const,
    step: {
      id: c.id || `t${i}`,
      name: c.tool,
      input: c.input,
      status: c.isError ? ('error' as const) : ('ok' as const),
      output: c.output,
      durationMs: c.durationMs,
    },
  }))
}

/** Parse an SSE body into (event, data) pairs. */
async function* readSse(res: Response): AsyncGenerator<{ event: string; data: any }> {
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (value) buf += decoder.decode(value, { stream: true })
    let sep: number
    while ((sep = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, sep)
      buf = buf.slice(sep + 2)
      let event = 'message'
      const data: string[] = []
      for (const line of chunk.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
      }
      if (!data.length) continue
      try {
        yield { event, data: JSON.parse(data.join('\n')) }
      } catch {
        /* skip malformed frame */
      }
    }
    if (done) break
  }
}

/** What the composer and transcript offer; the controller assistant turns the admin-only ones off. */
export interface AgentFeatures {
  attachments: boolean
  drive: boolean
  approvals: boolean
}
export const AGENT_FEATURES: AgentFeatures = { attachments: true, drive: true, approvals: true }
export const ADMIN_AGENT_BASE = '/api/admin/agent'

export interface AgentChatOptions {
  /** The assistant API the chat talks to (default the admin's). */
  apiBase?: string
  features?: Partial<AgentFeatures>
}

export function useAdminAgentChat(opts: AgentChatOptions = {}) {
  const { apiBase = ADMIN_AGENT_BASE } = opts
  const features: AgentFeatures = { ...AGENT_FEATURES, ...opts.features }
  const { showToast } = useToast()
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [info, setInfo] = useState<ConversationInfo>(NEW_CHAT)
  const [turns, setTurns] = useState<ChatTurn[]>([])
  // The restored chat's pages: whether older turns exist above the held ones, and the cursor to them.
  const [older, setOlder] = useState<{ hasMore: boolean; cursor: string | null }>({ hasMore: false, cursor: null })
  const [conversations, setConversations] = useState<ConversationListItem[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [pendingFile, setPendingFile] = useState<Pick<File, 'name' | 'size' | 'type'> | null>(null)
  const [uploading, setUploading] = useState(false)
  const [attachmentId, setAttachmentId] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const convRef = useRef<string | null>(null)
  const pageRef = useRef<PageContext | null>(null)
  // A turn is streaming; action updates wait for it (state lags a render behind).
  const busyRef = useRef(false)
  const updatesRef = useRef<{ conv: string; items: ActionUpdateItem[] } | null>(null)
  const drainRef = useRef<() => void>(() => {})
  const [queued, setQueued] = useState<QueuedMessage[]>([])
  const queueRef = useRef<QueuedMessage[]>([])
  // The admin pressed Stop: what is queued waits for them instead of going when the turn ends.
  const heldRef = useRef(false)
  const setQueue = (next: QueuedMessage[]) => {
    queueRef.current = next
    setQueued(next)
  }
  const readOnlyRef = useRef(false)
  convRef.current = conversationId
  readOnlyRef.current = info.readOnly

  useEffect(() => () => abortRef.current?.abort(), [])

  const patchTurn = useCallback((id: string, fn: (t: ChatTurn) => ChatTurn) => {
    setTurns(prev => prev.map(t => (t.id === id ? fn(t) : t)))
  }, [])

  function clearAttachment() {
    setPendingFile(null)
    setAttachmentId(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    if (f.size > MAX_ATTACHMENT_BYTES) {
      showToast(`File too large (max ${MAX_ATTACHMENT_BYTES / (1024 * 1024)}MB)`, 'error')
      e.target.value = ''
      return
    }
    if (!resolveMime(f.name, f.type)) {
      showToast(unsupportedMessage(f.type), 'error')
      e.target.value = ''
      return
    }
    setPendingFile(f)
    setAttachmentId(null)
  }

  // A Drive file the admin can open, copied server-side into the assistant's attachments.
  async function attachFromDrive(f: { id: string; name: string; size: number; mime: string }) {
    setUploading(true)
    try {
      const res = await fetch(`${apiBase}/attach-drive`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileId: f.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not attach the file', 'error')
        return
      }
      if (fileInputRef.current) fileInputRef.current.value = ''
      setPendingFile({ name: f.name, size: f.size, type: data.mime_type || f.mime })
      setAttachmentId(data.attachment_id)
    } catch (e: any) {
      showToast(e?.message || 'Could not attach the file', 'error')
    } finally {
      setUploading(false)
    }
  }

  async function uploadPendingFile(): Promise<string | null> {
    if (!pendingFile) return null
    if (attachmentId) return attachmentId
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', pendingFile as File)
      const res = await fetch(`${apiBase}/upload`, { method: 'POST', credentials: 'include', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Upload failed', 'error')
        return null
      }
      setAttachmentId(data.attachment_id)
      return data.attachment_id as string
    } catch (e: any) {
      showToast(e?.message || 'Upload failed', 'error')
      return null
    } finally {
      setUploading(false)
    }
  }

  const loadConversations = useCallback(async () => {
    setLoadingHistory(true)
    try {
      const res = await fetch(`${apiBase}/conversations?limit=30`, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        setConversations(data.items || [])
      }
    } finally {
      setLoadingHistory(false)
    }
  }, [apiBase])

  async function loadConversation(id: string, opts: { quiet?: boolean } = {}): Promise<boolean> {
    // Before the abort: the stopped turn's finally would send another chat's update.
    if (updatesRef.current?.conv !== id) updatesRef.current = null
    setQueue([])
    heldRef.current = false
    abortRef.current?.abort()
    setLoading(true)
    try {
      const res = await fetch(`${apiBase}/conversations/${encodeURIComponent(id)}/messages?${historyParams(null)}`, {
        credentials: 'include',
      })
      if (!res.ok) {
        if (!opts.quiet) {
          const msg = res.status === 403 ? 'This chat is private to the admin who started it' : res.status === 404 ? 'Chat not found' : 'Failed to load conversation'
          showToast(msg, 'error')
        }
        return false
      }
      const data = await res.json()
      const restored: ChatTurn[] = (data.messages || []).map(restoreTurn)
      setTurns(restored)
      setOlder({ hasMore: !!data.hasMore, cursor: data.nextCursor ?? null })
      setConversationId(id)
      setInfo({ title: data.title ?? null, shared: !!data.shared, readOnly: !!data.readOnly, ownerName: data.ownerName ?? null })
      return true
    } finally {
      setLoading(false)
    }
  }

  // The page above the oldest restored turn; throws on a failed request (useOlderHistory offers a retry).
  async function loadOlder(): Promise<boolean> {
    const conv = convRef.current
    if (!conv || !older.cursor) return false
    const res = await fetch(`${apiBase}/conversations/${encodeURIComponent(conv)}/messages?${historyParams(older.cursor)}`, { credentials: 'include' })
    if (convRef.current !== conv) return false
    if (!res.ok) throw new Error(`Failed to load older messages (${res.status})`)
    const data = await res.json()
    const page: ChatTurn[] = (data.messages || []).map(restoreTurn)
    setTurns(prev => prependOlder(prev, page, t => t.id))
    setOlder({ hasMore: !!data.hasMore, cursor: data.nextCursor ?? null })
    return page.length > 0
  }

  function reset() {
    updatesRef.current = null
    setQueue([])
    heldRef.current = false
    abortRef.current?.abort()
    setTurns([])
    setOlder({ hasMore: false, cursor: null })
    setConversationId(null)
    setInfo(NEW_CHAT)
    setInput('')
    setLoading(false)
  }

  async function patchConversation(id: string, patch: { title?: string; shared?: boolean }): Promise<boolean> {
    const res = await fetch(`${apiBase}/conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }).catch(() => null)
    if (!res?.ok) {
      showToast('Could not update the chat', 'error')
      return false
    }
    setConversations(prev => prev.map(c => (c.id !== id ? c : { ...c, ...patch, preview: patch.title ?? c.preview })))
    if (id === convRef.current) setInfo(i => ({ ...i, ...patch }))
    return true
  }

  async function deleteConversation(id: string): Promise<boolean> {
    const res = await fetch(`${apiBase}/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
    }).catch(() => null)
    if (!res?.ok) {
      showToast('Could not delete the chat', 'error')
      return false
    }
    setConversations(prev => prev.filter(c => c.id !== id))
    if (id === convRef.current) reset()
    return true
  }

  function stop() {
    if (!busyRef.current) return
    heldRef.current = true
    abortRef.current?.abort()
  }

  /** Sends what is queued at once, stopping the turn that is streaming (its end sends the queue). */
  function sendNow() {
    heldRef.current = false
    if (busyRef.current) abortRef.current?.abort()
    else drainRef.current()
  }

  /** A queued message back in the box to change; its attachment too when the box has none. */
  function editQueued(id: string) {
    const m = queueRef.current.find(q => q.id === id)
    if (!m) return
    setQueue(queueRef.current.filter(q => q.id !== id))
    setInput(prev => [prev.trim(), m.text].filter(Boolean).join('\n'))
    if (m.file && !pendingFile) {
      setPendingFile({ name: m.file.name, size: m.file.size, type: m.file.type })
      setAttachmentId(m.file.attachmentId)
    }
  }

  function removeQueued(id: string) {
    setQueue(queueRef.current.filter(q => q.id !== id))
  }

  async function run(userText: string, assistantId: string, retry: boolean) {
    const ac = new AbortController()
    abortRef.current = ac
    busyRef.current = true
    setLoading(true)
    const flushNote = (t: ChatTurn): ChatTurn => {
      const note = t.content.replace(/<ui_blocks>[\s\S]*?(<\/ui_blocks>|$)/g, '').trim()
      return note ? { ...t, content: '', timeline: [...(t.timeline || []), { kind: 'note', text: note }] } : t
    }
    const upsertStep = (t: ChatTurn, id: string, patch: Partial<ToolStep> & { name?: string }): ChatTurn => {
      const tl = [...(t.timeline || [])]
      const i = tl.findIndex(x => x.kind === 'tool' && x.step.id === id)
      if (i >= 0) tl[i] = { kind: 'tool', step: { ...(tl[i] as { step: ToolStep }).step, ...patch } }
      else tl.push({ kind: 'tool', step: { id, name: patch.name || 'tool', status: 'pending', ...patch } })
      return { ...t, timeline: tl }
    }
    const fail = (msg: string) =>
      patchTurn(assistantId, t => ({ ...t, streaming: false, error: msg, retryText: userText }))
    const isNew = !convRef.current
    try {
      const res = await fetch(`${apiBase}/chat`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({
          conversationId: convRef.current,
          message: userText,
          retry,
          pageContext: pageRef.current && { ...pageRef.current, query: pageQuery() },
        }),
        signal: ac.signal,
      })
      if (!res.ok || !(res.headers.get('content-type') || '').includes('text/event-stream') || !res.body) {
        const data = await res.json().catch(() => ({}))
        fail(data.error || `Agent error (${res.status})`)
        return
      }
      let finished = false
      for await (const { event, data } of readSse(res)) {
        switch (event) {
          case 'meta':
            if (data.conversationId) setConversationId(data.conversationId)
            break
          case 'text':
            patchTurn(assistantId, t => ({ ...t, content: t.content + data.text }))
            break
          case 'tool_pending':
            if (data.id) patchTurn(assistantId, t => upsertStep(flushNote(t), data.id, { name: data.name, status: 'pending' }))
            break
          case 'tool_start':
            patchTurn(assistantId, t =>
              upsertStep(flushNote(t), data.id, { name: data.name, input: data.input, status: 'running' })
            )
            break
          case 'tool_end':
            patchTurn(assistantId, t =>
              upsertStep(t, data.id, {
                name: data.name,
                status: data.ok ? 'ok' : 'error',
                preview: data.preview,
                durationMs: data.durationMs,
              })
            )
            break
          case 'a2ui':
            patchTurn(assistantId, t => ({ ...t, uiBlocks: appendMessage(t.uiBlocks || [], data) }))
            break
          case 'ui_blocks':
            patchTurn(assistantId, t => ({ ...t, uiBlocks: [...(t.uiBlocks || []), ...(data.blocks || [])] }))
            break
          case 'proposed_action':
            patchTurn(assistantId, t => ({
              ...t,
              proposedActions: [...(t.proposedActions || []), toAction({ ...data, status: 'proposed' }, 'proposed')],
            }))
            break
          case 'picker':
            patchTurn(assistantId, t => ({ ...t, pickers: [...(t.pickers || []), data] }))
            break
          case 'done': {
            finished = true
            if (data.conversationId) setConversationId(data.conversationId)
            const calls: ToolCall[] = data.toolCalls || []
            patchTurn(assistantId, t => {
              // Keep the streamed timeline (notes + order); attach full outputs from the persisted calls.
              const streamed = t.timeline || []
              const timeline = streamed.length
                ? streamed.map(item => {
                    if (item.kind !== 'tool') return item
                    const c = calls.find(x => x.id === item.step.id)
                    return c ? { ...item, step: { ...item.step, output: c.output, status: c.isError ? 'error' : 'ok' } } : item
                  }) as TimelineItem[]
                : timelineFrom(calls)
              for (const c of calls) {
                if (c.id && !timeline.some(i => i.kind === 'tool' && i.step.id === c.id)) timeline.push(...timelineFrom([c]))
              }
              return {
                ...t,
                streaming: false,
                content: data.message || '',
                model: data.model || undefined,
                provider: data.provider || undefined,
                usage: data.usage,
                toolCalls: calls,
                timeline,
                // Keep a decision the admin already made on a streamed card.
                proposedActions: (data.proposedActions || []).map((a: any) => {
                  const seen = t.proposedActions?.find(x => x.id === a.id)
                  const next = toAction({ ...a, status: 'proposed' }, 'proposed')
                  return seen && seen.status !== 'proposed' ? { ...next, ...seen, blocks: next.blocks ?? seen.blocks } : next
                }),
                pickers: data.pickers || [],
                uiBlocks: data.uiBlocks || [],
              }
            })
            break
          }
          case 'error':
            finished = true
            fail(data.error || 'Agent error')
            break
        }
      }
      if (!finished && !ac.signal.aborted) fail('The connection closed before the answer finished.')
    } catch (err: any) {
      if (ac.signal.aborted) {
        patchTurn(assistantId, t => ({
          ...t,
          streaming: false,
          content: `${t.content.trim()}${t.content.trim() ? '\n\n' : ''}_(stopped)_`,
          retryText: userText,
        }))
      } else {
        fail(err?.message || 'Network error')
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null
      busyRef.current = false
      setLoading(false)
      if (isNew && convRef.current) loadConversations()
      drainRef.current()
    }
  }

  /** A user turn and the assistant's streaming answer. */
  async function startTurn(text: string, title?: string) {
    const assistantId = uid()
    if (!convRef.current && title) setInfo({ ...NEW_CHAT, title: title.slice(0, 160) })
    setTurns(t => [
      ...t,
      { id: uid(), role: 'user', content: text },
      { id: assistantId, role: 'assistant', content: '', streaming: true, timeline: [] },
    ])
    await run(text, assistantId, false)
  }

  // While a turn streams the message is queued; otherwise it goes now, after anything still queued.
  async function sendMessage(text: string) {
    const trimmed = text.trim()
    const hasFile = !!pendingFile
    if ((!trimmed && !hasFile) || info.readOnly) return
    if (loading && !busyRef.current) return // a chat is opening

    let attId = attachmentId
    if (hasFile && !attId) {
      attId = await uploadPendingFile()
      if (!attId) return
    }
    const file = pendingFile && attId ? { name: pendingFile.name, size: pendingFile.size, type: pendingFile.type, attachmentId: attId } : undefined
    const msg: QueuedMessage = { id: uid(), text: trimmed, file }
    setInput('')
    clearAttachment()
    heldRef.current = false
    if (busyRef.current) {
      setQueue([...queueRef.current, msg])
      return
    }
    const all = [...queueRef.current, msg]
    setQueue([])
    await startTurn(all.map(messageText).join('\n\n'), all[0].text || all[0].file?.name || 'Attachment')
  }

  async function retry(turnId: string) {
    const turn = turns.find(t => t.id === turnId)
    if (!turn?.retryText || loading || info.readOnly) return
    patchTurn(turnId, t => ({
      ...t,
      content: '',
      error: undefined,
      streaming: true,
      timeline: [],
      uiBlocks: [],
      proposedActions: [],
      pickers: [],
    }))
    await run(turn.retryText, turnId, true)
  }

  function pick(turnId: string, kind: string, option: PickerOption) {
    patchTurn(turnId, t => ({ ...t, pickerResolved: true }))
    sendMessage(`Use ${kind} id ${option.id} (${option.label}) for the previous request.`)
  }

  /** Sends the queued action update as the next turn; false when there was none for this chat. */
  function flushUpdates(): boolean {
    const q = updatesRef.current
    if (!q || busyRef.current) return false
    updatesRef.current = null
    if (q.conv !== convRef.current || readOnlyRef.current) return false
    void startTurn(encodeActionUpdate(q.items))
    return true
  }

  /** After a turn: action updates first, then the queued messages as one turn (unless the admin stopped). */
  function drain() {
    if (busyRef.current || flushUpdates()) return
    const q = queueRef.current
    if (!q.length || heldRef.current || readOnlyRef.current) return
    setQueue([])
    void startTurn(q.map(messageText).join('\n\n'))
  }
  drainRef.current = drain

  // Only the admin's own clicks get here, never a load or replay. `conv` is the chat the click was in.
  function queueUpdate(conv: string | null, items: ActionUpdateItem[]) {
    if (!items.length || !conv || conv !== convRef.current) return
    const q = updatesRef.current
    updatesRef.current = q?.conv === conv ? { conv, items: [...q.items, ...items] } : { conv, items }
    drainRef.current()
  }

  /** One decision and what came of it, for the action update; null when nothing was sent. */
  async function decide(turnId: string, actionId: string, decision: 'approve' | 'reject', batch: boolean): Promise<ActionUpdateItem | null> {
    if (info.readOnly) return null
    const action = turns.find(t => t.id === turnId)?.proposedActions?.find(a => a.id === actionId)
    const kind = action?.kind ?? ''
    const outcome = (ok: boolean, result: string): ActionUpdateItem => ({
      id: actionId,
      kind,
      summary: action?.confirmation || kind,
      decision,
      ok,
      ...(result ? { result } : {}),
    })
    const setStatus = (patch: Partial<ProposedAction>) =>
      patchTurn(turnId, t => ({
        ...t,
        proposedActions: t.proposedActions?.map(a => (a.id !== actionId ? a : { ...a, ...patch })),
      }))
    setStatus({ status: 'approving', decision })
    try {
      const res = await fetch(`${apiBase}/actions/${actionId}/${decision}`, {
        method: 'POST',
        credentials: 'include',
      })
      const data = await res.json()
      setStatus({
        status: !res.ok ? 'failed' : decision === 'reject' ? 'rejected' : 'approved',
        result: data.result,
        error: data.error,
      })
      if (!res.ok) showToast(data.error || 'Action failed', 'error')
      else if (!batch) {
        showToast(decision === 'approve' ? 'Action executed' : 'Action rejected', 'success')
        if (decision === 'approve') announceAgentChange([kind])
      }
      const result = res.ok
        ? data.summary || summarizeActionResult(data.result)
        : [data.error || `HTTP ${res.status}`, data.summary].filter((x, i, a) => x && a.indexOf(x) === i).join(' — ')
      return outcome(res.ok, result)
    } catch (err: any) {
      setStatus({ status: 'failed', error: err?.message })
      showToast(err?.message || 'Network error', 'error')
      return outcome(false, err?.message || 'Network error')
    }
  }

  /** One decision; `batch` leaves the toast, the page refresh and the action update to decideAll. True when it went through. */
  async function decideAction(
    turnId: string,
    actionId: string,
    decision: 'approve' | 'reject',
    batch = false
  ): Promise<boolean> {
    const conv = convRef.current
    const item = await decide(turnId, actionId, decision, batch)
    if (item && !batch) queueUpdate(conv, [item])
    return !!item?.ok
  }

  /** Every still-proposed change in a turn, one at a time; stops at the first failure. One action update for all. */
  async function decideAll(turnId: string, decision: 'approve' | 'reject') {
    const pending = turns.find(t => t.id === turnId)?.proposedActions?.filter(a => a.status === 'proposed') ?? []
    const conv = convRef.current
    const items: ActionUpdateItem[] = []
    let done = 0
    for (const a of pending) {
      const item = await decide(turnId, a.id, decision, true)
      if (item) items.push(item)
      if (!item?.ok) break
      done++
    }
    if (decision === 'approve' && done) announceAgentChange([...new Set(pending.slice(0, done).map(a => a.kind))])
    if (done) showToast(`${decision === 'approve' ? 'Approved' : 'Rejected'} ${done} of ${pending.length}`, done === pending.length ? 'success' : 'warning')
    queueUpdate(conv, items)
  }

  return {
    apiBase,
    features,
    input,
    setInput,
    loading,
    conversationId,
    info,
    turns,
    setTurns,
    hasMore: older.hasMore,
    loadOlder,
    conversations,
    loadingHistory,
    pendingFile,
    uploading,
    attachmentId,
    fileInputRef,
    onPickFile,
    attachFromDrive,
    clearAttachment,
    loadConversations,
    loadConversation,
    patchConversation,
    deleteConversation,
    setPageContext: (c: PageContext | null) => {
      pageRef.current = c
    },
    reset,
    stop,
    sendMessage,
    queued,
    sendNow,
    editQueued,
    removeQueued,
    retry,
    pick,
    decideAction,
    decideAll,
  }
}

export type AdminAgentChat = ReturnType<typeof useAdminAgentChat>
