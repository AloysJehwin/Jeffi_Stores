'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge } from '@/components/admin/kit/core'
import { TextInput } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { LOG_KINDS, type LogKind, type WorkflowRunLogRow } from '@controller/lib/outreach/workflows/types'
import { maskPhone } from '@controller/app/(controller)/controller/workflows/shared'
import { useRunText } from './run-text'

// Not inside an id (a UUID segment can hold 10+ digits).
const PHONE_LIKE = /(?<![\w-])\+?\d{10,14}(?![\w-])/g
const mask = (s: string) => s.replace(PHONE_LIKE, m => maskPhone(m))
const RANK: Record<string, number> = { debug: 0, info: 1, warn: 2, error: 3 }
// `label` is a key under runs.log.
// i18n-keys: controller.workflows.runs.log.*
const LEVELS = [
  { value: 'all', label: 'allLevels' },
  { value: 'info', label: 'infoUp' },
  { value: 'warn', label: 'warnUp' },
  { value: 'error', label: 'errorsOnly' },
]
const LEVEL_TONE: Record<string, 'muted' | 'blue' | 'amber' | 'red'> = { debug: 'muted', info: 'blue', warn: 'amber', error: 'red' }

const dataText = (d: unknown) => (d == null ? '' : mask(JSON.stringify(d, null, 2)))

export default function RunLogStream({ logs, labelOf, live }: { logs: WorkflowRunLogRow[]; labelOf: (nodeId: string) => string; live: boolean }) {
  const tr = useTranslations('controller.workflows.runs')
  const rt = useRunText()
  const f = createFormatters(useLocale())
  const time = (iso: string) => f.date(iso, { hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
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
    <Card title={tr('log.title')} hint={tr('log.lines', { shown: shown.length, total: logs.length })} action={live ? <Badge tone="green">{tr('log.live')}</Badge> : undefined}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <AdminSelect ariaLabel={tr('log.levelAria')} className="w-40" value={level} onChange={setLevel} options={LEVELS.map(o => ({ value: o.value, label: tr(`log.${o.label}`) }))} />
        <TextInput aria-label={tr('log.searchAria')} className="min-w-40 flex-1" placeholder={tr('log.searchPlaceholder')} value={q} onChange={e => setQ(e.target.value)} />
        {present.map(k => (
          <button key={k} type="button" aria-pressed={kinds.includes(k)} onClick={() => toggle(k)} className={`h-control rounded-full border px-3 text-[11px] ${kinds.includes(k) ? 'border-accent-500 bg-accent-500/10 text-foreground' : 'border-border-default text-foreground-muted'}`}>
            {rt.logKind(k)}
          </button>
        ))}
      </div>
      <div
        ref={box}
        dir="ltr"
        role="log"
        aria-label={tr('log.aria')}
        className="max-h-[420px] space-y-1 overflow-auto"
        onScroll={e => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
      >
        {shown.length === 0 && <p className="text-sm text-foreground-muted">{tr('log.empty')}</p>}
        {shown.map(l => (
          <div key={l.id} className="rounded border border-border-default px-2 py-1 text-xs" data-testid="log-line">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-foreground-muted">{time(l.created_at)}</span>
              <Badge tone={LEVEL_TONE[l.level] ?? 'muted'}>{rt.logLevel(l.level)}</Badge>
              <Badge tone="muted">{rt.logKind(l.kind)}</Badge>
              {l.node_id && <span className="min-w-0 break-words text-foreground-secondary">{labelOf(l.node_id)}</span>}
              <span className="min-w-0 break-words text-foreground">{mask(l.message)}</span>
              {l.duration_ms != null && <span className="ms-auto text-foreground-muted">{tr('log.ms', { ms: l.duration_ms })}</span>}
            </div>
            {l.data != null && (
              <details className="mt-1">
                <summary className="cursor-pointer text-foreground-muted max-md:relative max-md:hit-44">{tr('log.data')}</summary>
                <pre dir="ltr" className="mt-1 max-h-48 overflow-auto rounded bg-surface-secondary p-2 text-[11px] text-foreground">{dataText(l.data)}</pre>
              </details>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}
