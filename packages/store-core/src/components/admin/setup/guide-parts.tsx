'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { ExternalLink, ChevronDown } from 'lucide-react'
import DatePicker from '@/components/ui/DatePicker'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { StatusBadge, CopyValue, ErrorState, api, btnGhost, btnPrimary, inputCls, useActionToast, useStoreDay } from '@/components/admin/kit'
import { STEP_STATUS } from '@/components/admin/kit/status'
import type { ManualState } from '@/lib/setup-guide/progress'
import type { ResolvedPlatformItem, ResolvedRegister, StatusCounts } from '@/lib/setup-guide/status'
import { useLiveRefresh } from '@/lib/client/live-refresh'

// Pieces of the setup guide shared by the store guide (admin-service) and the platform apps (controller).

export type Manual = { state: ManualState | null; appliedAt?: string | null; note?: string | null }

// Defined with the other built-in maps, so StatusBadge shows it in the reader's language.
export { STEP_STATUS }

export const fmt = (d: string, locale = 'en') => formatDate(d, locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: undefined })

export function ProgressHeader({ counts }: { counts: StatusCounts }) {
  const t = useTranslations('admin.kit')
  const base = Math.max(1, counts.total - counts.skipped)
  const pct = Math.round((counts.done / base) * 100)
  return (
    <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-lg font-semibold text-foreground">
          {t('setupParts.progress', { done: counts.done, total: base })}
        </p>
        <p className="text-xs text-foreground-muted">
          {[
            counts.needs_attention > 0 && <span key="a" className="text-red-600 dark:text-red-400">{t('setupParts.needAttention', { count: counts.needs_attention })}</span>,
            counts.in_progress > 0 && <span key="w">{t('setupParts.waiting', { count: counts.in_progress })}</span>,
            counts.skipped > 0 && <span key="s">{t('setupParts.skippedCount', { count: counts.skipped })}</span>,
          ].filter(Boolean).flatMap((part, i) => (i ? [' · ', part] : [part]))}
        </p>
      </div>
      <div className="h-2 rounded-full bg-surface-secondary overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full bg-accent-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

export function Ext({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent-600 hover:underline break-all">
      {children}
      <ExternalLink className="w-3 h-3 shrink-0" />
    </a>
  )
}

export function RegisterList({ items }: { items: ResolvedRegister[] }) {
  const t = useTranslations('admin.kit')
  if (!items.length) return null
  return (
    <GuideBlock title={t('setupParts.register')}>
      <ul className="space-y-2">
        {items.map(r => (
          <li key={r.label} className="min-w-0">
            <p className="text-xs text-foreground-muted">{r.label}</p>
            <div className="flex items-start gap-2 min-w-0">
              <code className="min-w-0 flex-1 break-all rounded bg-surface-secondary px-2 py-1 text-xs text-foreground">{r.value}</code>
              <span className="pt-1">
                <CopyValue value={r.value} label={t('setupParts.copyNamed', { label: r.label })} />
              </span>
            </div>
            {r.hint && <p className="text-xs text-foreground-muted mt-0.5">{r.hint}</p>}
          </li>
        ))}
      </ul>
    </GuideBlock>
  )
}

export function GuideBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{title}</p>
      {children}
    </div>
  )
}

export const List = ({ items, ordered }: { items: string[]; ordered?: boolean }) => {
  if (!items.length) return null
  const Tag = ordered ? 'ol' : 'ul'
  return (
    <Tag className={`${ordered ? 'list-decimal' : 'list-disc'} ps-5 space-y-1 text-sm text-foreground-secondary`}>
      {items.map(i => (
        <li key={i}>{i}</li>
      ))}
    </Tag>
  )
}

export function ManualControls({ state, canWrite, busy, onSave }: { state: ManualState | null; canWrite: boolean; busy: boolean; onSave: (m: Manual) => void }) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const [applying, setApplying] = useState(false)
  const { today } = useStoreDay()
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  if (!canWrite) return null
  if (applying)
    return (
      <div className="flex w-full flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1 text-xs">
          <span className="text-foreground-muted">{t('setupParts.appliedOn')}</span>
          <DatePicker value={date} max={today} onChange={setDate} aria-label={t('setupParts.appliedOn')} className="w-44" />
        </div>
        <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs">
          <span className="text-foreground-muted">{t('setupParts.noteOptional')}</span>
          <input className={inputCls} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder={t('setupParts.notePlaceholder')} />
        </label>
        <button
          type="button"
          disabled={busy}
          className={btnPrimary}
          onClick={() => {
            onSave({ state: 'applied', appliedAt: date || null, note: note || null })
            setApplying(false)
          }}
        >
          {tc('actions.save')}
        </button>
        <button type="button" className={btnGhost} onClick={() => setApplying(false)}>
          {tc('actions.cancel')}
        </button>
      </div>
    )
  return (
    <>
      {state !== 'applied' && (
        <button type="button" disabled={busy} className={btnGhost} onClick={() => setApplying(true)}>
          {t('setupParts.markApplied')}
        </button>
      )}
      {state !== 'approved' && (
        <button type="button" disabled={busy} className={btnGhost} onClick={() => onSave({ state: 'approved' })}>
          {t('setupParts.approved')}
        </button>
      )}
      {state !== 'skipped' && (
        <button type="button" disabled={busy} className={btnGhost} onClick={() => onSave({ state: 'skipped' })}>
          {t('setupParts.skip')}
        </button>
      )}
      {state && (
        <button type="button" disabled={busy} className={btnGhost} onClick={() => onSave({ state: null })}>
          {tc('actions.clear')}
        </button>
      )}
    </>
  )
}

/** manualText's words; English unless the caller passes useManualWords(). */
export interface ManualWords {
  applied: string
  appliedOn: (date: string) => string
  approved: string
  skipped: string
  locale: string
}

const MANUAL_ENGLISH: ManualWords = { applied: 'You applied', appliedOn: date => `You applied on ${date}`, approved: 'Marked approved', skipped: 'Skipped', locale: 'en' }

export function useManualWords(): ManualWords {
  const t = useTranslations('admin.kit')
  const locale = useLocale()
  return {
    applied: t('setupParts.youApplied'),
    appliedOn: date => t('setupParts.youAppliedOn', { date }),
    approved: t('setupParts.markedApproved'),
    skipped: t('setupParts.skipped'),
    locale,
  }
}

export function manualText(m: { state: ManualState; applied_at: string | null; note: string | null } | null, words: ManualWords = MANUAL_ENGLISH) {
  if (!m) return null
  const label = m.state === 'applied' ? (m.applied_at ? words.appliedOn(fmt(m.applied_at, words.locale)) : words.applied) : m.state === 'approved' ? words.approved : words.skipped
  return m.note ? `${label} · ${m.note}` : label
}

function PlatformRow({ item, busy, onSave }: { item: ResolvedPlatformItem; busy: boolean; onSave: (id: string, m: Manual) => void }) {
  const t = useTranslations('admin.kit')
  const [guide, setGuide] = useState(false)
  const manual = manualText(item.manual, useManualWords())
  return (
    <li className="min-w-0 border-t border-border-default py-3 first:border-t-0 first:pt-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={item.status} map={STEP_STATUS} />
        <p className="min-w-0 break-words text-sm font-medium text-foreground">{item.title}</p>
      </div>
      <p className="text-sm text-foreground-secondary">{item.why}</p>
      {(item.keys.present.length > 0 || item.keys.missing.length > 0) && (
        <p className="text-xs text-foreground-muted break-words">
          {item.keys.missing.length ? (
            <span className="text-red-600 dark:text-red-400">{t('setupParts.missingKeys', { keys: item.keys.missing.join(', ') })}</span>
          ) : (
            <span>{t('setupParts.allKeys', { keys: item.keys.present.join(', ') })}</span>
          )}
        </p>
      )}
      {manual && <p className="text-xs text-blue-700 dark:text-blue-400">{manual}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <ManualControls state={item.manual?.state ?? null} canWrite busy={busy} onSave={m => onSave(item.id, m)} />
        <button type="button" className={`${btnGhost} max-md:h-control`} aria-expanded={guide} onClick={() => setGuide(g => !g)}>
          {t('setupParts.howToGet')}
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${guide ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {guide && (
        <div className="space-y-4 rounded-lg border border-border-default bg-surface p-3 sm:p-4">
          {item.consoles.length > 0 && (
            <GuideBlock title={t('setupParts.consoles')}>
              <ul className="space-y-1 text-sm">
                {item.consoles.map(c => (
                  <li key={c.url}>
                    <Ext href={c.url}>{c.label}</Ext>
                  </li>
                ))}
              </ul>
            </GuideBlock>
          )}
          <GuideBlock title={t('setupParts.steps')}>
            <List items={item.steps} ordered />
          </GuideBlock>
          <RegisterList items={item.register} />
          {item.approval.length > 0 && (
            <GuideBlock title={t('setupParts.approvals')}>
              <List items={item.approval.map(a => (a.wait ? `${a.step} · ${a.wait}` : a.step))} />
            </GuideBlock>
          )}
          {item.rejections.length > 0 && (
            <GuideBlock title={t('setupParts.rejections')}>
              <List items={item.rejections} />
            </GuideBlock>
          )}
        </div>
      )}
    </li>
  )
}

export function PlatformApps() {
  const [data, setData] = useState<{ items: ResolvedPlatformItem[]; counts: StatusCounts } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useActionToast()
  const t = useTranslations('admin.kit')
  const loadFailed = t('setupParts.loadFailed')
  const load = useCallback(async (quiet = false) => {
    const r = await api<{ items: ResolvedPlatformItem[]; counts: StatusCounts }>('/api/admin/setup-guide/platform')
    if (r.ok) setData(r.data)
    else if (!quiet) setError(r.data.error || '')
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  useLiveRefresh(() => void load(true).catch(() => {}), busy === null)
  const save = useCallback(
    async (id: string, m: Manual) => {
      setBusy(id)
      const r = await api('/api/admin/setup-guide/platform', { method: 'PATCH', json: { itemId: id, ...m } })
      setBusy(null)
      if (!r.ok) return toast.result(r)
      await load()
    },
    [load, toast]
  )
  if (error !== null)
    return (
      <ErrorState
        title={loadFailed}
        body={error || undefined}
        actionNode={
          <button type="button" onClick={() => { setError(null); void load() }} className="control-sm border border-border-default text-foreground hover:bg-surface-secondary">
            {t('table.retry')}
          </button>
        }
      />
    )
  if (!data) return <LoadingLines lines={6} />
  return (
    <div className="space-y-4">
      <ProgressHeader counts={data.counts} />
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <p className="mb-3 text-xs text-foreground-muted">{t('setupParts.platformNote')}</p>
        <ul>
          {data.items.map(i => (
            <PlatformRow key={i.id} item={i} busy={busy === i.id} onSave={save} />
          ))}
        </ul>
      </div>
    </div>
  )
}
