'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { DataTable, StatusBadge, type DataCol, type LoadPage } from '@/components/admin/kit'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import { useUnitWord } from '@/components/shared/UnitLabel'
import { countText, formatters, intervalText, statusMap } from '../_status'
import type { AdminSubscriptionListItem as SubscriptionRow } from '@/lib/queries/subscriptions'

function Status({ s }: { s: SubscriptionRow }) {
  const t = useTranslations('admin.commerce')
  const { fmtDate } = formatters(useLocale())
  const map = statusMap(t)
  return (
    <>
      <StatusBadge status={s.status} map={map} label={map[s.status]?.label ?? s.statusLabel} />
      {s.cancelAtCycleEnd && s.status === 'active' && <p className="mt-1 text-xs text-foreground-muted">{t('subscriptions.table.ends', { date: fmtDate(s.currentEnd) })}</p>}
    </>
  )
}

export default function SubscriptionsTable({
  items,
  total,
  page,
  pageSize,
  loadPage,
  status,
  search,
}: {
  items: SubscriptionRow[]
  total: number
  page: number
  pageSize: number
  loadPage?: LoadPage<SubscriptionRow>
  status?: string
  search?: string
}) {
  const t = useTranslations('admin.commerce')
  const { inr, fmtDate } = formatters(useLocale())
  const unitWord = useUnitWord()
  const plan = (s: SubscriptionRow) => intervalText(t, s.interval, s.intervalLabel)
  const href = (s: SubscriptionRow) => ap(`/admin/subscriptions/${s.id}/view`)
  // Clone every param so advancing page keeps tab/filters; otherwise the parent Suspense re-keys.
  const sp = useSearchParams()
  const pageHref = (p: number) => {
    const params = new URLSearchParams(sp.toString())
    if (p > 1) params.set('page', String(p))
    else params.delete('page')
    const qs = params.toString()
    return ap(`/admin/subscriptions${qs ? `?${qs}` : ''}`)
  }

  const cols: DataCol<SubscriptionRow>[] = [
    {
      key: 'customer', exportKey: 'email',
      label: t('subscriptions.cols.customer'),
      sortParam: 'customer',
      render: s => (
        <>
          <Link href={href(s)} className="block max-w-[240px] truncate font-medium text-accent-500 hover:underline" title={s.customerName}>
            {s.customerName}
          </Link>
          {s.customerEmail && <p className="max-w-[240px] truncate text-xs text-foreground-muted" title={s.customerEmail}>{s.customerEmail}</p>}
        </>
      ),
    },
    {
      key: 'product',
      label: t('subscriptions.cols.product'),
      sortParam: 'product',
      render: s => (
        <span className="flex items-center">
          <span className="max-w-[240px] truncate" title={s.productName}>{s.productName}</span>
          {s.isDigital && <span className="ms-2 text-xs text-foreground-muted">{t('subscriptions.table.digital')}</span>}
        </span>
      ),
    },
    {
      key: 'plan', exportKey: 'interval',
      label: t('subscriptions.cols.plan'),
      sortParam: 'plan',
      hideBelow: 'lg',
      render: s => (
        <>
          {plan(s)}
          <span className="text-foreground-muted">{countText(s.quantity, s.unit, unitWord)}</span>
        </>
      ),
    },
    { key: 'amount', label: t('subscriptions.cols.perCycle'), num: true, sortParam: 'amount', render: s => inr(s.amount) },
    { key: 'cycle', exportKey: 'current_cycle', label: t('subscriptions.cols.cycle'), sortParam: 'cycle', sortType: 'number', hideBelow: 'lg', render: s => (s.totalCycles ? t('subscriptions.table.cycleOf', { current: s.currentCycle, total: s.totalCycles }) : `${s.currentCycle}`) },
    { key: 'next', exportKey: 'next_renewal', label: t('subscriptions.cols.nextCharge'), sortParam: 'next', sortType: 'date', hideBelow: 'xl', render: s => (s.status === 'active' && !s.cancelAtCycleEnd ? fmtDate(s.currentEnd) : '—') },
    { key: 'status', label: t('subscriptions.cols.status'), sortParam: 'status', render: s => <Status s={s} /> },
  ]

  return (
    <DataTable<SubscriptionRow>
      mode="server"
      loadPage={loadPage}
      rows={items}
      cols={cols}
      rowKey={s => s.id}
      exportKey="subscriptions"
      ownColumns={{ list: 'subscriptions' }}
      cardHead={{ title: 'customer', status: 'status', amount: 'amount' }}
      total={total}
      page={page}
      pageSize={pageSize}
      pageHref={pageHref}
      empty={t('subscriptions.table.empty')}
      mobileCard={s => (
        <MobileListCard href={href(s)} ownId={s.id} ariaLabel={[s.customerName, s.productName].filter(Boolean).join(' · ')}>
          <div className="flex justify-between gap-2">
            <p className="min-w-0 break-words font-medium text-foreground">{s.customerName}</p>
            <div className="shrink-0 text-end">
              <Status s={s} />
            </div>
          </div>
          <p className="text-sm text-foreground-secondary">{s.productName}</p>
          <p className="mt-1 text-xs text-foreground-muted">
            {s.totalCycles
              ? t('subscriptions.table.mobileMetaOf', { plan: plan(s), amount: inr(s.amount), current: s.currentCycle, total: s.totalCycles })
              : t('subscriptions.table.mobileMeta', { plan: plan(s), amount: inr(s.amount), current: s.currentCycle })}
          </p>
        </MobileListCard>
      )}
    />
  )
}
