'use client'

import { Fragment, useCallback, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters, type Formatters } from '@jeffi/i18n'
import { ChevronRight } from 'lucide-react'
import { useExportRows } from '@/components/admin/export/export-rows'
import { InfiniteFooter, useServerPages } from '@/components/admin/kit/infinite'
import { useIsMobile } from '@/hooks/useIsMobile'
import { Sk } from '@/components/admin/kit/skeleton'
import { EmptyState } from '@/components/admin/kit/states'
import { humanize } from '@/components/admin/kit/status'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import { PLATFORM_AUDIT_ACTOR_KINDS, PLATFORM_AUDIT_KEY, PLATFORM_AUDIT_SOURCES, type PlatformAuditActorKind } from '@/lib/filters/fields/platform-audit'
import type { AuditDetail, AuditDiff, AuditRow } from '@controller/lib/audit/queries'
import { auditSummaryText } from '@/lib/admin/audit-summary'
import { loadAuditEvent, loadAuditPage } from '../actions'
import Ltr from '@/components/ui/Ltr'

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

const ACTION_KEY: Record<string, string> = { step_ok: 'stepOk', step_error: 'stepError', step_warning: 'stepWarning', step_skipped: 'stepSkipped', login: 'login', logout: 'logout' }
const KIND_KEY: Record<PlatformAuditActorKind, string> = { controller: 'controller', store_admin: 'storeAdmin', owner: 'owner', system: 'system' }

// i18n-keys: controller.console.audit.actions.*
// i18n-keys: controller.console.audit.actorKinds.*
// i18n-keys: controller.console.audit.sources.*
const actionText = (t: Translate, a: string) => (ACTION_KEY[a] ? t(`audit.actions.${ACTION_KEY[a]}`) : actionLabel(a))
const kindText = (t: Translate, kind: PlatformAuditActorKind) => (KIND_KEY[kind] ? t(`audit.actorKinds.${KIND_KEY[kind]}`) : kind)
const sourceText = (t: Translate, source: keyof typeof PLATFORM_AUDIT_SOURCES) => (t.has(`audit.sources.${source}`) ? t(`audit.sources.${source}`) : (PLATFORM_AUDIT_SOURCES[source] ?? source))

export function actionTone(a: string): Tone {
  if (/delete|reject|error|revoke|remove|lock$/.test(a)) return 'red'
  if (/warning|permission|export|import|takeover|request_access/.test(a)) return 'amber'
  if (/create|approve|_ok$|recharge|login|unlock/.test(a)) return 'green'
  if (a === 'update' || a === 'debit' || a === 'adjustment') return 'blue'
  return 'muted'
}

// IST, via createFormatters.
const IST_TIME: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
const IST_DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
const IST_FULL: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'medium' }

const KIND_TONE: Record<PlatformAuditActorKind, Tone> = { controller: 'blue', store_admin: 'muted', owner: 'green', system: 'muted' }

export function ActorKind({ kind }: { kind: PlatformAuditActorKind }) {
  const t = useTranslations('controller.console')
  return <span className={badgeCls(KIND_TONE[kind] ?? 'muted')}>{kindText(t, kind)}</span>
}

const storeLabel = (t: Translate, r: Pick<AuditRow, 'tenant'>) => (r.tenant === 'platform' ? t('audit.platform') : r.tenant)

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
  const t = useTranslations('controller.console')
  const fmt = createFormatters(useLocale())
  const loadPage = useCallback((p: number) => loadAuditPage(query, p), [query])
  const { rows, shown, control } = useServerPages({ rows: first, page: 1, total, rowKey: r => r.id, loadPage, pageSize, pageHref: () => '' })
  useExportRows(PLATFORM_AUDIT_KEY, rows.map(r => r.id))
  const phone = useIsMobile()
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const [details, setDetails] = useState<Record<string, Detail>>({})

  const fetchDetail = useCallback(async (id: string) => {
    setDetails(d => ({ ...d, [id]: { status: 'loading' } }))
    try {
      const data = await loadAuditEvent(id)
      setDetails(d => ({ ...d, [id]: { status: 'ready', data } }))
    } catch (e) {
      setDetails(d => ({ ...d, [id]: { status: 'error', error: e instanceof Error && e.message ? e.message : t('audit.loadError') } }))
    }
  }, [t])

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
  const b = (chunks: ReactNode) => <span className="font-medium text-foreground">{chunks}</span>
  const note = (
    <p className="text-xs text-foreground-muted">
      {windowDays ? t.rich('audit.noteDays', { b, count, total, days: windowDays }) : t.rich('audit.note', { b, count, total })}
    </p>
  )

  if (!rows.length)
    return (
      <div className="space-y-2">
        {note}
        <EmptyState title={t('audit.noEvents')} body={windowDays ? t('audit.emptyDays', { days: windowDays }) : t('audit.emptyFiltered')} />
      </div>
    )

  const summary = (r: AuditRow) => {
    const nFields = r.fields ? r.fields.split(', ').length : 0
    return (
      <>
        <span className="block text-foreground [overflow-wrap:anywhere]">{auditSummaryText(t, { action: r.action, entity_type: r.entity_type, summary: r.summary, metadata: r.i18n ? { i18n: r.i18n } : null })}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground-muted">
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {humanize(r.entity_type)}
            {r.entity_id ? <span className="font-mono" title={r.entity_id}> · {r.entity_id.length > 40 ? `${r.entity_id.slice(0, 40)}…` : r.entity_id}</span> : null}
          </span>
          {nFields > 0 && <span className={badgeCls('muted')}>{t('audit.fields', { count: nFields })}</span>}
        </span>
      </>
    )
  }

  // Phones: one card per event, what happened first; the card is the tap that opens its detail.
  if (phone)
    return (
      <div className="space-y-2">
        {note}
        <ul className="divide-y divide-border-default overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
          {rows.map(r => {
            const isOpen = open.has(r.id)
            const at = new Date(r.at)
            return (
              <li key={r.id} className={isOpen ? 'bg-surface-secondary' : undefined}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`audit-${r.id}`}
                  onClick={() => toggle(r.id)}
                  className="flex min-h-11 w-full items-start gap-2 px-3 py-3 text-start text-sm"
                >
                  <ChevronRight className={`mt-0.5 h-4 w-4 shrink-0 text-foreground-muted transition-transform ${isOpen ? 'rotate-90 text-accent-600' : ''}`} />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className={badgeCls(actionTone(r.action))}>{actionText(t, r.action)}</span>
                      <span className="shrink-0 text-xs tabular-nums text-foreground-muted" title={fmt.date(at, IST_FULL)}>
                        {fmt.date(at, IST_TIME)} · {fmt.date(at, IST_DAY)}
                      </span>
                    </span>
                    <span className="block">{summary(r)}</span>
                    <span className="flex min-w-0 items-center gap-1.5 text-xs text-foreground-secondary">
                      <span className="truncate" title={r.actor_email ?? r.actor}>{r.actor}</span>
                      <span aria-hidden>·</span>
                      <span className="truncate" title={r.tenant_name ?? undefined}>{storeLabel(t, r)}</span>
                    </span>
                  </span>
                </button>
                {isOpen && (
                  <div id={`audit-${r.id}`} className="px-3 pb-4">
                    <EventDetail row={r} detail={details[r.id] ?? { status: 'loading' }} fmt={fmt} onRetry={() => fetchDetail(r.id)} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <InfiniteFooter shown={shown} control={control} noun={t('audit.footerNoun')} />
      </div>
    )

  return (
    <div className="space-y-2">
      {note}
      <div className="overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-default bg-surface-secondary/50 text-start text-xs text-foreground-muted">
                <th className="w-8 px-2 py-2.5">
                  <span className="sr-only">{t('audit.expand')}</span>
                </th>
                <th className="px-3 py-2.5 font-medium">{t('audit.columns.when')}</th>
                <th className="hidden px-3 py-2.5 font-medium lg:table-cell">{t('audit.columns.source')}</th>
                <th className="px-3 py-2.5 font-medium">{t('audit.columns.actor')}</th>
                <th className="px-3 py-2.5 font-medium">{t('audit.columns.action')}</th>
                <th className="px-3 py-2.5 font-medium">{t('audit.columns.summary')}</th>
                <th className="hidden px-3 py-2.5 font-medium lg:table-cell">{t('audit.columns.store')}</th>
                <th className="hidden px-3 py-2.5 font-medium xl:table-cell">{t('audit.columns.ip')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {rows.map(r => {
                const isOpen = open.has(r.id)
                const at = new Date(r.at)
                return (
                  <Fragment key={r.id}>
                    <tr onClick={() => toggle(r.id)} className={`cursor-pointer align-top transition-colors hover:bg-surface-secondary ${isOpen ? 'bg-surface-secondary' : ''}`}>
                      <td className="px-2 py-2.5">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-controls={`audit-${r.id}`}
                          aria-label={isOpen ? t('audit.hideDetails') : t('audit.showDetails')}
                          onClick={e => {
                            e.stopPropagation()
                            toggle(r.id)
                          }}
                          className="control-xs control-icon text-foreground-muted hover:text-foreground"
                        >
                          <ChevronRight className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-90 text-accent-600' : ''}`} />
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums" title={fmt.date(at, IST_FULL)}>
                        <div className="text-foreground">{fmt.date(at, IST_TIME)}</div>
                        <div className="text-xs text-foreground-muted">{fmt.date(at, IST_DAY)}</div>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-2.5 text-xs text-foreground-secondary lg:table-cell">{sourceText(t, r.source)}</td>
                      <td className="max-w-[16rem] px-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-foreground" title={r.actor}>{r.actor}</span>
                          {r.actor !== PLATFORM_AUDIT_ACTOR_KINDS[r.actor_kind] && <ActorKind kind={r.actor_kind} />}
                        </div>
                        {r.actor_email && r.actor_email !== r.actor && <div className="truncate text-xs text-foreground-muted" title={r.actor_email}><Ltr>{r.actor_email}</Ltr></div>}
                        {/* Tablets: the store column is hidden, so the store sits under the actor. */}
                        <div className="truncate text-xs text-foreground-secondary lg:hidden" title={r.tenant_name ?? undefined}>{storeLabel(t, r)}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className={badgeCls(actionTone(r.action))}>{actionText(t, r.action)}</span>
                      </td>
                      <td className="min-w-[16rem] px-3 py-2.5">{summary(r)}</td>
                      <td className="hidden whitespace-nowrap px-3 py-2.5 lg:table-cell" title={r.tenant_name ?? undefined}>
                        <span className="text-foreground-secondary">{storeLabel(t, r)}</span>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-2.5 font-mono text-xs text-foreground-muted xl:table-cell">{r.ip_masked ?? '—'}</td>
                    </tr>
                    {isOpen && (
                      <tr id={`audit-${r.id}`} className="bg-surface-secondary">
                        <td colSpan={8} className="px-4 py-4 sm:px-6">
                          <EventDetail row={r} detail={details[r.id] ?? { status: 'loading' }} fmt={fmt} onRetry={() => fetchDetail(r.id)} />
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
      <InfiniteFooter shown={shown} control={control} noun={t('audit.footerNoun')} />
    </div>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-2 py-1 text-xs">
      <dt className="text-foreground-muted">{label}</dt>
      <dd className="min-w-0 text-foreground [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

function DiffTable({ diff }: { diff: AuditDiff }) {
  const t = useTranslations('controller.console')
  return (
    <div className="overflow-x-auto rounded-lg border border-border-default">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-surface-secondary/50 text-start text-foreground-muted">
            <th className="px-3 py-2 font-medium">{t('audit.diff.field')}</th>
            <th className="px-3 py-2 font-medium">{t('audit.diff.from')}</th>
            <th className="px-3 py-2 font-medium">{t('audit.diff.to')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-default">
          {Object.entries(diff).map(([field, d]) => (
            <tr key={field} className="align-top">
              <td className="whitespace-nowrap px-3 py-2 font-medium text-foreground">{humanize(field)}</td>
              <td className="max-w-xs px-3 py-2 [overflow-wrap:anywhere] text-red-600 line-through decoration-red-500/40 dark:text-red-400">{showValue(d?.from, d?.fromLabel)}</td>
              <td className="max-w-xs px-3 py-2 [overflow-wrap:anywhere] text-green-700 dark:text-green-400">{showValue(d?.to, d?.toLabel)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function EventDetail({ row, detail, fmt, onRetry }: { row: AuditRow; detail: Detail; fmt: Formatters; onRetry: () => void }) {
  const t = useTranslations('controller.console')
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
        <span className="min-w-0 break-words">{detail.error}</span>
        <button type="button" onClick={onRetry} className="control-xs max-md:h-control max-md:px-3 border border-red-500/40 hover:bg-red-500/10">
          {t('audit.retry')}
        </button>
      </div>
    )
  const data = detail.data
  if (!data) return <p className="text-sm text-foreground-muted">{t('audit.unavailable')}</p>
  const meta = data.metadata ? Object.entries(data.metadata) : []
  return (
    <div className="grid gap-6 max-md:gap-4 lg:grid-cols-2">
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('audit.changes')}</h3>
        {data.diff ? <DiffTable diff={data.diff} /> : <p className="text-sm text-foreground-muted">{t('audit.noChanges')}</p>}
        {meta.length > 0 && (
          <>
            <h3 className="pt-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('audit.metadata')}</h3>
            <dl className="divide-y divide-border-default rounded-lg border border-border-default px-3">
              {meta.map(([k, v]) => (
                <Fact key={k} label={humanize(k)}>
                  {v && typeof v === 'object' ? <pre dir="ltr" className="max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[11px] [overflow-wrap:anywhere]">{JSON.stringify(v, null, 2)}</pre> : showValue(v)}
                </Fact>
              ))}
            </dl>
          </>
        )}
      </section>
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('audit.event')}</h3>
        <dl className="divide-y divide-border-default rounded-lg border border-border-default px-3">
          <Fact label={t('audit.facts.when')}>{t('audit.atIst', { time: fmt.date(row.at, IST_FULL) })}</Fact>
          <Fact label={t('audit.facts.source')}>{sourceText(t, row.source)}</Fact>
          <Fact label={t('audit.facts.actor')}>
            {row.actor_email && row.actor_email !== row.actor ? `${row.actor} (${row.actor_email})` : row.actor} · {kindText(t, row.actor_kind)}
          </Fact>
          <Fact label={t('audit.facts.record')}>
            {humanize(row.entity_type)}
            {row.entity_id ? <span className="font-mono"> · {row.entity_id}</span> : null}
          </Fact>
          <Fact label={t('audit.facts.store')}>{row.tenant_name ? `${row.tenant_name} (${storeLabel(t, row)})` : storeLabel(t, row)}</Fact>
          <Fact label={t('audit.facts.ip')}>
            <span className="font-mono">{data.ip ?? '—'}</span>
          </Fact>
          {data.user_agent && <Fact label={t('audit.facts.userAgent')}>{data.user_agent}</Fact>}
          <Fact label={t('audit.facts.eventId')}>
            <span className="font-mono">{row.id}</span>
          </Fact>
        </dl>
      </section>
    </div>
  )
}
