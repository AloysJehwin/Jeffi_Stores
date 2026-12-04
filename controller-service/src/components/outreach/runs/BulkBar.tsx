'use client'

import { useState } from 'react'
import { api } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { WF_API } from '../workflows/types'

export type BulkMeta = { key: string; value: string } | null

type Action = { kind: 'rerun'; version: 'original' | 'latest' } | { kind: 'cancel' }
type Result = { count: number; capped: boolean; done?: number; failed?: { runId: string; reason: string }[] }

const ACTIONS: { id: string; label: string; action: Action; verb: string }[] = [
  { id: 'rerun-original', label: 'Re-run from failed node', action: { kind: 'rerun', version: 'original' }, verb: 're-run from the node they failed at, on their own version' },
  { id: 'rerun-latest', label: 'Re-run on latest version', action: { kind: 'rerun', version: 'latest' }, verb: 're-run from the node they failed at, on the latest published version' },
  { id: 'cancel', label: 'Cancel open runs', action: { kind: 'cancel' }, verb: 'cancel' },
]

/**
 * Bulk actions on the runs a filter matches: re-run from the failed node (original or latest version) and cancel, at most 500.
 * Choosing one counts the runs first and asks for confirmation inline; nothing happens before the confirm.
 */
export default function BulkBar({ filters, meta = null, only, label }: { filters: Record<string, string>; meta?: BulkMeta; /** Just "re-run from the failed node", worded by `label`. */ only?: boolean; label?: string }) {
  const canWrite = useCanWrite('ecom_outreach:write')
  const [pick, setPick] = useState<(typeof ACTIONS)[number] | null>(null)
  const [preview, setPreview] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!canWrite) return null
  const body = (a: Action, confirm: boolean) => ({ filters: { ...filters, ...(meta ? { meta } : {}) }, action: a, confirm })

  async function choose(a: (typeof ACTIONS)[number]) {
    setError(null)
    setMessage(null)
    setBusy(true)
    const { ok, data } = await api<Result>(`${WF_API}/runs/bulk`, { method: 'POST', json: body(a.action, false) })
    setBusy(false)
    if (!ok) return setError(data.error || 'Could not count the runs')
    setPick(a)
    setPreview(data)
  }
  async function confirm() {
    if (!pick) return
    setBusy(true)
    const { ok, data } = await api<Result>(`${WF_API}/runs/bulk`, { method: 'POST', json: body(pick.action, true) })
    setBusy(false)
    setPick(null)
    setPreview(null)
    if (!ok) return setError(data.error || 'The bulk action failed')
    const failed = data.failed?.length ?? 0
    setMessage(`${data.done ?? 0} of ${data.count} runs done${failed ? `, ${failed} could not be (${[...new Set(data.failed!.map(f => f.reason))].slice(0, 3).join(', ')})` : ''}${data.capped ? '. More runs match: run it again for the rest.' : ''}`)
  }

  const shown = only ? ACTIONS.slice(0, 1) : ACTIONS
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="bulk-bar">
      {pick && preview ? (
        <span className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirm bulk action">
          <span className="text-foreground">
            {preview.count === 0 ? 'No runs match.' : `${preview.count} run${preview.count === 1 ? '' : 's'} will be ${pick.verb}.${preview.capped ? ' More match; 500 at a time.' : ''}`}
          </span>
          {preview.count > 0 && <FormButton type="button" pending={busy} pendingLabel="Working…" onClick={confirm}>Confirm {preview.count}</FormButton>}
          <FormButton type="button" variant="secondary" disabled={busy} onClick={() => { setPick(null); setPreview(null) }}>Back</FormButton>
        </span>
      ) : (
        shown.map(a => (
          <FormButton key={a.id} type="button" variant="secondary" disabled={busy} onClick={() => choose(a)}>
            {only && label ? label : a.label}
          </FormButton>
        ))
      )}
      {message && <span role="status" className="text-foreground-muted">{message}</span>}
      {error && <span role="alert" className="text-red-600 dark:text-red-400">{error}</span>}
    </div>
  )
}
