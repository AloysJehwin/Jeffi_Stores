'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { ExportButton } from '@/components/admin/export/ExportButton'
import type { CohortRow, RfmCell } from '@/lib/crm/overview'
import { BoardCard, EmptyNote, accent, sum, useBoardFormats } from './ui'

const MONTHS = [1, 2, 3, 4, 5, 6]

/** Accent at a strength (0..1), white text once it is dark enough to need it. */
const heat = (v: number) => {
  const a = Math.max(0.08, Math.min(0.92, v))
  return { background: accent(500, a), color: a > 0.55 ? '#fff' : undefined }
}

/** Share of each first-order month that ordered again in the months after. */
export function CohortHeatmap({ rows, className = '' }: { rows: CohortRow[]; className?: string }) {
  const { num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const month = (ym: string) => formatDate(`${ym}-01T00:00:00Z`, locale, { month: 'short', year: '2-digit' }, 'UTC')
  // Size-weighted average of each month over the cohorts that have reached it.
  const avg = MONTHS.map((_, i) => {
    const seen = rows.filter(r => r.retention[i] != null)
    const size = sum(seen.map(r => r.size))
    return size ? sum(seen.map(r => (r.retention[i] as number) * r.size)) / size : null
  })
  const cols = 'grid grid-cols-[4.25rem_2.75rem_repeat(6,minmax(2.25rem,1fr))] gap-1'
  return (
    <BoardCard title={t('crmBoard.cohorts.title')} hint={t('crmBoard.cohorts.hint')} action={<ExportButton exportKey="crm.cohorts" />} className={className}>
      {!rows.length ? (
        <EmptyNote>{t('crmBoard.cohorts.empty')}</EmptyNote>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <div className="min-w-[26rem] space-y-1 text-[11px]">
            <div className={`${cols} text-foreground-muted`}>
              <span>{t('crmBoard.cohorts.first')}</span>
              <span className="text-right">{t('crmBoard.cohorts.size')}</span>
              {MONTHS.map(m => (
                <span key={m} className="text-center tabular-nums">{t('crmBoard.cohorts.month', { n: m })}</span>
              ))}
            </div>
            {rows.map(r => (
              <div key={r.cohort} className={cols}>
                <span className="self-center whitespace-nowrap text-foreground-secondary">{month(r.cohort)}</span>
                <span className="self-center text-right tabular-nums text-foreground">{num(r.size)}</span>
                {r.retention.map((v, i) => (
                  <span
                    key={i}
                    title={v == null ? t('crmBoard.cohorts.notYet') : t('crmBoard.cohorts.cell', { pct: Math.round(v * 100), n: i + 1 })}
                    className={`flex h-8 items-center justify-center rounded-md tabular-nums ${v == null ? 'border border-dashed border-border-default' : 'font-medium text-foreground'}`}
                    style={v == null ? undefined : heat(v)}
                  >
                    {v == null ? '' : `${Math.round(v * 100)}%`}
                  </span>
                ))}
              </div>
            ))}
            <div className={`${cols} border-t border-border-default pt-1`}>
              <span className="self-center font-medium text-foreground">{t('crmBoard.cohorts.average')}</span>
              <span className="self-center text-right tabular-nums text-foreground">{num(sum(rows.map(r => r.size)))}</span>
              {avg.map((v, i) => (
                <span key={i} className="flex h-7 items-center justify-center font-semibold tabular-nums text-foreground">
                  {v == null ? '-' : `${Math.round(v * 100)}%`}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
      <div className="mt-auto flex items-center gap-2 pt-4 text-[10px] text-foreground-muted">
        <span>0%</span>
        <span className="h-1.5 w-24 rounded-full" style={{ background: `linear-gradient(to right, ${accent(500, 0.08)}, ${accent(500, 0.92)})` }} />
        <span>100%</span>
      </div>
    </BoardCard>
  )
}

const R_ROWS = [0, 1, 2, 3]
const F_COLS = [0, 1, 2, 3]

/** Recency against frequency for everyone who has ordered: the top right are regulars, the bottom left drifted. */
export function RfmGrid({ cells, className = '' }: { cells: RfmCell[]; className?: string }) {
  const { inrShort, num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const [hot, setHot] = useState<string | null>(null)
  const at = (r: number, f: number) => cells.find(c => c.r === r && c.f === f)
  const max = Math.max(1, ...cells.map(c => c.customers))
  const total = sum(cells.map(c => c.customers))
  // i18n-keys: admin.customers.crmBoard.rfm.r.*
  const rName = (r: number) => t(`crmBoard.rfm.r.${r}`)
  // i18n-keys: admin.customers.crmBoard.rfm.f.*
  const fName = (f: number) => t(`crmBoard.rfm.f.${f}`)
  const focus = hot ? at(+hot[0], +hot[2]) : null
  return (
    <BoardCard title={t('crmBoard.rfm.title')} hint={t('crmBoard.rfm.hint')} now className={className}>
      {!total ? (
        <EmptyNote>{t('crmBoard.rfm.empty')}</EmptyNote>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-[11px]">
          <span />
          <div className="mb-1 grid grid-cols-4 gap-1 text-center text-foreground-muted">
            {F_COLS.map(f => (
              <span key={f} className="truncate">{fName(f)}</span>
            ))}
          </div>
          {R_ROWS.map(r => (
            <div key={r} className="contents">
              <span className="self-center whitespace-nowrap pr-1 text-right text-foreground-muted">{rName(r)}</span>
              <div className="mb-1 grid grid-cols-4 gap-1">
                {F_COLS.map(f => {
                  const c = at(r, f)
                  const n = c?.customers ?? 0
                  const key = `${r}-${f}`
                  return (
                    <div
                      key={f}
                      onPointerEnter={() => setHot(key)}
                      onPointerLeave={() => setHot(null)}
                      title={t('crmBoard.rfm.cell', { n, value: inrShort(c?.value ?? 0), r: rName(r), f: fName(f) })}
                      className={`flex h-12 flex-col items-center justify-center rounded-lg tabular-nums transition-transform ${n ? '' : 'border border-dashed border-border-default text-foreground-muted'} ${hot === key ? 'scale-[1.04]' : ''}`}
                      style={n ? heat(0.12 + (n / max) * 0.8) : undefined}
                    >
                      <span className="text-sm font-semibold leading-4">{n ? num(n) : '·'}</span>
                      {n > 0 && <span className="text-[10px] opacity-80">{inrShort(c?.value ?? 0)}</span>}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
          <span />
          <p className="mt-1 text-center text-[10px] text-foreground-muted">{t('crmBoard.rfm.axis')}</p>
        </div>
      )}
      <p className="mt-auto pt-3 text-[11px] text-foreground-muted">
        {focus ? t('crmBoard.rfm.focus', { n: focus.customers, share: Math.round((focus.customers / Math.max(1, total)) * 100) }) : t('crmBoard.rfm.read')}
      </p>
    </BoardCard>
  )
}
