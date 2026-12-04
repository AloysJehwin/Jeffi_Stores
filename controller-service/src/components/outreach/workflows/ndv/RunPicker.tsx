'use client'

import { useEffect, useState } from 'react'
import { api, inputCls } from '@/components/admin/kit/core'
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
    <label className="flex items-center gap-1.5 text-[11px] text-foreground-muted">
      Data from
      <select aria-label="Run" className={`${inputCls} !h-7 !w-auto min-w-0 flex-1 !py-0 text-[11px]`} value={runId ?? ''} onChange={e => onChange(e.target.value || null)}>
        <option value="">Latest test run</option>
        {runs.map(r => (
          <option key={r.id} value={r.id}>
            {when(r.startedAt)} · {r.status} · {r.test ? 'test' : r.source}
          </option>
        ))}
      </select>
      {failed && <span role="alert">Runs not available</span>}
    </label>
  )
}
