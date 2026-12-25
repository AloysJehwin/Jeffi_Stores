'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import { Fragment, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Banner, Kpi, Section, count, money, type Col } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useOverviewData } from '@/components/admin/overview/kit'
import { RazorpaySettlementsTabSkeleton, SettlementLinesSkeleton } from './FinanceSkeletons'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import { badgeCls, useActionToast } from '@/components/admin/kit'
import type { AwaitingRow, AwaitingSettlement, SettlementDetail, SettlementLine, SettlementOverview, SettlementRow } from '@/lib/payments/rzp-settlement-report'
import { FinancePeriodBar, useFinancePeriod } from './finance'
import { tableWrapCls, theadCls, thCls, thRight, type T } from './shared'
import RazorpayAccountCard from '@/components/admin/RazorpayAccountCard'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

function useDates() {
  const f = useStoreFormatters()
  return {
    fmtDate: (v: string | null) => (v ? f.date(v, { day: 'numeric', month: 'short', year: 'numeric' }) || '-' : '-'),
    fmtTime: (v: string | null) => (v ? f.date(v, { dateStyle: 'medium', timeStyle: 'short' }) || '-' : '-'),
  }
}

const typeLabels = (t: T): Record<string, string> => ({
  payment: t('financial.col.payment'),
  refund: t('financial.rzp.type.refund'),
  transfer: t('financial.rzp.type.transfer'),
  adjustment: t('financial.rzp.type.adjustment'),
  dispute: t('financial.rzp.type.dispute'),
  reversal: t('financial.rzp.type.reversal'),
})

export function RazorpaySettlementsTab() {
  return <Settlements />
}

function Settlements() {
  const t = useTranslations('admin.commerce')
  const { fmtTime } = useDates()
  const { range } = useFinancePeriod()
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const [syncing, setSyncing] = useState(false)
  const overview = useOverviewData<SettlementOverview>(`/api/admin/financial/razorpay-settlements?from=${range.from}&to=${range.to}`)
  const awaiting = useOverviewData<AwaitingSettlement>('/api/admin/financial/razorpay-settlements/awaiting')

  async function sync() {
    setSyncing(true)
    const res = await fetch('/api/admin/financial/razorpay-settlements/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    const j = await res.json().catch(() => ({}))
    setSyncing(false)
    if (!res.ok) return toast.error(j.error || t('financial.rzp.syncFailed'))
    if (j.status === 'error') toast.error(j.errors?.[0]?.message || t('financial.rzp.noAnswer'))
    else toast.success(t('financial.rzp.synced', { settlements: count(j.counts?.settlements ?? 0), lines: count(j.counts?.lines ?? 0) }))
    overview.reload()
    awaiting.reload()
  }

  const d = overview.data
  const busy = syncing || !!d?.sync.running
  const syncBtn = canWrite ? (
    <button
      type="button"
      onClick={sync}
      disabled={busy}
      className="control-md border border-border-default bg-surface-elevated text-foreground font-medium hover:bg-surface-secondary disabled:opacity-50"
    >
      <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
      {busy ? t('financial.rzp.syncing') : t('financial.rzp.syncNow')}
    </button>
  ) : null

  return (
    <div className="space-y-5 max-md:space-y-4">
      <RazorpayAccountCard />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FinancePeriodBar onRefresh={() => (overview.reload(), awaiting.reload())} busy={overview.loading} actions={<ExportButton exportKey="financial.razorpay-settlements" range={range} />} />
        <div className="flex flex-wrap items-center gap-3">
          {d && (
            <span className="text-xs text-foreground-muted">
              {d.sync.last_at ? t('financial.rzp.lastSynced', { time: fmtTime(d.sync.last_at) }) : t('financial.rzp.notSynced')}
              {d.sync.last_status === 'error' || d.sync.last_status === 'partial' ? ` · ${t('financial.rzp.withErrors')}` : ''}
            </span>
          )}
          {syncBtn}
        </div>
      </div>
      {overview.error && <Banner ok={false}>{overview.error}</Banner>}
      {d?.sync.last_error && d.sync.last_status !== 'success' && <Banner ok={false}>{t('financial.rzp.lastSync', { error: d.sync.last_error })}</Banner>}
      {overview.loading && !d ? <RazorpaySettlementsTabSkeleton /> : d && <Body d={d} awaiting={awaiting.data} />}
    </div>
  )
}

function Body({ d, awaiting }: { d: SettlementOverview; awaiting: AwaitingSettlement | null }) {
  const t = useTranslations('admin.commerce')
  const totals = d.totals
  const flagship = d.account === 'platform'
  const othersAwaiting = awaiting?.stores.reduce((a, s) => a + s.amount, 0) ?? 0
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="financial.razorpay_settlements.kpis">
        <Kpi label={t('financial.kpi.settledToBank')} value={money(totals.settled)} sub={t('financial.counts.settlements', { count: count(totals.count) })} highlight />
        <Kpi label={t('financial.kpi.rzpFees')} value={money(totals.fees)} sub={t('financial.rzp.inclGst', { amount: money(totals.tax) })} />
        <Kpi label={t('financial.kpi.awaitingSettlement')} value={money(awaiting?.total ?? 0)} sub={t('financial.counts.payments', { count: count(awaiting?.count ?? 0) })} />
        {flagship && <Kpi label={t('financial.rzp.transferredToStores')} value={money(totals.to_stores)} sub={t('financial.rzp.routeTransfers')} />}
      </WidgetArea>

      <Section title={t('financial.section.settlements')}>
        {d.settlements.length ? (
          <SettlementsTable rows={d.settlements} />
        ) : (
          <p className="text-sm text-foreground-muted text-center py-8">
            {d.sync.last_at ? t('financial.rzp.noSettlements') : t('financial.rzp.pressSync')}
          </p>
        )}
      </Section>

      <Section title={t('financial.section.awaitingSettlement')}>
        <AwaitingTable rows={awaiting?.rows ?? []} />
        {flagship && awaiting && awaiting.stores.length > 0 && (
          <div className="mt-4 space-y-2">
            <p className="text-xs font-semibold text-foreground">{t('financial.rzp.otherStores', { amount: money(othersAwaiting) })}</p>
            <div className="flex flex-wrap gap-2">
              {awaiting.stores.map(s => (
                <span key={s.slug} className="rounded-md border border-border-default px-2.5 py-1 text-xs text-foreground-secondary">
                  {s.slug} · {count(s.count)} · {money(s.amount)}
                </span>
              ))}
            </div>
          </div>
        )}
      </Section>
    </div>
  )
}

function SettlementsTable({ rows }: { rows: SettlementRow[] }) {
  const t = useTranslations('admin.commerce')
  const { fmtDate } = useDates()
  const [open, setOpen] = useState<string | null>(null)
  const paged = usePagedRows(rows)
  const phone = useIsMobile()
  if (phone) {
    return (
      <>
        <div className="space-y-2">
          {paged.shown.map(r => (
            <div key={r.id} className={`${tableWrapCls} text-sm`}>
              <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="block w-full space-y-1 p-3 text-start">
                <span className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5">
                    {open === r.id ? <ChevronDown className="h-4 w-4 text-foreground-muted" /> : <ChevronRight className="h-4 w-4 text-foreground-muted" />}
                    {fmtDate(r.settled_at)}
                  </span>
                  <span className="font-semibold tabular-nums">{money(r.amount)}</span>
                </span>
                <span className="block font-mono text-xs [overflow-wrap:anywhere]">{r.id}</span>
                <span className="block text-xs text-foreground-muted [overflow-wrap:anywhere]">
                  {t('financial.rzp.mobileLine', { utr: r.utr || '-', fees: money(r.fees), lines: count(r.item_count) })}
                </span>
                {r.mismatch && <span className={badgeCls('amber')}>{t('financial.rzp.mismatch')}</span>}
              </button>
              {open === r.id && (
                <div className="border-t border-border-default p-3">
                  <SettlementLines id={r.id} />
                </div>
              )}
            </div>
          ))}
        </div>
        <Pager control={paged.pager} noun={t('financial.nouns.settlements')} />
      </>
    )
  }
  return (
    <>
    <div className={`${tableWrapCls} overflow-x-auto`}>
      <table className="w-full text-sm">
        <thead className={theadCls}>
          <tr>
            <th className={thCls} />
            <th className={thCls}>{t('financial.col.settled')}</th>
            <th className={thCls}>{t('financial.col.settlement')}</th>
            <th className={thCls}>{t('financial.col.utr')}</th>
            <th className={thRight}>{t('financial.col.toBank')}</th>
            <th className={thRight}>{t('financial.col.feesGst')}</th>
            <th className={thRight}>{t('financial.col.lines')}</th>
          </tr>
        </thead>
        <tbody>
          {paged.shown.map(r => (
            <Fragment key={r.id}>
              <tr className="border-b border-border-default hover:bg-surface-secondary/50 cursor-pointer" onClick={() => setOpen(open === r.id ? null : r.id)}>
                <td className="px-4 py-2.5 w-8 text-foreground-muted">{open === r.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(r.settled_at)}</td>
                <td className="px-4 py-2.5 font-mono text-xs">{r.id}</td>
                <td className="px-4 py-2.5 font-mono text-xs">{r.utr || '-'}</td>
                <td className="px-4 py-2.5 text-end tabular-nums font-medium">{money(r.amount)}</td>
                <td className="px-4 py-2.5 text-end tabular-nums">{money(r.fees)}</td>
                <td className="px-4 py-2.5 text-end tabular-nums">
                  {count(r.item_count)}
                  {r.mismatch && <span className={`${badgeCls('amber')} ms-2`} title={t('financial.rzp.linesAddUpTo', { amount: money(r.lines_net) })}>{t('financial.rzp.mismatch')}</span>}
                </td>
              </tr>
              {open === r.id && (
                <tr className="border-b border-border-default bg-surface-secondary/30">
                  <td colSpan={7} className="px-4 py-3">
                    <SettlementLines id={r.id} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
    <Pager control={paged.pager} noun={t('financial.nouns.settlements')} />
    </>
  )
}

function SettlementLines({ id }: { id: string }) {
  const t = useTranslations('admin.commerce')
  const { fmtDate } = useDates()
  const { data, error, loading } = useOverviewData<SettlementDetail>(`/api/admin/financial/razorpay-settlements/${encodeURIComponent(id)}`)
  if (loading) return <SettlementLinesSkeleton />
  if (error || !data) return <p className="[overflow-wrap:anywhere] text-xs text-red-600">{error || t('financial.rzp.loadFailed')}</p>
  if (!data.groups.length) return <p className="text-xs text-foreground-muted">{t('financial.rzp.noLines')}</p>
  const s = data.settlement
  const cols = lineCols(t, fmtDate)
  return (
    <div className="space-y-4">
      {s.mismatch && (
        <Banner ok={false}>
          {t('financial.rzp.linesMismatch', { lines: money(s.lines_net), amount: money(s.amount) })}
        </Banner>
      )}
      {data.groups.map(g => (
        <div key={g.key} className="space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">{g.label}</span>
            <span className="text-xs text-foreground-muted tabular-nums">
              {g.fees
                ? t('financial.rzp.groupLineFees', { count: count(g.lines.length), net: money(g.net), fees: money(g.fees) })
                : t('financial.rzp.groupLine', { count: count(g.lines.length), net: money(g.net) })}
            </span>
          </div>
          <Table rows={g.lines} cols={cols} rowKey={l => l.entity_id} />
        </div>
      ))}
    </div>
  )
}

const lineCols = (t: T, fmtDate: (v: string | null) => string): Col<SettlementLine>[] => [
  {
    key: 'what',
    wrap: true,
    label: t('financial.rzp.for'),
    render: l =>
      l.order_id ? (
        <Link href={`/admin/orders/${l.order_id}/view`} className="text-accent-500 hover:underline font-mono text-xs">
          #{l.order_number}
        </Link>
      ) : l.source_order_ref ? (
        <span className="font-mono text-xs">{l.source_order_ref}</span>
      ) : (
        <span className="text-xs text-foreground-muted">{l.description || '-'}</span>
      ),
  },
  { key: 'type', label: t('financial.col.type'), render: l => typeLabels(t)[l.type] ?? l.type },
  { key: 'id', label: t('financial.col.razorpayId'), render: l => <span className="font-mono text-xs">{l.entity_id}</span> },
  { key: 'amount', label: t('financial.col.amount'), num: true, sort: l => l.amount, render: l => money(l.amount) },
  { key: 'fee', label: t('financial.col.feeGst'), num: true, render: l => (l.fee ? money(l.fee) : '-') },
  { key: 'net', label: t('financial.col.net'), num: true, sort: l => l.credit - l.debit, render: l => money(l.credit - l.debit) },
  { key: 'at', label: t('financial.col.paid'), render: l => fmtDate(l.entity_created_at) },
]

function AwaitingTable({ rows }: { rows: AwaitingRow[] }) {
  const t = useTranslations('admin.commerce')
  const { fmtDate, fmtTime } = useDates()
  const cols: Col<AwaitingRow>[] = [
    {
      key: 'order',
      label: t('financial.col.order'),
      render: r => (
        <Link href={`/admin/orders/${r.order_id}/view`} className="text-accent-500 hover:underline font-mono text-xs">
          #{r.order_number}
        </Link>
      ),
    },
    { key: 'payment', label: t('financial.col.payment'), render: r => <span className="font-mono text-xs">{r.payment_id}</span> },
    { key: 'amount', label: t('financial.col.amount'), num: true, sort: r => r.amount, render: r => money(r.amount) },
    { key: 'captured', label: t('financial.col.paid'), sort: r => r.captured_at, render: r => fmtTime(r.captured_at) },
    { key: 'expected', label: t('financial.col.expectedBy'), sort: r => r.estimated_at, render: r => fmtDate(r.estimated_at) },
  ]
  return <Table rows={rows} cols={cols} rowKey={r => r.payment_id} empty={t('financial.rzp.everySettled')} />
}
