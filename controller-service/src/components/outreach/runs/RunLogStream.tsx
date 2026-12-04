'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, when } from '@/components/admin/kit/core'
import { TextInput } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { LOG_KINDS, type LogKind, type WorkflowRunLogRow } from '@controller/lib/outreach/workflows/types'
import { maskPhone } from '@controller/app/(controller)/controller/workflows/shared'

// Not inside an id (a UUID segment can hold 10+ digits).
const PHONE_LIKE = /(?<![\w-])\+?\d{10,14}(?![\w-])/g
const mask = (s: string) => s.replace(PHONE_LIKE, m => maskPhone(m))
const RANK: Record<string, number> = { debug: 0, info: 1, warn: 2, error: 3 }
const LEVELS = [
  { value: 'all', label: 'All levels' },
  { value: 'info', label: 'Info and up' },
  { value: 'warn', label: 'Warnings and up' },
  { value: 'error', label: 'Errors only' },
]
const LEVEL_TONE: Record<string, 'muted' | 'blue' | 'amber' | 'red'> = { debug: 'muted', info: 'blue', warn: 'amber', error: 'red' }

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false })
const dataText = (d: unknown) => (d == null ? '' : mask(JSON.stringify(d, null, 2)))

export default function RunLogStream({ logs, labelOf, live }: { logs: WorkflowRunLogRow[]; labelOf: (nodeId: string) => string; live: boolean }) {
  const [level, setLevel] = useState('all')
  const [kinds, setKinds] = useState<LogKind[]>([])
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  const present = useMemo(() => LOG_KINDS.filter(k => logs.some(l => l.kind === k)), [logs])
  const shown = useMemo(() => {
    const min = level === 'all' ? 0 : RANK[level]
    const needle = q.trim().toLowerCase()
    return logs.filter(l => (RANK[l.level] ?? 1) >= min && (!kinds.length || kinds.includes(l.kind)) && (!needle || l.message.toLowerCase().includes(needle) || dataText(l.data).toLowerCase().includes(needle)))
  }, [logs, level, kinds, q])

  useEffect(() => {
    const el = box.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [shown.length])

  const toggle = (k: LogKind) => setKinds(cur => (cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k]))

  return (
    <Card title="Log" hint={`${shown.length} of ${logs.length} lines`} action={live ? <Badge tone="green">Live</Badge> : undefined}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <AdminSelect ariaLabel="Log level" className="w-40" value={level} onChange={setLevel} options={LEVELS.map(o => ({ value: o.value, label: o.label }))} />
        <TextInput aria-label="Search the log" className="min-w-40 flex-1" placeholder="Search messages and data" value={q} onChange={e => setQ(e.target.value)} />
        {present.map(k => (
          <button key={k} type="button" aria-pressed={kinds.includes(k)} onClick={() => toggle(k)} className={`rounded-full border px-2 py-0.5 text-[11px] ${kinds.includes(k) ? 'border-accent-500 bg-accent-500/10 text-foreground' : 'border-border-default text-foreground-muted'}`}>
            {k}
          </button>
        ))}
      </div>
      <div
        ref={box}
        role="log"
        aria-label="Run log"
        className="max-h-[420px] space-y-1 overflow-auto"
        onScroll={e => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
      >
        {shown.length === 0 && <p className="text-sm text-foreground-muted">No log lines.</p>}
        {shown.map(l => (
          <div key={l.id} className="rounded border border-border-default px-2 py-1 text-xs" data-testid="log-line">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-foreground-muted">{time(l.created_at)}</span>
              <Badge tone={LEVEL_TONE[l.level] ?? 'muted'}>{l.level}</Badge>
              <Badge tone="muted">{l.kind}</Badge>
              {l.node_id && <span className="text-foreground-secondary">{labelOf(l.node_id)}</span>}
              <span className="min-w-0 break-words text-foreground">{mask(l.message)}</span>
              {l.duration_ms != null && <span className="ml-auto text-foreground-muted">{l.duration_ms} ms</span>}
            </div>
            {l.data != null && (
              <details className="mt-1">
                <summary className="cursor-pointer text-foreground-muted">Data</summary>
                <pre className="mt-1 max-h-48 overflow-auto rounded bg-surface-secondary p-2 text-[11px] text-foreground">{dataText(l.data)}</pre>
              </details>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}
