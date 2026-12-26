'use client'

import { useEffect, useRef, useState } from 'react'
import { Copy, ExternalLink, Loader2, Radio, Square } from 'lucide-react'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import type { WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { WF_API } from '../types'

type Bases = { webhook: string; webhookTest: string; form: string; formTest: string; chat?: string }
type Listen = { listening: boolean; sample: { at?: string } | null; base?: Bases }

const POLL_MS = 1500
const LISTEN_MS = 120_000

const clean = (p: unknown) => String(p ?? '').trim().replace(/^\/+|\/+$/g, '')
const opts = (n: WorkflowNode) => (n.config?.options && typeof n.config.options === 'object' ? (n.config.options as Record<string, unknown>) : {})

/** The path a Webhook or Form Trigger node answers on (the node id when none is set), as the server matches it. */
export const triggerPath = (n: WorkflowNode): string => (n.type === 'core.formTrigger' ? clean(opts(n).path) : clean(n.config?.path)) || n.id

export const hasTriggerPanel = (n: WorkflowNode) => n.type === 'core.webhook' || n.type === 'core.formTrigger'

export const isChatTrigger = (n: WorkflowNode) => n.type === 'core.chatTrigger'
/** The enabled Chat Trigger the editor's chat runs from. */
export const chatTriggerOf = (nodes: WorkflowNode[]) => nodes.find(n => isChatTrigger(n) && !n.disabled)
/** True when the Chat Trigger is the only enabled trigger: Execute workflow then opens the chat, as in n8n. */
export const onlyChatTrigger = (nodes: WorkflowNode[]) => {
  const trig = nodes.filter(n => !n.disabled && nodeSpec(n.type)?.trigger)
  return trig.length === 1 && isChatTrigger(trig[0])
}

/** The Chat Trigger's public address (when public); the editor's chat tests it. */
export function ChatUrlPanel({ workflowId, node }: { workflowId: string; node: WorkflowNode }) {
  const [base, setBase] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void api<Listen>(`${WF_API}/${workflowId}/listen`).then(r => r.ok && alive && setBase(r.data.base?.chat ?? null))
    return () => {
      alive = false
    }
  }, [workflowId])
  const pub = node.config?.public === true
  const hosted = node.config?.mode !== 'webhook'
  const url = base ? `${base}${workflowId}/${node.id}` : ''
  return (
    <div className="space-y-3 rounded-lg border border-border-default bg-surface-secondary p-3" data-testid="chat-url-panel">
      {pub ? (
        <>
          <span className="text-xs font-semibold text-foreground">Chat URL</span>
          <div className="flex items-center gap-2">
            <code dir="ltr" className="min-w-0 flex-1 truncate rounded bg-surface px-2 py-1 font-mono text-[11px] text-foreground" title={url} data-testid="chat-url">
              {url || '…'}
            </code>
            <button type="button" className={btnGhost} aria-label="Copy URL" disabled={!url} onClick={() => void navigator.clipboard?.writeText(url)}>
              <Copy size={14} aria-hidden />
            </button>
            {hosted && url && (
              <a className={btnGhost} href={url} target="_blank" rel="noreferrer" aria-label="Open chat">
                <ExternalLink size={14} aria-hidden />
              </a>
            )}
          </div>
          <p className="text-[11px] text-foreground-muted">
            {hosted ? 'The chat page answers once the workflow is published and active.' : 'Your chat widget posts { action: "sendMessage", sessionId, chatInput } here once the workflow is active.'} To test the draft, use Open chat on the canvas.
          </p>
        </>
      ) : (
        <p className="text-[11px] text-foreground-muted">Only the editor&apos;s chat reaches this trigger: use Open chat on the canvas. Turn on Make Chat Publicly Available for a chat page or an embedded widget.</p>
      )}
    </div>
  )
}

/**
 * n8n's trigger panel for the Webhook and Form Trigger nodes: the test and production addresses, and "Listen for test event",
 * which waits for one call to the test address and then runs the node with it.
 */
export default function TriggerPanel({ workflowId, node, readOnly, busy, onSave, onExecute }: {
  workflowId: string
  node: WorkflowNode
  readOnly?: boolean
  busy: boolean
  /** Saves the draft first: the test address is matched against the saved draft. */
  onSave?: () => Promise<boolean>
  onExecute: () => void
}) {
  const form = node.type === 'core.formTrigger'
  const [which, setWhich] = useState<'test' | 'production'>('test')
  const [bases, setBases] = useState<Bases | null>(null)
  const [listening, setListening] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    void api<Listen>(`${WF_API}/${workflowId}/listen`).then(r => r.ok && alive.current && r.data.base && setBases(r.data.base))
    return () => {
      alive.current = false
      if (timer.current) clearTimeout(timer.current)
    }
  }, [workflowId])

  const path = triggerPath(node)
  const base = bases ? (form ? (which === 'test' ? bases.formTest : bases.form) : which === 'test' ? bases.webhookTest : bases.webhook) : null
  const url = base ? `${base}${path}` : ''
  const method = form ? 'GET' : String(node.config?.httpMethod ?? 'GET').toUpperCase()

  const stop = async (msg: string | null) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setListening(false)
    setNote(msg)
    await api(`${WF_API}/${workflowId}/listen`, { method: 'DELETE' })
  }

  const listen = async () => {
    setNote(null)
    if (onSave && !(await onSave())) return setNote('Save the workflow first')
    const r = await api<Listen>(`${WF_API}/${workflowId}/listen`, { method: 'POST' })
    if (!r.ok) return setNote(r.data.error || 'Could not start listening')
    const before = r.data.sample?.at ?? null
    const end = Date.now() + LISTEN_MS
    setListening(true)
    const poll = async () => {
      if (!alive.current) return
      const s = await api<Listen>(`${WF_API}/${workflowId}/listen`)
      if (!alive.current) return
      const at = s.ok ? (s.data.sample?.at ?? null) : null
      if (at && at !== before) {
        setListening(false)
        timer.current = null
        onExecute()
        return
      }
      if (!s.ok || !s.data.listening || Date.now() > end) return void stop('No call came in. Listen again to retry.')
      timer.current = setTimeout(poll, POLL_MS)
    }
    timer.current = setTimeout(poll, POLL_MS)
  }

  return (
    <div className="space-y-3 rounded-lg border border-border-default bg-surface-secondary p-3" data-testid="trigger-panel">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-foreground">{form ? 'Form URLs' : 'Webhook URLs'}</span>
        <div className="ms-auto">
          <SegmentedControl ariaLabel="Address" value={which} onChange={setWhich} options={[{ value: 'test', label: 'Test URL' }, { value: 'production', label: 'Production URL' }]} />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="shrink-0 rounded bg-surface px-2 py-1 font-mono text-[11px] font-semibold text-foreground">{method}</span>
        <code dir="ltr" className="min-w-0 flex-1 truncate rounded bg-surface px-2 py-1 font-mono text-[11px] text-foreground" title={url} data-testid="trigger-url">
          {url || '…'}
        </code>
        <button type="button" className={btnGhost} aria-label="Copy URL" disabled={!url} onClick={() => void navigator.clipboard?.writeText(url)}>
          <Copy size={14} aria-hidden />
        </button>
        {form && url && (
          <a className={btnGhost} href={url} target="_blank" rel="noreferrer" aria-label="Open form">
            <ExternalLink size={14} aria-hidden />
          </a>
        )}
      </div>
      <p className="text-[11px] text-foreground-muted">
        {which === 'test'
          ? `Click "Listen for test event", then ${form ? 'open and submit the form' : `send a ${method} request to this address`}. The call runs this node and shows its data.`
          : 'Calls to this address start the published workflow once it is active. Executions appear in the run history.'}
      </p>
      {which === 'test' && !readOnly && (
        <div className="flex items-center gap-2">
          {listening ? (
            <>
              <span className="flex items-center gap-1.5 text-xs text-foreground" data-testid="trigger-listening">
                <Loader2 size={14} className="animate-spin" aria-hidden /> Listening for a test event…
              </span>
              <button type="button" className={`${btnGhost} ms-auto`} onClick={() => void stop(null)}>
                <Square size={14} aria-hidden /> Stop listening
              </button>
            </>
          ) : (
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => void listen()}>
              <Radio size={14} aria-hidden /> Listen for test event
            </button>
          )}
        </div>
      )}
      {note && <p className="text-[11px] text-foreground-muted">{note}</p>}
    </div>
  )
}
