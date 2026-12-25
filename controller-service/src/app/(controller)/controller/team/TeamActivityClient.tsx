'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { RefreshCw } from 'lucide-react'
import { createFormatters } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { btnGhost } from '@/components/admin/kit/core'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { useLiveRefresh } from '@/lib/client/live-refresh'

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

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const daysAgo = (n: number) => ymd(new Date(Date.now() - n * 86400000))
const TIME: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }
const DAY: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }
const STAMP: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }

// members: the team (from the page); initialMember: preselected from the Access tab's link.
export default function TeamActivityClient({ members, initialMember }: { members: Member[]; initialMember: string | null }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const f = createFormatters(locale)
  const [system, setSystem] = useState<'all' | System>('all')
  const [member, setMember] = useState(initialMember && members.some(m => m.id === initialMember) ? initialMember : '')
  const [from, setFrom] = useState(daysAgo(30))
  const [to, setTo] = useState(ymd(new Date()))
  const [rows, setRows] = useState<ActivityRow[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [sources, setSources] = useState<SourceRow[]>([])
  const [loading, setLoading] = useState(true)
  // A first page in flight (a filter change), not a scroll page: the old rows stay, dimmed.
  const [fresh, setFresh] = useState(true)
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
      if (!cursor) {
        setError(null)
        setFresh(true)
      }
      try {
        const r = await fetch(url(cursor), { credentials: 'include' })
        const d = await r.json().catch(() => ({}))
        if (id !== seq.current) return
        if (!r.ok) {
          setError(d.error || t('team.activity.loadFailed'))
          setNext(null)
          if (!cursor) setRows([])
          return
        }
        setRows(prev => (cursor ? [...prev, ...d.events] : d.events))
        setNext(d.nextCursor ?? null)
        setSources(d.sources ?? [])
      } catch {
        if (id === seq.current) {
          setError(t('team.activity.loadFailed'))
          if (!cursor) setRows([])
        }
      } finally {
        if (id === seq.current) {
          busy.current = false
          setLoading(false)
          setFresh(false)
        }
      }
    },
    [url, t]
  )

  // Filters changed: start again from the newest.
  useEffect(() => {
    setNext(null)
    load(null)
  }, [load])

  // A live refresh reads the newest page again: new events go on top, older pages stay as loaded.
  useLiveRefresh(async () => {
    if (busy.current) return
    const id = seq.current
    const r = await fetch(url(null), { credentials: 'include' }).catch(() => null)
    const d = r?.ok ? await r.json().catch(() => null) : null
    if (!d?.events || id !== seq.current || busy.current) return
    const head: ActivityRow[] = d.events
    const onePage = rows.length <= head.length || !head.length
    if (onePage) {
      setRows(head)
      setNext(d.nextCursor ?? null)
    } else {
      const ids = new Set(head.map(e => e.id))
      const oldest = head[head.length - 1].occurred_at
      setRows(prev => [...head, ...prev.filter(e => !ids.has(e.id) && e.occurred_at < oldest)])
    }
    setSources(d.sources ?? [])
  })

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

  // The heading names its day in full, so it is also the group key.
  const groups = useMemo(() => {
    const out: { label: string; rows: ActivityRow[] }[] = []
    const { date } = createFormatters(locale)
    for (const r of rows) {
      const label = date(r.occurred_at, DAY)
      const last = out[out.length - 1]
      if (last?.label === label) last.rows.push(r)
      else out.push({ label, rows: [r] })
    }
    return out
  }, [rows, locale])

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

  const SYSTEM: StatusMap = {
    github: { label: 'GitHub', tone: 'muted' },
    azure: { label: 'Azure', tone: 'blue' },
    aws: { label: 'AWS', tone: 'amber' },
    devcreds: { label: t('team.activity.devCredentials'), tone: 'green' },
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground-muted">{t('team.activity.intro')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          ariaLabel={t('team.activity.system')}
          value={system}
          onChange={setSystem}
          options={[
            { value: 'all', label: t('team.activity.all') },
            { value: 'github', label: 'GitHub' },
            { value: 'azure', label: 'Azure' },
            { value: 'aws', label: 'AWS' },
            { value: 'devcreds', label: t('team.activity.devCreds') },
          ]}
        />
        <AdminSelect value={member} onChange={setMember} options={[{ value: '', label: t('team.activity.allMembers') }, ...members.map(m => ({ value: m.id, label: m.name || m.email }))]} ariaLabel={t('team.memberColumn')} className="min-w-0 max-w-full" />
        <DatePicker value={from} onChange={setFrom} max={to || undefined} aria-label={t('team.activity.fromDate')} />
        <DatePicker value={to} onChange={setTo} min={from || undefined} aria-label={t('team.activity.toDate')} />
        <IconButton icon={RefreshCw} label={t('team.refresh')} onClick={() => load(null)} />
      </div>

      {bySystem.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-muted" aria-label={t('team.activity.sources')}>
          {bySystem.map(([sys, s]) => (
            <li key={sys} title={s.errors.join('\n') || undefined} className="min-w-0 [overflow-wrap:anywhere]">
              {s.run ? t('team.activity.refreshed', { system: SYSTEM[sys].label, time: f.date(s.run, STAMP) }) : t('team.activity.neverRefreshed', { system: SYSTEM[sys].label })}
              {s.errors.length > 0 && <span className="ms-1 text-red-600 dark:text-red-400">{s.errors.length === 1 ? s.errors[0] : t('team.activity.sourcesFailed', { count: s.errors.length })}</span>}
            </li>
          ))}
        </ul>
      )}

      <ListBusy nav={false} busy={fresh && rows.length > 0}>
        {error && !rows.length ? (
          <ErrorState body={error} actionNode={<button type="button" className={btnGhost} onClick={() => load(null)}>{t('team.retry')}</button>} />
        ) : !rows.length && !loading ? (
          <EmptyState title={t('team.activity.emptyTitle')} body={t('team.activity.emptyBody')} />
        ) : (
          <div className="space-y-4">
            {groups.map(g => (
              <section key={g.label} aria-label={g.label}>
                <h3 className="mb-1 text-xs font-medium text-foreground-muted">{g.label}</h3>
                <ul className="divide-y divide-border-default rounded-xl border border-border-default bg-surface-elevated">
                  {g.rows.map(r => (
                    <li key={r.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2 text-sm">
                      <span className="w-14 shrink-0 pt-0.5 text-xs tabular-nums text-foreground-muted">{f.date(r.occurred_at, TIME)}</span>
                      <StatusBadge status={r.system} map={SYSTEM} />
                      <span className="w-40 shrink-0 truncate font-medium text-foreground" title={r.user_email}>{r.user_name || r.user_email}</span>
                      <div className="min-w-0 flex-1 basis-48">
                        <div className="break-words text-foreground">{r.summary}</div>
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
            {error && <p role="alert" className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>}
            {loading && <p className="text-sm text-foreground-muted">{t('team.activity.loading')}</p>}
            {next && <div ref={sentinel} aria-hidden="true" className="h-4" />}
          </div>
        )}
      </ListBusy>
    </div>
  )
}
