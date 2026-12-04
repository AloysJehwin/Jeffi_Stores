'use client'

import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { api, btnGhost, inputCls } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import type { WorkflowRunRow } from '@controller/lib/outreach/workflows/types'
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

/** Approve or reject the step a run waits on (or mark its task done); shown in the run view only while it waits. */
export default function ApprovalBar({ run, onDecided }: { run: Pick<WorkflowRunRow, 'id' | 'status' | 'wait' | 'context'>; onDecided: () => void }) {
  const toast = useActionToast()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const p = pendingApproval(run)
  if (!p) return null

  async function decide(decision: 'approve' | 'reject' | 'done') {
    setBusy(true)
    const { ok, data } = await api(`${WF_API}/runs/${run.id}/decision`, { method: 'POST', json: { nodeId: p!.nodeId, decision, ...(note.trim() ? { note: note.trim() } : {}) } })
    setBusy(false)
    if (!ok) return toast.error(data.error || 'Could not record the decision')
    toast.success(decision === 'approve' ? 'Approved' : decision === 'done' ? 'Marked done' : 'Rejected')
    setNote('')
    onDecided()
  }

  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3" role="group" aria-label={p.task ? 'Task for the team' : 'Approval needed'} data-testid="approval-bar">
      <p className="text-sm font-medium text-foreground">{p.title}</p>
      {p.assignee && <p className="mt-0.5 text-xs text-foreground-muted">For {p.assignee}</p>}
      {p.details && <p className="mt-1 whitespace-pre-wrap text-xs text-foreground-secondary">{p.details}</p>}
      {!p.task && p.needed > 1 && <p className="mt-1 text-xs text-foreground-muted">{p.given} of {p.needed} approvals so far</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input aria-label="Note for the decision" className={`${inputCls} min-w-40 flex-1`} placeholder="Add a note (optional)" disabled={busy} value={note} onChange={e => setNote(e.target.value)} />
        {p.task ? (
          <button type="button" className={btnGhost} disabled={busy} onClick={() => decide('done')}>
            <Check size={14} /> Mark done
          </button>
        ) : (
          <>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => decide('approve')}>
              <Check size={14} /> Approve
            </button>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => decide('reject')}>
              <X size={14} /> Reject
            </button>
          </>
        )}
      </div>
    </div>
  )
}
