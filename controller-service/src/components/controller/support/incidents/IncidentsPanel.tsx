'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Plus, Search, SlidersHorizontal, Siren, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, Kpi } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton } from '@/components/admin/kit/form'
import { InfiniteFooter, type InfiniteControl } from '@/components/admin/kit/infinite'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import {
  INCIDENT_AREAS,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  INCIDENTS_BASE,
  type Incident,
  type IncidentArea,
  type IncidentListResponse,
  type IncidentSeverity,
  type IncidentStatus,
} from '@controller/lib/owner-support/incidents/types'
import { agoText, responseError } from '../text'
import IncidentDetail from './IncidentDetail'
import IncidentForm, { type IncidentDraft } from './IncidentForm'
import IncidentSuggestions from './IncidentSuggestions'
import { areaText, minutesText, SEVERITY_TONE, severityText, STATUS_TONE, statusText } from './labels'

type View = 'open' | IncidentStatus | 'all'
const VIEWS: View[] = ['open', ...INCIDENT_STATUSES, 'all']

const chip = (on: boolean) =>
  `h-7 max-md:h-control shrink-0 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors inline-flex items-center gap-1 ${on ? 'bg-primary-500/15 text-primary-700 dark:text-primary-300' : 'bg-surface-secondary text-foreground-secondary hover:bg-border-default/50'}`

/** Support's Incidents tab: the cards, suggestions, the list with its filters, and one incident when picked. */
export default function IncidentsPanel({ selected, onSelect, onOpenConversation }: { selected: string | null; onSelect: (id: string | null) => void; onOpenConversation: (conversationId: string) => void }) {
  // The list stays laid out under an open incident, so going back finds its filters, pages and scroll as they were.
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div inert={selected ? true : undefined} aria-hidden={selected ? true : undefined} className="flex min-h-0 flex-1 flex-col">
        <IncidentList onSelect={onSelect} />
      </div>
      {selected && (
        <div className="absolute inset-0 z-10 flex flex-col bg-surface-secondary">
          <IncidentDetail id={selected} onBack={() => onSelect(null)} onOpenConversation={onOpenConversation} />
        </div>
      )}
    </div>
  )
}

function IncidentList({ onSelect }: { onSelect: (id: string) => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const tk = useTranslations('admin.kit')
  const canWrite = useCanWrite('support:write')
  const [view, setView] = useState<View>('open')
  const [severity, setSeverity] = useState<IncidentSeverity | ''>('')
  const [area, setArea] = useState<IncidentArea | ''>('')
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [data, setData] = useState<IncidentListResponse | null>(null)
  const [rows, setRows] = useState<Incident[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filters, setFilters] = useState(false)
  const [draft, setDraft] = useState<IncidentDraft | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDq(q.trim()), q ? 300 : 0)
    return () => clearTimeout(timer)
  }, [q])

  const url = useCallback(
    (cursor?: string | null) => {
      const p = new URLSearchParams({ status: view })
      if (severity) p.set('severity', severity)
      if (area) p.set('area', area)
      if (dq) p.set('q', dq)
      if (cursor) p.set('cursor', cursor)
      return `${INCIDENTS_BASE}?${p}`
    },
    [view, severity, area, dq]
  )

  const load = useCallback(async () => {
    const r = await fetch(url()).catch(() => null)
    if (!r?.ok) {
      setError(r ? await responseError(t, r) : t('support.incidents.loadError'))
      return
    }
    const d = (await r.json()) as IncidentListResponse
    setError(null)
    setData(d)
    setRows(d.incidents)
    setNext(d.nextCursor)
  }, [url, t])
  useEffect(() => {
    void load()
  }, [load])
  useLiveRefresh(() => void load())

  const more = async () => {
    if (!next || loadingMore) return
    setLoadingMore(true)
    const r = await fetch(url(next)).catch(() => null)
    const d = r?.ok ? ((await r.json()) as IncidentListResponse) : null
    setLoadingMore(false)
    if (!d) return
    setRows(prev => [...prev, ...d.incidents.filter(x => !prev.some(p => p.id === x.id))])
    setNext(d.nextCursor)
  }
  const control: InfiniteControl = { hasMore: !!next, loadingMore, loadMore: () => void more() }

  const cards = data?.cards
  const filtered = !!(severity || area)
  const chips: { key: string; name: string; value: string; clear: () => void }[] = []
  if (severity) chips.push({ key: 'severity', name: t('support.incidents.form.severity'), value: severityText(t, severity), clear: () => setSeverity('') })
  if (area) chips.push({ key: 'area', name: t('support.incidents.form.area'), value: areaText(t, area), clear: () => setArea('') })
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4 max-md:p-3">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 text-base font-semibold text-foreground">{t('support.incidents.title')}</h2>
          {canWrite && <IconButton icon={Plus} label={t('support.incidents.new')} variant="accent" onClick={() => setDraft({})} />}
        </div>
        <WidgetArea area="console.support.incidents">
          <Kpi key="open" label={t('support.incidents.cards.open')} value={String(cards?.open ?? '—')} sub={cards?.critical ? t('support.incidents.cards.critical', { count: cards.critical }) : undefined} icon={<Siren className="h-4 w-4" aria-hidden />} />
          <Kpi key="answer" label={t('support.incidents.cards.toAnswer')} value={cards ? minutesText(t, cards.answerMinutes) : '—'} sub={t('support.incidents.cards.window')} />
          <Kpi key="fix" label={t('support.incidents.cards.toFix')} value={cards ? minutesText(t, cards.fixMinutes) : '—'} sub={t('support.incidents.cards.window')} />
        </WidgetArea>
        <IncidentSuggestions onCreate={setDraft} />
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label={t('support.incidents.views')} className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto max-md:basis-full">
            {VIEWS.map(v => (
              <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={chip(view === v)}>
                {v === 'open' ? t('support.incidents.viewOpen') : v === 'all' ? t('support.incidents.viewAll') : statusText(t, v)}
                {data?.counts[v] ? <span className="text-foreground-muted">{data.counts[v]}</span> : null}
              </button>
            ))}
          </div>
          <label className="relative min-w-0 basis-56 max-md:flex-1">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder={t('support.incidents.search')}
              aria-label={t('support.incidents.search')}
              className="h-control w-full rounded-lg border border-border-default bg-surface-elevated ps-8 pe-2 text-sm text-foreground placeholder:text-foreground-muted"
            />
          </label>
          {/* The number of filters on shows on the button; each one is a chip below that one tap removes. */}
          <button
            type="button"
            onClick={() => setFilters(true)}
            aria-label={chips.length ? tk('filters.titleCount', { count: chips.length }) : t('support.incidents.filters')}
            title={t('support.incidents.filters')}
            className={`control-md shrink-0 border ${chips.length ? 'gap-1 px-2 border-accent-500/50 bg-accent-500/5 text-accent-600' : 'control-icon border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            {chips.length > 0 && <span className="text-xs font-semibold tabular-nums">{chips.length}</span>}
          </button>
        </div>
        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {chips.map(c => (
              <span key={c.key} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border border-accent-200 bg-accent-50 px-2 py-1 text-xs text-accent-700 dark:border-accent-700 dark:bg-accent-900/20 dark:text-accent-300">
                <span className="truncate">{c.value}</span>
                <button type="button" onClick={c.clear} aria-label={tk('filters.removeNamed', { label: c.name })} className="relative hit-44 shrink-0">
                  <X className="h-3 w-3" aria-hidden />
                </button>
              </span>
            ))}
          </div>
        )}
        {error && <ErrorState title={t('support.incidents.loadError')} body={error} actionNode={<FormButton type="button" variant="secondary" onClick={() => void load()}>{tc('actions.retry')}</FormButton>} bare />}
        {!error && !data && <p className="text-sm text-foreground-muted">{t('support.loading')}</p>}
        {data && rows.length === 0 && (
          <EmptyState
            title={view === 'open' && !dq && !filtered ? t('support.incidents.emptyOpenTitle') : t('support.incidents.emptyTitle')}
            body={view === 'open' && !dq && !filtered ? t('support.incidents.emptyOpenBody') : t('support.incidents.emptyBody')}
          />
        )}
        {rows.length > 0 && (
          <ul className="divide-y divide-border-default overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
            {rows.map(i => (
              <li key={i.id}>
                <button type="button" onClick={() => onSelect(i.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-start hover:bg-surface-secondary max-md:px-3">
                  <span className="min-w-0 flex-1 basis-64">
                    <span className="block truncate text-sm font-medium text-foreground" dir="auto">
                      <span className="text-foreground-muted">#{i.number}</span> {i.title}
                    </span>
                    <span className="block truncate text-xs text-foreground-muted">
                      {areaText(t, i.area)} · {t('support.incidents.list.reports', { count: i.reports })} · {i.ownerName ?? t('support.unassigned')} · {agoText(t, i.updatedAt)}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <Badge tone={SEVERITY_TONE[i.severity]}>{severityText(t, i.severity)}</Badge>
                    <Badge tone={STATUS_TONE[i.status]}>{statusText(t, i.status)}</Badge>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {rows.length > 0 && <InfiniteFooter shown={rows.length} control={control} noun={t('support.incidents.noun')} />}
      </div>
      <Dialog
        open={filters}
        onClose={() => setFilters(false)}
        size="sm"
        title={t('support.incidents.filters')}
        footer={
          <>
            <FormButton type="button" variant="secondary" disabled={!filtered} onClick={() => (setSeverity(''), setArea(''))}>
              {tc('actions.clear')}
            </FormButton>
            <FormButton type="button" onClick={() => setFilters(false)}>
              {t('support.incidents.showResults')}
            </FormButton>
          </>
        }
      >
        <div className="space-y-3">
          <AdminSelect
            id="incident-filter-severity"
            label={t('support.incidents.form.severity')}
            value={severity}
            onChange={v => setSeverity(v as IncidentSeverity | '')}
            options={[{ value: '', label: t('support.incidents.any') }, ...INCIDENT_SEVERITIES.map(s => ({ value: s, label: severityText(t, s) }))]}
          />
          <AdminSelect
            id="incident-filter-area"
            label={t('support.incidents.form.area')}
            value={area}
            onChange={v => setArea(v as IncidentArea | '')}
            options={[{ value: '', label: t('support.incidents.any') }, ...INCIDENT_AREAS.map(a => ({ value: a, label: areaText(t, a) }))]}
          />
        </div>
      </Dialog>
      <IncidentForm open={draft !== null} draft={draft} onClose={() => setDraft(null)} onSaved={d => (setDraft(null), onSelect(d.incident.id))} />
    </div>
  )
}
