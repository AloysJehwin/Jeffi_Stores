'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight, Pin } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api, Badge } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import IconButton from '@/components/ui/IconButton'
import type { WorkflowGraph, WorkflowRunLogRow, WorkflowStepRow } from '@controller/lib/outreach/workflows/types'
import { maskPhone } from '@controller/app/(controller)/controller/workflows/shared'
import { portName } from '../workflows/graph-utils'
import { useNodeText } from '../workflows/node-text'
import { WF_API, type WorkflowDetail } from '../workflows/types'
import CallTranscript, { callIdOf } from './CallTranscript'
import { useRunText } from './run-text'

// Not inside an id (a UUID segment can hold 10+ digits).
const PHONE_LIKE = /(?<![\w-])\+?\d{10,14}(?![\w-])/g
const mask = (s: string) => s.replace(PHONE_LIKE, m => maskPhone(m))
const STEP_TONE: Record<string, 'green' | 'red' | 'amber' | 'blue' | 'muted'> = { ok: 'green', error: 'red', waiting: 'amber', blocked: 'amber', skipped: 'muted' }

const Json = ({ label, v }: { label: string; v: unknown }) =>
  v == null || (typeof v === 'object' && !Object.keys(v as object).length) ? null : (
    <div>
      <p className="text-[11px] font-medium text-foreground-muted">{label}</p>
      <pre dir="ltr" className="max-h-48 overflow-auto rounded bg-surface-secondary p-2 text-[11px] text-foreground">{mask(JSON.stringify(v, null, 2))}</pre>
    </div>
  )

const secs = (s: WorkflowStepRow) => (s.finished_at ? Math.max(0, (new Date(s.finished_at).getTime() - new Date(s.started_at).getTime()) / 1000).toFixed(1) : null)

// The steps that dial: the Phone Call node (its other operations carry no callId of their own) and the retired Call.
const DIALS = new Set(['phone_call', 'call.place'])

// Which calls each step shows. A call step has a waiting row and a resumed one, so a call goes on the later row; its
// ring-backs carry the dialling step's seq.
function callsByStep(steps: WorkflowStepRow[], callLines: WorkflowRunLogRow[]): Map<string, string[]> {
  const owner = new Map<string, string>()
  for (const s of steps) {
    if (!DIALS.has(s.node_type)) continue
    const logged = s.seq == null ? [] : callLines.filter(l => l.seq === s.seq).map(l => callIdOf(l.data))
    for (const id of [callIdOf(s.output), ...logged]) if (id) owner.set(id, s.id)
  }
  const out = new Map<string, string[]>()
  for (const [callId, stepId] of owner) out.set(stepId, [...(out.get(stepId) ?? []), callId])
  return out
}

export default function RunTimeline({ steps, logs, graph, workflowId, runId, finished = false }: { steps: WorkflowStepRow[]; logs: WorkflowRunLogRow[]; graph: WorkflowGraph | null; workflowId: string; runId: string; finished?: boolean }) {
  const tr = useTranslations('controller.workflows.runs')
  const tw = useTranslations('controller.workflows')
  const rt = useRunText()
  const nt = useNodeText()
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [notes, setNotes] = useState<Record<string, { text: string; bad?: boolean }>>({})
  const [pinning, setPinning] = useState<string | null>(null)

  const callLines = logs.filter(l => l.kind === 'call')
  const calls = callsByStep(steps, callLines)
  const nodeOf = (id: string) => graph?.nodes.find(n => n.id === id)
  const labelOf = (id: string) => {
    const n = nodeOf(id)
    return n?.label?.trim() ? nt.name(n.type, n.label) : id
  }
  const took = (s: WorkflowStepRow) => {
    const seconds = secs(s)
    return seconds == null ? tr('stillRunning') : tr('duration.seconds', { seconds })
  }
  const toggle = (id: string) => setOpen(cur => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n })

  async function pin(s: WorkflowStepRow) {
    setPinning(s.id)
    const say = (text: string, bad?: boolean) => setNotes(n => ({ ...n, [s.id]: { text, bad } }))
    const got = await api<WorkflowDetail>(`${WF_API}/${workflowId}`)
    if (!got.ok) { setPinning(null); return say(got.data.error || tr('timeline.loadWorkflowFailed'), true) }
    const draft = got.data.workflow.draft_graph as WorkflowGraph | undefined
    const i = draft?.nodes.findIndex(n => n.id === s.node_id) ?? -1
    if (!draft || i < 0) { setPinning(null); return say(tr('timeline.nodeGone'), true) }
    const nodes = draft.nodes.map((n, j) => (j === i ? { ...n, pinned: { port: s.port ?? 'out', output: s.output ?? {}, runId, pinnedAt: new Date().toISOString() } } : n))
    const saved = await api(`${WF_API}/${workflowId}`, { method: 'PATCH', json: { graph: { ...draft, nodes } } })
    setPinning(null)
    say(saved.ok ? tr('timeline.pinned') : saved.data.error || tr('timeline.pinFailed'), !saved.ok)
  }

  return (
    <Card title={tr('timeline.title')} hint={tr('timeline.steps', { count: steps.length })}>
      <ol className="space-y-2" aria-label={tr('timeline.aria')}>
        {steps.length === 0 && <li className="text-sm text-foreground-muted">{tr('noSteps')}</li>}
        {steps.map(s => {
          const stepCalls = calls.get(s.id) ?? []
          // Call steps start open; the set holds what was toggled.
          const isOpen = open.has(s.id) !== (stepCalls.length > 0)
          const lines = logs.filter(l => l.kind !== 'call' && (s.seq != null && l.seq != null ? l.seq === s.seq : l.seq == null && l.node_id === s.node_id))
          const note = notes[s.id]
          return (
            <li key={s.id} className="rounded-lg border border-border-default p-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <button type="button" aria-expanded={isOpen} aria-label={isOpen ? tr('timeline.collapse', { name: labelOf(s.node_id) }) : tr('timeline.expand', { name: labelOf(s.node_id) })} onClick={() => toggle(s.id)} className="shrink-0 text-foreground-muted">
                  {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                <span className="min-w-0 break-words font-medium text-foreground">{labelOf(s.node_id)}</span>
                <span className="min-w-0 break-all text-xs text-foreground-muted">{s.node_type}</span>
                {/* A wait the run never came back to (cancelled, failed, timed out). */}
                {finished && (s.status === 'waiting' || s.status === 'blocked') ? <Badge tone="muted">{tr('timeline.stopped')}</Badge> : <Badge tone={STEP_TONE[s.status] ?? 'muted'}>{rt.stepStatus(s.status)}</Badge>}
                {s.port && <span className="min-w-0 break-words text-xs text-foreground-muted">→ {portName(nodeOf(s.node_id), s.port, tw)}</span>}
                {s.attempt > 1 && <span className="text-xs text-foreground-muted">{tr('timeline.attempt', { attempt: s.attempt })}</span>}
                <span className="ms-auto text-xs text-foreground-muted">{rt.when(s.started_at)} · {took(s)}</span>
              </div>
              {s.error && <p className="mt-1 break-words text-xs text-red-600 dark:text-red-400">{s.error}</p>}
              {isOpen && (
                <div className="mt-2 space-y-2">
                  {stepCalls.map(id => (
                    <CallTranscript key={id} callId={id} lines={callLines.filter(l => callIdOf(l.data) === id)} live={!finished} />
                  ))}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Json label={tr('input')} v={s.input} />
                    <Json label={tr('output')} v={s.output} />
                  </div>
                  {s.error && <p className="break-words text-xs text-red-600 dark:text-red-400">{tr('timeline.error', { error: s.error })}</p>}
                  {lines.length > 0 && (
                    <div>
                      <p className="text-[11px] font-medium text-foreground-muted">{tr('timeline.log')}</p>
                      <ul className="space-y-0.5 break-words text-xs">
                        {lines.map(l => (
                          <li key={l.id} className="text-foreground-secondary"><span className="text-foreground-muted">{rt.logLevel(l.level)} · {rt.logKind(l.kind)}</span> {mask(l.message)}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {s.status === 'ok' && (
                    <div className="flex items-center gap-2">
                      <IconButton icon={Pin} label={tr('timeline.pin')} busy={pinning === s.id} onClick={() => pin(s)} />
                      {note && <span className={`min-w-0 break-words text-xs ${note.bad ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>{note.text}</span>}
                    </div>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </Card>
  )
}
