'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import { useState, type Dispatch, type SetStateAction } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Banner, Kpi, Section, count, money, type Col, type Tone } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { useOverviewData } from '@/components/admin/overview/kit'
import { CodRemittanceTabSkeleton } from './FinanceSkeletons'
import { KeyedTrendCard, MixDonutCard, type TrendPoint } from '@/components/admin/kit/charts'
import { SegmentedControl, badgeCls, useActionToast, SplitRow } from '@/components/admin/kit'
import { delta } from '@/lib/overview/period'
import { FinancePeriodBar, useFinancePeriod, type FinanceOverviewContract } from './finance'
import { PaidDialog, type Paid } from './MarkPaidDialog'
import type { T } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

type Totals = {
  collected_count: number; collected_amount: number
  pending_count: number; pending_amount: number
  remitted_count: number; remitted_amount: number
}

type StatusKey = 'cod_pending' | 'cod_collected' | 'paid'
type ByStatus = { key: StatusKey; count: number; amount: number }
type TopRow = {
  id: string
  order_number: string
  customer_name: string | null
  payment_status: string
  total_amount: number
  delivered_at: string | null
  cod_remitted_at: string | null
}

type CodOverview = Omit<FinanceOverviewContract<Totals, ByStatus>, 'series' | 'top'> & {
  series: TrendPoint[]
  by_dim: ByStatus[]
  top: TopRow[]
}

type StatusFilter = StatusKey | 'all'

const statusMeta = (t: T): Record<StatusKey, { label: string; tone: Tone; color: string }> => ({
  cod_collected: { label: t('financial.kpi.collected'), tone: 'blue', color: 'rgb(59 130 246)' },
  cod_pending: { label: t('financial.kpi.pending'), tone: 'amber', color: 'rgb(245 158 11)' },
  paid: { label: t('financial.kpi.remitted'), tone: 'green', color: 'rgb(16 185 129)' },
})

export function CodRemittanceTab() {
  const t = useTranslations('admin.commerce')
  const { range } = useFinancePeriod()
  const [status, setStatus] = useState<StatusFilter>('all')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [marking, setMarking] = useState(false)
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const url = `/api/admin/financial/cod-remittance?from=${range.from}&to=${range.to}&status=${status}`
  const { data, error, loading, reload } = useOverviewData<CodOverview>(url)

  async function markRemitted(ids: string[], paid: Paid) {
    if (!ids.length) return
    setMarking(true)
    const res = await fetch('/api/admin/financial/cod-remittance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderIds: ids, ...paid }),
    })
    const j = await res.json().catch(() => ({}))
    setMarking(false)
    if (j.success) {
      toast.success(t('financial.cod.marked', { count: j.marked }))
      setSelected(new Set())
      reload()
    } else {
      toast.error(j.error || t('financial.cod.markFailed'))
    }
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      <FinancePeriodBar onRefresh={reload} busy={loading} actions={<ExportButton exportKey="financial.cod-remittance" range={range} filters={status === 'all' ? undefined : { status: [status] }} />} />
      <StatusPills value={status} onChange={v => { setStatus(v); setSelected(new Set()) }} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? <CodRemittanceTabSkeleton /> : data && (
        <Body
          d={data}
          canWrite={canWrite}
          selected={selected}
          setSelected={setSelected}
          marking={marking}
          markRemitted={markRemitted}
        />
      )}
    </div>
  )
}

function StatusPills({ value, onChange }: { value: StatusFilter; onChange: (v: StatusFilter) => void }) {
  const t = useTranslations('admin.commerce')
  const filters: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: t('financial.filter.all') },
    { value: 'cod_collected', label: t('financial.kpi.collected') },
    { value: 'cod_pending', label: t('financial.kpi.pending') },
    { value: 'paid', label: t('financial.kpi.remitted') },
  ]
  return <SegmentedControl value={value} onChange={onChange} options={filters} />
}

function Body({
  d,
  canWrite,
  selected,
  setSelected,
  marking,
  markRemitted,
}: {
  d: CodOverview
  canWrite: boolean
  selected: Set<string>
  setSelected: Dispatch<SetStateAction<Set<string>>>
  marking: boolean
  markRemitted: (ids: string[], paid: Paid) => void
}) {
  const t = useTranslations('admin.commerce')
  const [asksPaid, setAsksPaid] = useState(false)
  const f = useStoreFormatters()
  const meta = statusMeta(t)
  const fmtDate = (v: string | null) =>
    v ? f.date(v, { day: 'numeric', month: 'short' }) || '-' : '-'
  const c = d.current
  const p = d.previous
  // Only cod_collected rows can be marked remitted (POST filter enforces this too).
  const canSelect = (r: TopRow) => canWrite && r.payment_status === 'cod_collected'

  const toggle = (id: string, on: boolean) =>
    setSelected(prev => {
      const next = new Set(prev)
      if (on) next.add(id); else next.delete(id)
      return next
    })

  const eligible = d.top.filter(canSelect)
  // What is booked is in the list: orders ticked in another period stay out.
  const pickedRows = eligible.filter(r => selected.has(r.id))
  const picked = pickedRows.map(r => r.id)
  const allChecked = eligible.length > 0 && picked.length === eligible.length
  const toggleAll = (on: boolean) =>
    setSelected(prev => {
      const next = new Set(prev)
      for (const r of eligible) on ? next.add(r.id) : next.delete(r.id)
      return next
    })

  const cols: Col<TopRow>[] = [
    ...(canWrite
      ? [{
          key: 'sel',
          label: '',
          render: (r: TopRow) =>
            canSelect(r) ? (
              <label className="relative hit-44 inline-flex items-center">
                <input
                  type="checkbox"
                  aria-label={t('financial.cod.selectOrder', { number: r.order_number })}
                  checked={selected.has(r.id)}
                  onChange={e => toggle(r.id, e.target.checked)}
                />
              </label>
            ) : null,
        } satisfies Col<TopRow>]
      : []),
    {
      key: 'order',
      label: t('financial.col.order'),
      render: r => (
        <Link href={`/admin/orders/${r.id}/view`} className="text-accent-500 hover:underline font-mono text-xs">
          #{r.order_number}
        </Link>
      ),
    },
    { key: 'customer', wrap: true, label: t('financial.col.customer'), render: r => r.customer_name ?? '-' },
    { key: 'amount', label: t('financial.col.amount'), num: true, render: r => money(r.total_amount) },
    {
      key: 'status',
      label: t('financial.col.status'),
      render: r => {
        const m = meta[r.payment_status as StatusKey]
        return <span className={badgeCls(m?.tone ?? 'muted')}>{m?.label ?? r.payment_status}</span>
      },
    },
    { key: 'delivered', label: t('financial.col.delivered'), render: r => fmtDate(r.delivered_at) },
    { key: 'remitted', label: t('financial.col.remitted'), render: r => fmtDate(r.cod_remitted_at) },
  ]

  const sectionActions = canWrite ? (
    <div className="flex flex-wrap items-center gap-3">
      {eligible.length > 0 && (
        <label className="flex items-center gap-1.5 text-xs text-foreground-muted max-md:min-h-11">
          <input type="checkbox" checked={allChecked} onChange={e => toggleAll(e.target.checked)} />
          {t('financial.cod.selectAll')}
        </label>
      )}
      {picked.length > 0 && (
        <button
          type="button"
          onClick={() => setAsksPaid(true)}
          disabled={marking}
          className="control-sm relative hit-44 bg-green-600 hover:bg-green-700 text-white font-medium disabled:opacity-50 rounded-md"
        >
          {marking ? t('financial.cod.marking') : t('financial.cod.markCount', { count: picked.length })}
        </button>
      )}
    </div>
  ) : null

  const mixSegments = d.by_dim
    .filter(r => r.amount > 0)
    .map(r => ({ label: meta[r.key].label, value: r.amount, color: meta[r.key].color }))

  return (
    <div className="space-y-5 max-md:space-y-4">
      {asksPaid && (
        <PaidDialog
          about={`${t('financial.counts.orders', { count: count(picked.length) })} · ${money(pickedRows.reduce((sum, r) => sum + r.total_amount, 0), 2)}`}
          terms="cod"
          action={t('financial.cod.markCount', { count: picked.length })}
          onClose={() => setAsksPaid(false)}
          onSave={paid => {
            setAsksPaid(false)
            markRemitted(picked, paid)
          }}
        />
      )}
      <WidgetArea area="financial.cod_remittance.kpis">
        <Kpi label={t('financial.kpi.collected')} value={money(c.collected_amount)} sub={t('financial.counts.orders', { count: count(c.collected_count) })} delta={delta(c.collected_amount, p.collected_amount)} highlight />
        <Kpi label={t('financial.kpi.pending')} value={money(c.pending_amount)} sub={t('financial.counts.orders', { count: count(c.pending_count) })} delta={delta(c.pending_amount, p.pending_amount)} invert />
        <Kpi label={t('financial.kpi.remitted')} value={money(c.remitted_amount)} sub={t('financial.counts.orders', { count: count(c.remitted_count) })} delta={delta(c.remitted_amount, p.remitted_amount)} />
      </WidgetArea>

      <WidgetArea area="financial.cod_remittance.charts" kind="blocks" cols={1}>
      <SplitRow
        at="xl"
        wide={
          // i18n-keys: admin.commerce.financial.chart.granHint.*
          <KeyedTrendCard
            title={t('financial.method.cod')}
            hint={t(`financial.chart.granHint.${d.bucket}`)}
            data={d.series}
            keys={['collected', 'remitted']}
            labels={{ collected: t('financial.kpi.collected'), remitted: t('financial.kpi.remitted') }}
            granularity={d.bucket}
          />
        }
        narrow={
          <MixDonutCard
            title={t('financial.section.byStatus')}
            segments={mixSegments}
            total={money(c.collected_amount + c.pending_amount + c.remitted_amount)}
            totalLabel={t('financial.cod.codThisPeriod')}
          />
        }
      />
      </WidgetArea>

      <Section title={t('financial.section.orders')} action={sectionActions}>
        <Table
          rows={d.top}
          cols={cols}
          rowKey={r => r.id}
          titleKey="order"
          empty={t('financial.cod.noOrders')}
        />
      </Section>
    </div>
  )
}
