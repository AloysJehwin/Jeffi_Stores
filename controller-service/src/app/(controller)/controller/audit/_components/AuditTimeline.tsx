'use client'

import { Fragment, useCallback, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useExportRows } from '@/components/admin/export/export-rows'
import { InfiniteFooter, useServerPages } from '@/components/admin/kit/infinite'
import { Sk } from '@/components/admin/kit/skeleton'
import { EmptyState } from '@/components/admin/kit/states'
import { humanize } from '@/components/admin/kit/status'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'
import { PLATFORM_AUDIT_ACTOR_KINDS, PLATFORM_AUDIT_KEY, PLATFORM_AUDIT_SOURCES, type PlatformAuditActorKind } from '@/lib/filters/fields/platform-audit'
import type { AuditDetail, AuditDiff, AuditRow } from '@controller/lib/audit/queries'
import { loadAuditEvent, loadAuditPage } from '../actions'

// The platform timeline: the server's first page, later pages from loadAuditPage as the list scrolls (the URL is
// never touched), and a row expands in place to its diff, metadata and request (full IP, loaded on demand).

const ACTION_LABELS: Record<string, string> = {
  step_ok: 'Step done',
  step_error: 'Step failed',
  step_warning: 'Step warning',
  step_skipped: 'Step skipped',
  login: 'Sign in',
  logout: 'Sign out',
}

export const actionLabel = (a: string) => ACTION_LABELS[a] ?? humanize(a)

export function actionTone(a: string): Tone {
  if (/delete|reject|error|revoke|remove|lock$/.test(a)) return 'red'
  if (/warning|permission|export|import|takeover|request_access/.test(a)) return 'amber'
  if (/create|approve|_ok$|recharge|login|unlock/.test(a)) return 'green'
  if (a === 'update' || a === 'debit' || a === 'adjustment') return 'blue'
  return 'muted'
}

const IST_TIME = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false })
const IST_DAY = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })
const IST_FULL = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium' })

const KIND_TONE: Record<PlatformAuditActorKind, Tone> = { controller: 'blue', store_admin: 'muted', owner: 'green', system: 'muted' }

export function ActorKind({ kind }: { kind: PlatformAuditActorKind }) {
  return <span className={badgeCls(KIND_TONE[kind] ?? 'muted')}>{PLATFORM_AUDIT_ACTOR_KINDS[kind] ?? kind}</span>
}

const storeLabel = (r: Pick<AuditRow, 'tenant'>) => (r.tenant === 'platform' ? 'Platform' : r.tenant)

/** A diff or metadata value as text: labels first, objects as JSON. */
export function showValue(v: unknown, label?: string): string {
  if (label) return label
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

type Detail = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; data: AuditDetail | null }

export interface AuditTimelineProps {
  rows: AuditRow[]
  total: number
  capped: boolean
  pageSize: number
  /** The list's canonical query (with its default window), passed back to the page loader. */
  query: string
  /** Set when no dates were picked: the trail shows only this many recent days. */
  windowDays: number | null
}

export default function AuditTimeline({ rows: first, total, capped, pageSize, query, windowDays }: AuditTimelineProps) {
  const loadPage = useCallback((p: number) => loadAuditPage(query, p), [query])
  const { rows, shown, control } = useServerPages({ rows: first, page: 1, total, rowKey: r => r.id, loadPage, pageSize, pageHref: () => '' })
  useExportRows(PLATFORM_AUDIT_KEY, rows.map(r => r.id))
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const [details, setDetails] = useState<Record<string, Detail>>({})

  const fetchDetail = useCallback(async (id: string) => {
    setDetails(d => ({ ...d, [id]: { status: 'loading' } }))
    try {
      const data = await loadAuditEvent(id)
      setDetails(d => ({ ...d, [id]: { status: 'ready', data } }))
    } catch (e) {
      setDetails(d => ({ ...d, [id]: { status: 'error', error: e instanceof Error && e.message ? e.message : 'Could not load this event' } }))
    }
  }, [])

  const toggle = (id: string) => {
    const opening = !open.has(id)
    setOpen(prev => {
      const n = new Set(prev)
      if (opening) n.add(id)
      else n.delete(id)
      return n
    })
    if (opening && (!details[id] || details[id].status === 'error')) void fetchDetail(id)
  }

  const count = capped ? `${total.toLocaleString('en-IN')}+` : total.toLocaleString('en-IN')
  const note = (
    <p className="text-xs text-foreground-muted">
      <span className="font-medium text-foreground">{count}</span> {total === 1 ? 'event' : 'events'}
      {windowDays ? ` in the last ${windowDays} days. Pick dates to look further back.` : '.'}
    </p>
  )

  if (!rows.length)
    return (
      <div className="space-y-2">
        {note}
        <EmptyState title="No events" body={windowDays ? `Nothing matched in the last ${windowDays} days. Widen the dates or clear filters.` : 'Nothing matched these filters.'} />
      </div>
    )

  return (
    <div className="space-y-2">
      {note}
      <div className="overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-default bg-surface-secondary/50 text-left text-xs text-foreground-muted">
                <th className="w-8 px-2 py-2.5">
                  <span className="sr-only">Expand</span>
                </th>
                <th className="px-3 py-2.5 font-medium">When</th>
                <th className="hidden px-3 py-2.5 font-medium lg:table-cell">Source</th>
                <th className="px-3 py-2.5 font-medium">Actor</th>
                <th className="px-3 py-2.5 font-medium">Action</th>
                <th className="px-3 py-2.5 font-medium">Summary</th>
                <th className="hidden px-3 py-2.5 font-medium md:table-cell">Store</th>
                <th className="hidden px-3 py-2.5 font-medium xl:table-cell">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {rows.map(r => {
                const isOpen = open.has(r.id)
                const at = new Date(r.at)
                const nFields = r.fields ? r.fields.split(', ').length : 0
                return (
                  <Fragment key={r.id}>
                    <tr onClick={() => toggle(r.id)} className={`cursor-pointer align-top transition-colors hover:bg-surface-secondary/40 ${isOpen ? 'bg-surface-secondary/30' : ''}`}>
                      <td className="px-2 py-2.5">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-controls={`audit-${r.id}`}
                          aria-label={isOpen ? 'Hide details' : 'Show details'}
                          onClick={e => {
                            e.stopPropagation()
                            toggle(r.id)
                          }}
                          className="control-xs control-icon text-foreground-muted hover:text-foreground"
                        >
                          <ChevronRight className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-90 text-accent-600' : ''}`} />
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums" title={IST_FULL.format(at)}>
                        <div className="text-foreground">{IST_TIME.format(at)}</div>
                        <div className="text-xs text-foreground-muted">{IST_DAY.format(at)}</div>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-2.5 text-xs text-foreground-secondary lg:table-cell">{PLATFORM_AUDIT_SOURCES[r.source] ?? r.source}</td>
                      <td className="max-w-[16rem] px-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-foreground" title={r.actor}>{r.actor}</span>
                          {r.actor !== PLATFORM_AUDIT_ACTOR_KINDS[r.actor_kind] && <ActorKind kind={r.actor_kind} />}
                        </div>
                        {r.actor_email && r.actor_email !== r.actor && <div className="truncate text-xs text-foreground-muted" title={r.actor_email}>{r.actor_email}</div>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className={badgeCls(actionTone(r.action))}>{actionLabel(r.action)}</span>
                      </td>
                      <td className="min-w-[16rem] px-3 py-2.5">
                        <div className="text-foreground">{r.summary}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground-muted">
                          <span>
                            {humanize(r.entity_type)}
                            {r.entity_id ? <span className="font-mono" title={r.entity_id}> · {r.entity_id.length > 40 ? `${r.entity_id.slice(0, 40)}…` : r.entity_id}</span> : null}
                          </span>
                          {nFields > 0 && <span className={badgeCls('muted')}>{nFields === 1 ? '1 field' : `${nFields} fields`}</span>}
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-2.5 md:table-cell" title={r.tenant_name ?? undefined}>
                        <span className="text-foreground-secondary">{storeLabel(r)}</span>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-2.5 font-mono text-xs text-foreground-muted xl:table-cell">{r.ip_masked ?? '—'}</td>
                    </tr>
                    {isOpen && (
                      <tr id={`audit-${r.id}`} className="bg-surface-secondary/20">
                        <td colSpan={8} className="px-4 py-4 sm:px-6">
                          <EventDetail row={r} detail={details[r.id] ?? { status: 'loading' }} onRetry={() => fetchDetail(r.id)} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
      <InfiniteFooter shown={shown} control={control} noun="events" />
    </div>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-2 py-1 text-xs">
      <dt className="text-foreground-muted">{label}</dt>
      <dd className="min-w-0 break-words text-foreground">{children}</dd>
    </div>
  )
}

function DiffTable({ diff }: { diff: AuditDiff }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border-default">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-surface-secondary/50 text-left text-foreground-muted">
            <th className="px-3 py-2 font-medium">Field</th>
            <th className="px-3 py-2 font-medium">From</th>
            <th className="px-3 py-2 font-medium">To</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-default">
          {Object.entries(diff).map(([field, d]) => (
            <tr key={field} className="align-top">
              <td className="whitespace-nowrap px-3 py-2 font-medium text-foreground">{humanize(field)}</td>
              <td className="max-w-xs break-words px-3 py-2 text-red-600 line-through decoration-red-500/40 dark:text-red-400">{showValue(d?.from, d?.fromLabel)}</td>
              <td className="max-w-xs break-words px-3 py-2 text-green-700 dark:text-green-400">{showValue(d?.to, d?.toLabel)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function EventDetail({ row, detail, onRetry }: { row: AuditRow; detail: Detail; onRetry: () => void }) {
  if (detail.status === 'loading')
    return (
      <div className="space-y-2" aria-busy="true">
        <Sk className="h-4 w-1/3" />
        <Sk className="h-4 w-2/3" />
        <Sk className="h-4 w-1/2" />
      </div>
    )
  if (detail.status === 'error')
    return (
      <div role="alert" className="flex items-center gap-3 text-sm text-red-600 dark:text-red-400">
        <span>{detail.error}</span>
        <button type="button" onClick={onRetry} className="control-xs border border-red-500/40 hover:bg-red-500/10">
          Retry
        </button>
      </div>
    )
  const data = detail.data
  if (!data) return <p className="text-sm text-foreground-muted">This event is no longer available.</p>
  const meta = data.metadata ? Object.entries(data.metadata) : []
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">Changes</h3>
        {data.diff ? <DiffTable diff={data.diff} /> : <p className="text-sm text-foreground-muted">No field changes recorded.</p>}
        {meta.length > 0 && (
          <>
            <h3 className="pt-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">Metadata</h3>
            <dl className="divide-y divide-border-default rounded-lg border border-border-default px-3">
              {meta.map(([k, v]) => (
                <Fact key={k} label={humanize(k)}>
                  {v && typeof v === 'object' ? <pre className="max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[11px]">{JSON.stringify(v, null, 2)}</pre> : showValue(v)}
                </Fact>
              ))}
            </dl>
          </>
        )}
      </section>
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">Event</h3>
        <dl className="divide-y divide-border-default rounded-lg border border-border-default px-3">
          <Fact label="When">{IST_FULL.format(new Date(row.at))} IST</Fact>
          <Fact label="Source">{PLATFORM_AUDIT_SOURCES[row.source] ?? row.source}</Fact>
          <Fact label="Actor">
            {row.actor_email && row.actor_email !== row.actor ? `${row.actor} (${row.actor_email})` : row.actor} · {PLATFORM_AUDIT_ACTOR_KINDS[row.actor_kind] ?? row.actor_kind}
          </Fact>
          <Fact label="Record">
            {humanize(row.entity_type)}
            {row.entity_id ? <span className="font-mono"> · {row.entity_id}</span> : null}
          </Fact>
          <Fact label="Store">{row.tenant_name ? `${row.tenant_name} (${storeLabel(row)})` : storeLabel(row)}</Fact>
          <Fact label="IP address">
            <span className="font-mono">{data.ip ?? '—'}</span>
          </Fact>
          {data.user_agent && <Fact label="User agent">{data.user_agent}</Fact>}
          <Fact label="Event ID">
            <span className="font-mono">{row.id}</span>
          </Fact>
        </dl>
      </section>
    </div>
  )
}
