'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight, Pin } from 'lucide-react'
import { api, Badge, when } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import IconButton from '@/components/ui/IconButton'
import type { WorkflowGraph, WorkflowRunLogRow, WorkflowStepRow } from '@controller/lib/outreach/workflows/types'
import { maskPhone } from '@controller/app/(controller)/controller/workflows/shared'
import { WF_API, type WorkflowDetail } from '../workflows/types'
import CallTranscript, { callIdOf } from './CallTranscript'

// Not inside an id (a UUID segment can hold 10+ digits).
const PHONE_LIKE = /(?<![\w-])\+?\d{10,14}(?![\w-])/g
const mask = (s: string) => s.replace(PHONE_LIKE, m => maskPhone(m))
const STEP_TONE: Record<string, 'green' | 'red' | 'amber' | 'blue' | 'muted'> = { ok: 'green', error: 'red', waiting: 'amber', blocked: 'amber', skipped: 'muted' }

const Json = ({ label, v }: { label: string; v: unknown }) =>
  v == null || (typeof v === 'object' && !Object.keys(v as object).length) ? null : (
    <div>
      <p className="text-[11px] font-medium text-foreground-muted">{label}</p>
      <pre className="max-h-48 overflow-auto rounded bg-surface-secondary p-2 text-[11px] text-foreground">{mask(JSON.stringify(v, null, 2))}</pre>
    </div>
  )

const secs = (s: WorkflowStepRow) => (s.finished_at ? `${Math.max(0, (new Date(s.finished_at).getTime() - new Date(s.started_at).getTime()) / 1000).toFixed(1)}s` : 'running')

// Which calls each step shows. A call step has a waiting row and a resumed one, so a call goes on the later row; its
// ring-backs carry the dialling step's seq.
function callsByStep(steps: WorkflowStepRow[], callLines: WorkflowRunLogRow[]): Map<string, string[]> {
  const owner = new Map<string, string>()
  for (const s of steps) {
    if (s.node_type !== 'call.place') continue
    const logged = s.seq == null ? [] : callLines.filter(l => l.seq === s.seq).map(l => callIdOf(l.data))
    for (const id of [callIdOf(s.output), ...logged]) if (id) owner.set(id, s.id)
  }
  const out = new Map<string, string[]>()
  for (const [callId, stepId] of owner) out.set(stepId, [...(out.get(stepId) ?? []), callId])
  return out
}

export default function RunTimeline({ steps, logs, graph, workflowId, runId, finished = false }: { steps: WorkflowStepRow[]; logs: WorkflowRunLogRow[]; graph: WorkflowGraph | null; workflowId: string; runId: string; finished?: boolean }) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [notes, setNotes] = useState<Record<string, { text: string; bad?: boolean }>>({})
  const [pinning, setPinning] = useState<string | null>(null)

  const callLines = logs.filter(l => l.kind === 'call')
  const calls = callsByStep(steps, callLines)
  const labelOf = (id: string) => graph?.nodes.find(n => n.id === id)?.label?.trim() || id
  const toggle = (id: string) => setOpen(cur => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n })

  async function pin(s: WorkflowStepRow) {
    setPinning(s.id)
    const say = (text: string, bad?: boolean) => setNotes(n => ({ ...n, [s.id]: { text, bad } }))
    const got = await api<WorkflowDetail>(`${WF_API}/${workflowId}`)
    if (!got.ok) { setPinning(null); return say(got.data.error || 'Could not load the workflow', true) }
    const draft = got.data.workflow.draft_graph as WorkflowGraph | undefined
    const i = draft?.nodes.findIndex(n => n.id === s.node_id) ?? -1
    if (!draft || i < 0) { setPinning(null); return say('This node is not in the draft any more', true) }
    const nodes = draft.nodes.map((n, j) => (j === i ? { ...n, pinned: { port: s.port ?? 'out', output: s.output ?? {}, runId, pinnedAt: new Date().toISOString() } } : n))
    const saved = await api(`${WF_API}/${workflowId}`, { method: 'PATCH', json: { graph: { ...draft, nodes } } })
    setPinning(null)
    say(saved.ok ? 'Pinned: test runs use this output instead of running the node.' : saved.data.error || 'Could not pin the output', !saved.ok)
  }

  return (
    <Card title="Timeline" hint={`${steps.length} step${steps.length === 1 ? '' : 's'}`}>
      <ol className="space-y-2" aria-label="Step timeline">
        {steps.length === 0 && <li className="text-sm text-foreground-muted">No steps yet.</li>}
        {steps.map(s => {
          const stepCalls = calls.get(s.id) ?? []
          // Call steps start open; the set holds what was toggled.
          const isOpen = open.has(s.id) !== (stepCalls.length > 0)
          const lines = logs.filter(l => l.kind !== 'call' && (s.seq != null && l.seq != null ? l.seq === s.seq : l.seq == null && l.node_id === s.node_id))
          const note = notes[s.id]
          return (
            <li key={s.id} className="rounded-lg border border-border-default p-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${labelOf(s.node_id)}`} onClick={() => toggle(s.id)} className="text-foreground-muted">
                  {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                <span className="font-medium text-foreground">{labelOf(s.node_id)}</span>
                <span className="text-xs text-foreground-muted">{s.node_type}</span>
                {/* A wait the run never came back to (cancelled, failed, timed out). */}
                {finished && (s.status === 'waiting' || s.status === 'blocked') ? <Badge tone="muted">stopped</Badge> : <Badge tone={STEP_TONE[s.status] ?? 'muted'}>{s.status}</Badge>}
                {s.port && <span className="text-xs text-foreground-muted">→ {s.port}</span>}
                {s.attempt > 1 && <span className="text-xs text-foreground-muted">attempt {s.attempt}</span>}
                <span className="ml-auto text-xs text-foreground-muted">{when(s.started_at)} · {secs(s)}</span>
              </div>
              {s.error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{s.error}</p>}
              {isOpen && (
                <div className="mt-2 space-y-2">
                  {stepCalls.map(id => (
                    <CallTranscript key={id} callId={id} lines={callLines.filter(l => callIdOf(l.data) === id)} live={!finished} />
                  ))}
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Json label="Input" v={s.input} />
                    <Json label="Output" v={s.output} />
                  </div>
                  {s.error && <p className="text-xs text-red-600 dark:text-red-400">Error: {s.error}</p>}
                  {lines.length > 0 && (
                    <div>
                      <p className="text-[11px] font-medium text-foreground-muted">Log</p>
                      <ul className="space-y-0.5 text-xs">
                        {lines.map(l => (
                          <li key={l.id} className="text-foreground-secondary"><span className="text-foreground-muted">{l.level} · {l.kind}</span> {mask(l.message)}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {s.status === 'ok' && (
                    <div className="flex items-center gap-2">
                      <IconButton icon={Pin} label="Pin this output" size="sm" busy={pinning === s.id} onClick={() => pin(s)} />
                      {note && <span className={`text-xs ${note.bad ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>{note.text}</span>}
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
