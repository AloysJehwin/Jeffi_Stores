'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import Select from '@/components/ui/Select'
import DatePicker from '@/components/ui/DatePicker'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { btnGhost } from '@/components/admin/kit/core'

type System = 'github' | 'azure' | 'aws' | 'devcreds'
interface ActivityRow {
  id: string
  user_id: string
  user_email: string
  user_name: string | null
  system: System
  occurred_at: string
  actor: string
  action: string
  target: string | null
  summary: string
  source_ip: string | null
}
interface SourceRow {
  system: System
  source: string
  last_event_at: string | null
  last_run_at: string | null
  last_error: string | null
}
interface Member {
  id: string
  email: string
  name: string | null
}

const SYSTEM: StatusMap = {
  github: { label: 'GitHub', tone: 'muted' },
  azure: { label: 'Azure', tone: 'blue' },
  aws: { label: 'AWS', tone: 'amber' },
  devcreds: { label: 'Dev credentials', tone: 'green' },
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const daysAgo = (n: number) => ymd(new Date(Date.now() - n * 86400000))
const time = (v: string) => new Date(v).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
const dayLabel = (v: string) => new Date(v).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const dayKey = (v: string) => ymd(new Date(v))
const stamp = (v: string | null) => (v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never')

// members: the team (from the page); initialMember: preselected from the Access tab's link.
export default function TeamActivityClient({ members, initialMember }: { members: Member[]; initialMember: string | null }) {
  const [system, setSystem] = useState<'all' | System>('all')
  const [member, setMember] = useState(initialMember && members.some(m => m.id === initialMember) ? initialMember : '')
  const [from, setFrom] = useState(daysAgo(30))
  const [to, setTo] = useState(ymd(new Date()))
  const [rows, setRows] = useState<ActivityRow[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [sources, setSources] = useState<SourceRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  const busy = useRef(false)
  const sentinel = useRef<HTMLDivElement | null>(null)

  const url = useCallback(
    (cursor?: string | null) => {
      const q = new URLSearchParams()
      if (system !== 'all') q.set('system', system)
      if (member) q.set('userId', member)
      if (from) q.set('from', new Date(`${from}T00:00:00`).toISOString())
      if (to) q.set('to', new Date(`${to}T23:59:59.999`).toISOString())
      if (cursor) q.set('cursor', cursor)
      return `/api/controller/team/activity?${q.toString()}`
    },
    [system, member, from, to]
  )

  const load = useCallback(
    async (cursor?: string | null) => {
      const id = ++seq.current
      busy.current = true
      setLoading(true)
      if (!cursor) setError(null)
      try {
        const r = await fetch(url(cursor), { credentials: 'include' })
        const d = await r.json().catch(() => ({}))
        if (id !== seq.current) return
        if (!r.ok) {
          setError(d.error || 'Could not load activity')
          setNext(null)
          return
        }
        setRows(prev => (cursor ? [...prev, ...d.events] : d.events))
        setNext(d.nextCursor ?? null)
        setSources(d.sources ?? [])
      } catch {
        if (id === seq.current) setError('Could not load activity')
      } finally {
        if (id === seq.current) {
          busy.current = false
          setLoading(false)
        }
      }
    },
    [url]
  )

  // Filters changed: start again from the newest.
  useEffect(() => {
    setRows([])
    setNext(null)
    load(null)
  }, [load])

  // The sentinel under the list loads the next page when it scrolls into view.
  useEffect(() => {
    const el = sentinel.current
    if (!el || !next || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting) && !busy.current) load(next)
    })
    io.observe(el)
    return () => io.disconnect()
  }, [next, load, rows.length])

  const groups = useMemo(() => {
    const out: { key: string; label: string; rows: ActivityRow[] }[] = []
    for (const r of rows) {
      const key = dayKey(r.occurred_at)
      const last = out[out.length - 1]
      if (last?.key === key) last.rows.push(r)
      else out.push({ key, label: dayLabel(r.occurred_at), rows: [r] })
    }
    return out
  }, [rows])

  const bySystem = useMemo(() => {
    const out = new Map<System, { run: string | null; errors: string[] }>()
    for (const s of sources) {
      const cur = out.get(s.system) ?? { run: null, errors: [] }
      if (s.last_run_at && (!cur.run || s.last_run_at > cur.run)) cur.run = s.last_run_at
      if (s.last_error) cur.errors.push(`${s.source}: ${s.last_error}`)
      out.set(s.system, cur)
    }
    return [...out.entries()]
  }, [sources])

  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground-muted">What team members did in GitHub, Azure and AWS, and their dev credential use. Only people managed here are shown.</p>
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          ariaLabel="System"
          value={system}
          onChange={setSystem}
          options={[
            { value: 'all', label: 'All' },
            { value: 'github', label: 'GitHub' },
            { value: 'azure', label: 'Azure' },
            { value: 'aws', label: 'AWS' },
            { value: 'devcreds', label: 'Dev creds' },
          ]}
        />
        <Select value={member} onChange={setMember} options={[{ value: '', label: 'All members' }, ...members.map(m => ({ value: m.id, label: m.name || m.email }))]} aria-label="Member" />
        <DatePicker value={from} onChange={setFrom} max={to || undefined} aria-label="From date" />
        <DatePicker value={to} onChange={setTo} min={from || undefined} aria-label="To date" />
        <IconButton icon={RefreshCw} label="Refresh" onClick={() => load(null)} />
      </div>

      {bySystem.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-muted" aria-label="Sources">
          {bySystem.map(([sys, s]) => (
            <li key={sys} title={s.errors.join('\n') || undefined}>
              {SYSTEM[sys].label}: refreshed {stamp(s.run)}
              {s.errors.length > 0 && <span className="ml-1 text-red-600 dark:text-red-400">{s.errors.length === 1 ? s.errors[0] : `${s.errors.length} sources failed`}</span>}
            </li>
          ))}
        </ul>
      )}

      {error && !rows.length ? (
        <ErrorState body={error} actionNode={<button type="button" className={btnGhost} onClick={() => load(null)}>Retry</button>} />
      ) : !rows.length && !loading ? (
        <EmptyState title="No activity" body="The activity cron refreshes every 30 minutes once the GitHub, Azure and AWS connectors are live. Nothing matches these filters yet." />
      ) : (
        <div className="space-y-4">
          {groups.map(g => (
            <section key={g.key} aria-label={g.label}>
              <h3 className="mb-1 text-xs font-medium text-foreground-muted">{g.label}</h3>
              <ul className="divide-y divide-border-default rounded-xl border border-border-default bg-surface-elevated">
                {g.rows.map(r => (
                  <li key={r.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    <span className="w-14 shrink-0 pt-0.5 text-xs tabular-nums text-foreground-muted">{time(r.occurred_at)}</span>
                    <StatusBadge status={r.system} map={SYSTEM} />
                    <span className="w-40 shrink-0 truncate font-medium text-foreground" title={r.user_email}>{r.user_name || r.user_email}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-foreground">{r.summary}</div>
                      {(r.target || r.source_ip) && (
                        <div className="break-all text-xs text-foreground-muted">
                          {r.target}
                          {r.target && r.source_ip ? ' · ' : ''}
                          {r.source_ip}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          {loading && <p className="text-sm text-foreground-muted">Loading activity...</p>}
          {next && <div ref={sentinel} aria-hidden="true" className="h-4" />}
        </div>
      )}
    </div>
  )
}
