'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import { useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { RefreshCw } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Banner, Kpi, Section, Table, count, money, type Col, type Tone } from '@/components/admin/channels/ui'
import { useOverviewData } from '@/components/admin/overview/kit'
import { DisputesTabSkeleton } from './FinanceSkeletons'
import { badgeCls, useActionToast } from '@/components/admin/kit'
import type { DisputeListRow, DisputesResponse } from '@admin/app/api/(admin)/admin/financial/disputes/route'
import { pinLastCol, type T } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

type Filter = 'open' | 'closed' | 'all'
const statuses = (t: T): Record<DisputeListRow['status'], { label: string; tone: Tone }> => ({
  open: { label: t('financial.disputes.status.needsResponse'), tone: 'red' },
  under_review: { label: t('financial.disputes.status.underReview'), tone: 'amber' },
  won: { label: t('financial.disputes.status.won'), tone: 'green' },
  lost: { label: t('financial.disputes.status.lost'), tone: 'red' },
  closed: { label: t('financial.disputes.status.closed'), tone: 'muted' },
})

function deadline(t: T, fmtDate: (v: string | null) => string, r: DisputeListRow) {
  if (!r.respond_by || r.status !== 'open') return fmtDate(r.respond_by)
  const days = Math.floor((new Date(r.respond_by).getTime() - Date.now()) / 86400000)
  const tone: Tone = days < 0 ? 'red' : days < 3 ? 'red' : days < 7 ? 'amber' : 'muted'
  return (
    <span className="inline-flex items-center gap-1.5">
      {fmtDate(r.respond_by)}
      <span className={badgeCls(tone)}>{days < 0 ? t('financial.disputes.overdue') : days === 0 ? t('financial.disputes.today') : t('financial.disputes.daysLeft', { days })}</span>
    </span>
  )
}

export function DisputesTab() {
  const t = useTranslations('admin.commerce')
  const formatters = createFormatters(useLocale())
  const fmtDate = (v: string | null) => (v ? formatters.date(v, { day: 'numeric', month: 'short', year: 'numeric' }) || '-' : '-')
  const status = statuses(t)
  const filters: { value: Filter; label: string }[] = [
    { value: 'open', label: t('financial.filter.open') },
    { value: 'closed', label: t('financial.filter.closed') },
    { value: 'all', label: t('financial.filter.all') },
  ]
  const [filter, setFilter] = useState<Filter>('open')
  const [syncing, setSyncing] = useState(false)
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const { data, error, loading, reload } = useOverviewData<DisputesResponse>(`/api/admin/financial/disputes?status=${filter}`)

  async function sync() {
    setSyncing(true)
    const res = await fetch('/api/admin/financial/disputes/sync', { method: 'POST' })
    const j = await res.json().catch(() => ({}))
    setSyncing(false)
    if (!res.ok) return toast.error(j.error || t('financial.disputes.syncFailed'))
    toast.success(j.saved ? t('financial.disputes.synced', { count: j.saved }) : t('financial.disputes.none'))
    reload()
  }

  const cols: Col<DisputeListRow>[] = [
    {
      key: 'order',
      label: t('financial.col.order'),
      render: r =>
        r.order_id ? (
          <Link href={`/admin/orders/${r.order_id}/view`} className="text-accent-500 hover:underline font-mono text-xs">
            #{r.order_number}
          </Link>
        ) : (
          <span className="font-mono text-xs">{r.razorpay_payment_id}</span>
        ),
    },
    { key: 'amount', label: t('financial.col.amount'), num: true, sort: r => r.amount, render: r => money(r.amount) },
    { key: 'reason', wrap: true, label: t('financial.col.reason'), render: r => r.reason_description || r.reason_code || '-' },
    { key: 'status', label: t('financial.col.status'), render: r => <span className={badgeCls(status[r.status]?.tone ?? 'muted')}>{status[r.status]?.label ?? r.status}</span> },
    { key: 'respond', label: t('financial.col.respondBy'), sort: r => r.respond_by ?? '', render: r => deadline(t, fmtDate, r) },
    { key: 'opened', label: t('financial.col.opened'), sort: r => r.created_at, render: r => fmtDate(r.created_at) },
    {
      key: 'link',
      label: '',
      render: r => (
        <div className="text-right max-md:ml-auto max-md:w-24 max-md:whitespace-normal">
          {data?.respondOnRazorpay === false ? (
            <span className="text-xs text-foreground-muted">{t('financial.disputes.handledByPlatform')}</span>
          ) : (
            <a
              href={`https://dashboard.razorpay.com/app/disputes/${r.razorpay_dispute_id}`}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-accent-500 hover:underline"
            >
              {r.status === 'open' ? t('financial.disputes.respondOnRazorpay') : t('financial.disputes.viewOnRazorpay')}
            </a>
          )}
        </div>
      ),
    },
  ]

  const totals = data?.totals
  const exportFilters = filter === 'open' ? { status: ['open', 'under_review'] } : filter === 'closed' ? { status: ['won', 'lost', 'closed'] } : undefined
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex h-control max-w-full overflow-x-auto rounded-lg border border-border-default text-sm [scrollbar-width:none]">
          {filters.map(f => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              className={`h-full shrink-0 whitespace-nowrap px-4 font-medium transition-colors ${filter === f.value ? 'bg-accent-500 text-white' : 'bg-surface-elevated text-foreground-secondary hover:bg-surface-secondary'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          {canWrite && (
            <button
              type="button"
              onClick={sync}
              disabled={syncing}
              className="control-md border border-border-default bg-surface-elevated text-foreground font-medium hover:bg-surface-secondary disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? t('financial.disputes.syncing') : t('financial.disputes.syncFromRazorpay')}
            </button>
          )}
          <ExportButton exportKey="financial.disputes" filters={exportFilters} />
        </div>
      </div>
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? (
        <DisputesTabSkeleton />
      ) : (
        data &&
        totals && (
          <>
            <WidgetArea area="financial.disputes.kpis">
              <Kpi label={t('financial.kpi.open')} value={money(totals.open_amount)} sub={t('financial.counts.disputes', { count: count(totals.open_count) })} highlight={totals.open_count > 0} />
              <Kpi label={t('financial.kpi.dueIn3')} value={count(totals.due_soon)} sub={data.respondOnRazorpay ? t('financial.disputes.respondHint') : t('financial.disputes.platformResponds')} />
              <Kpi label={t('financial.kpi.lost')} value={money(totals.lost_amount)} sub={t('financial.disputes.takenBack')} />
              <Kpi label={t('financial.kpi.won')} value={count(totals.won_count)} sub={t('financial.disputes.disputesWord')} />
            </WidgetArea>
            <Section title={t('financial.section.chargebacks')}>
              <div className={pinLastCol}>
                <Table rows={data.rows} cols={cols} rowKey={r => r.id} empty={t('financial.disputes.noDisputes')} />
              </div>
            </Section>
          </>
        )
      )}
    </div>
  )
}
