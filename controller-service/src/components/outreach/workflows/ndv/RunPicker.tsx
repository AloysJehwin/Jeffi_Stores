'use client'

import { useEffect, useState } from 'react'
import { api } from '@/components/admin/kit/core'
import AdminSelect from '@/components/admin/AdminSelect'
import { WF_API } from '../types'

interface RunItem {
  id: string
  status: string
  source: string
  startedAt: string
  test?: boolean
}

const when = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** Which run the data panel and the live previews read: the latest test run by default, or any of the last 20. */
export default function RunPicker({ workflowId, runId, onChange }: { workflowId: string; runId: string | null; onChange: (runId: string | null) => void }) {
  const [runs, setRuns] = useState<RunItem[]>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    void api<{ runs: RunItem[] }>(`${WF_API}/${workflowId}/sample?list=1`).then(({ ok, data }) => {
      if (!live) return
      setFailed(!ok)
      if (ok) setRuns(data.runs ?? [])
    })
    return () => {
      live = false
    }
  }, [workflowId])
  return (
    <div className="space-y-1">
      <AdminSelect
        ariaLabel="Run"
        label="Data from"
        className="w-full"
        value={runId ?? ''}
        onChange={v => onChange(v || null)}
        options={[{ value: '', label: 'Latest test run' }, ...runs.map(r => ({ value: r.id, label: `${when(r.startedAt)} · ${r.status} · ${r.test ? 'test' : r.source}` }))]}
      />
      {failed && <p role="alert" className="text-[11px] text-foreground-muted">Runs not available</p>}
    </div>
  )
}
