'use client'

import { useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api, btnGhost } from '@/components/admin/kit/core'
import { TextArea, TextInput } from '@/components/admin/kit/form'
import { useActionToast } from '@/components/admin/kit/toast'
import type { WorkflowRunRow } from '@controller/lib/outreach/workflows/types'
import { portName } from './graph-utils'
import { WF_API } from './types'

export interface PendingApproval {
  nodeId: string
  title: string
  details: string
  needed: number
  given: number
  /** Set for an Assign a task node: the staff action is "Mark done", not approve or reject. */
  task?: true
  assignee?: string
}

/** The approval or task a run is parked on (a Human approval or Assign a task node waiting for 'approval.decided'), or null. */
export function pendingApproval(run: Pick<WorkflowRunRow, 'status' | 'wait' | 'context'>): PendingApproval | null {
  if (run.status !== 'waiting' || run.wait?.event !== 'approval.decided') return null
  const o = (run.context?.nodes?.[run.wait.nodeId] ?? {}) as { title?: unknown; details?: unknown; approvalsNeeded?: unknown; approvals?: unknown; task?: unknown; assignee?: unknown }
  const task = o.task === true
  return {
    nodeId: run.wait.nodeId,
    title: typeof o.title === 'string' && o.title ? o.title : task ? 'Task for the team' : 'Approval needed',
    details: typeof o.details === 'string' ? o.details : '',
    needed: Number(o.approvalsNeeded) || 1,
    given: Array.isArray(o.approvals) ? o.approvals.length : 0,
    ...(task ? { task: true as const } : {}),
    ...(task && typeof o.assignee === 'string' && o.assignee ? { assignee: o.assignee } : {}),
  }
}

type BarRun = Pick<WorkflowRunRow, 'id' | 'status' | 'wait' | 'context'> & { is_dry?: boolean }

/** What a person does at the step a run waits on: approve or reject it, mark its task done, or (a dry run) simulate its event. Shown only while it waits. */
export default function ApprovalBar({ run, onDecided }: { run: BarRun; onDecided: () => void }) {
  if (run.is_dry && run.status === 'waiting' && run.wait && run.wait.event !== 'approval.decided') return <SimulateBar runId={run.id} onDone={onDecided} />
  return <ApprovalPanel run={run} onDecided={onDecided} />
}

interface SimulateInfo {
  nodeId: string
  label: string
  event: string
  ports: string[]
}

/** A dry run parked on a step that would wait for something real: one button per exit of that step, and an optional JSON payload as the event's data. */
function SimulateBar({ runId, onDone }: { runId: string; onDone: () => void }) {
  const toast = useActionToast()
  const tw = useTranslations('controller.workflows')
  const [info, setInfo] = useState<SimulateInfo | null>(null)
  const [payload, setPayload] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    api<SimulateInfo>(`${WF_API}/runs/${runId}/simulate`).then(({ ok, data }) => live && ok && setInfo(data))
    return () => {
      live = false
    }
  }, [runId])
  if (!info) return null

  // A WhatsApp reply's other exits are the message's own button titles.
  const portText = (port: string) => (info.event === 'whatsapp.reply' && port !== 'timeout' && port !== 'reply' ? port : portName(undefined, port, tw))

  async function simulate(port: string) {
    let body: Record<string, unknown> | undefined
    if (payload.trim()) {
      try {
        const v = JSON.parse(payload)
        if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object')
        body = v as Record<string, unknown>
      } catch {
        return toast.error(tw('approval.badPayload'))
      }
    }
    setBusy(true)
    const { ok, data } = await api(`${WF_API}/runs/${runId}/simulate`, { method: 'POST', json: { nodeId: info!.nodeId, port, ...(body ? { payload: body } : {}) } })
    setBusy(false)
    if (!ok) return toast.error(data.error || tw('approval.simulateFailed'))
    toast.success(tw('approval.simulated', { port: portText(port) }))
    setPayload('')
    onDone()
  }

  return (
    <div className="break-words rounded-lg border border-sky-500/40 bg-sky-500/10 p-3" role="group" aria-label={tw('approval.simulateGroup')} data-testid="simulate-bar">
      <p className="text-sm font-medium text-foreground">{tw('approval.dryRunWaiting', { label: info.label, event: info.event })}</p>
      <p className="mt-0.5 text-xs text-foreground-muted">{tw('approval.nothingSent')}</p>
      <TextArea aria-label={tw('approval.payload')} className="mt-2 min-h-16 font-mono text-xs" placeholder={tw('approval.payloadPlaceholder')} disabled={busy} value={payload} onChange={e => setPayload(e.target.value)} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {info.ports.map(p => (
          <button key={p} type="button" className={`${btnGhost} min-w-0 max-w-full`} title={tw('approval.simulate', { port: portText(p) })} disabled={busy} onClick={() => simulate(p)}>
            <span className="truncate">{tw('approval.simulate', { port: portText(p) })}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Approve or reject the step a run waits on (or mark its task done). */
function ApprovalPanel({ run, onDecided }: { run: BarRun; onDecided: () => void }) {
  const toast = useActionToast()
  const tw = useTranslations('controller.workflows')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const p = pendingApproval(run)
  if (!p) return null
  const saved = (run.context?.nodes?.[p.nodeId] as { title?: unknown } | undefined)?.title
  const fallback = p.task ? tw('approval.taskTitle') : tw('approval.title')

  async function decide(decision: 'approve' | 'reject' | 'done') {
    setBusy(true)
    const { ok, data } = await api(`${WF_API}/runs/${run.id}/decision`, { method: 'POST', json: { nodeId: p!.nodeId, decision, ...(note.trim() ? { note: note.trim() } : {}) } })
    setBusy(false)
    if (!ok) return toast.error(data.error || tw('approval.decideFailed'))
    toast.success(decision === 'approve' ? tw('approval.approved') : decision === 'done' ? tw('approval.markedDone') : tw('approval.rejected'))
    setNote('')
    onDecided()
  }

  return (
    <div className="break-words rounded-lg border border-amber-500/40 bg-amber-500/10 p-3" role="group" aria-label={fallback} data-testid="approval-bar">
      <p className="text-sm font-medium text-foreground">{typeof saved === 'string' && saved ? p.title : fallback}</p>
      {p.assignee && <p className="mt-0.5 text-xs text-foreground-muted">{tw('approval.assignedTo', { assignee: p.assignee })}</p>}
      {p.details && <p className="mt-1 whitespace-pre-wrap text-xs text-foreground-secondary">{p.details}</p>}
      {!p.task && p.needed > 1 && <p className="mt-1 text-xs text-foreground-muted">{tw('approval.progress', { given: p.given, needed: p.needed })}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <TextInput aria-label={tw('approval.note')} className="min-w-40 flex-1" placeholder={tw('approval.notePlaceholder')} disabled={busy} value={note} onChange={e => setNote(e.target.value)} />
        {p.task ? (
          <button type="button" className={btnGhost} disabled={busy} onClick={() => decide('done')}>
            <Check size={14} /> {tw('approval.markDone')}
          </button>
        ) : (
          <>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => decide('approve')}>
              <Check size={14} /> {tw('approval.approve')}
            </button>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => decide('reject')}>
              <X size={14} /> {tw('approval.reject')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
