'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Tooltip from '@/components/ui/Tooltip'
import HoverCard from '@/components/ui/HoverCard'
import { useAp } from '@/contexts/AdminHostContext'
import { DataTable, Dialog, Field, Fields, badgeCls, type DataCol, type LoadPage } from '@/components/admin/kit'
import CustomersMobileList from './CustomersMobileList'
import { useCustomerBulk } from './CustomerBulk'
import { businessLabel, businessTone, customerStatus, fullName, healthTone, inr } from './status-maps'
import type { Formatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import Ltr from '@/components/ui/Ltr'

// i18n-keys: admin.customers.customers.churn.*
const joined = (d: string, sf: Formatters, long = false) =>
  sf.date(d, long ? { day: '2-digit', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'numeric', year: 'numeric' })

function TagChips({ tags, max }: { tags: string[]; max: number }) {
  return (
    <div className="mt-1.5 flex max-w-[220px] flex-wrap gap-1">
      {tags.slice(0, max).map(tag => (
        <span
          key={tag}
          title={tag}
          className="max-w-full truncate rounded bg-accent-500/10 px-1.5 py-0.5 text-[10px] font-medium text-accent-500"
        >
          {tag}
        </span>
      ))}
      {tags.length > max && (
        <span className="rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium text-foreground-muted">
          +{tags.length - max}
        </span>
      )}
    </div>
  )
}

function StatusChips({ c, tooltips }: { c: any; tooltips?: boolean }) {
  const t = useTranslations('admin.customers')
  const s = customerStatus(c, t)
  const partnerStatus =
    c.bp_approval_status === 'approved'
      ? t('customers.biz.approved')
      : c.bp_approval_status === 'rejected'
        ? t('customers.biz.rejected')
        : t('customers.biz.pendingApproval')
  const status = <span className={badgeCls(s.tone)}>{s.label}</span>
  const biz =
    c.user_type === 'business' ? (
      <span className={badgeCls(businessTone(c.bp_approval_status))}>{businessLabel(c.bp_approval_status, t)}</span>
    ) : null
  if (!tooltips)
    return (
      <div className="flex flex-wrap gap-1.5">
        {status}
        {biz}
      </div>
    )
  return (
    <div className="flex flex-col items-start gap-1">
      <Tooltip
        content={
          c.is_flagged
            ? t('customers.list.tipFlagged')
            : c.is_active
              ? t('customers.list.tipActive')
              : t('customers.list.tipInactive')
        }
      >
        {status}
      </Tooltip>
      {biz && (
        <Tooltip
          content={c.bp_company_name
            ? t('customers.list.partnerTipCompany', { status: partnerStatus, company: c.bp_company_name })
            : t('customers.list.partnerTip', { status: partnerStatus })}
        >
          {biz}
        </Tooltip>
      )}
    </div>
  )
}

export default function CustomersTable({
  customers,
  total,
  page,
  pageSize,
  loadPage,
  query,
  backUrl,
}: {
  customers: any[]
  total: number
  page: number
  pageSize: number
  loadPage?: LoadPage<any>
  /** The list's own params (tab, filters, sort), carried on page links as before. */
  query: Record<string, string | undefined>
  backUrl: string
}) {
  const ap = useAp()
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const india = useStoreIsIndia()
  const ltv = (v: unknown) => (india ? inr(v) : sf.money(Number(v || 0), { fractionDigits: 0 }))
  const [open, setOpen] = useState<any>(null)
  const bulk = useCustomerBulk()
  // Clone every param so advancing page keeps tab/filters/sort; otherwise the parent Suspense re-keys.
  const sp = useSearchParams()
  const pageHref = (p: number) => {
    const params = new URLSearchParams(sp.toString())
    if (p > 1) params.set('page', String(p))
    else params.delete('page')
    const qs = params.toString()
    return ap(`/admin/customers${qs ? `?${qs}` : ''}`)
  }
  const viewHref = (c: any) => ap(`/admin/customers/${c.id}/view?back=${encodeURIComponent(backUrl)}`)
  const nameOf = (c: any) => fullName(c, t('customers.unknown'))
  const churnLabel = (risk: string) => (t.has(`customers.churn.${risk}`) ? t(`customers.churn.${risk}`) : risk)

  const cols: DataCol<any>[] = [
    {
      key: 'name',
      label: t('customers.field.name'),
      sortParam: 'name',
      render: c => (
        <div className="min-w-0" onClick={e => e.stopPropagation()}>
          <HoverCard
            trigger={
              <Link
                href={viewHref(c)}
                className="inline-block max-w-[220px] truncate align-bottom font-medium text-foreground hover:text-accent-500 transition-colors"
                title={fullName(c, '—')}
              >
                {fullName(c, '—')}
              </Link>
            }
            align="left"
            side="bottom"
            width="260px"
          >
            <div className="space-y-2 p-3">
              <p className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{fullName(c, '—')}</p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                {c.email && (
                  <>
                    <span className="text-foreground-muted">{t('customers.field.email')}</span>
                    <span className="truncate text-foreground" title={c.email}><Ltr>{c.email}</Ltr></span>
                  </>
                )}
                {c.phone && (
                  <>
                    <span className="text-foreground-muted">{t('customers.field.phone')}</span>
                    <span className="text-foreground"><Ltr>{c.phone}</Ltr></span>
                  </>
                )}
                <span className="text-foreground-muted">{t('customers.field.orders')}</span>
                <span className="font-medium text-foreground">{Number(c.order_count)}</span>
                <span className="text-foreground-muted">{t('customers.field.lifetime')}</span>
                <span className="font-semibold text-foreground">{ltv(c.lifetime_value)}</span>
                <span className="text-foreground-muted">{t('customers.field.status')}</span>
                <span>
                  <span className={badgeCls(customerStatus(c, t).tone)}>{customerStatus(c, t).label}</span>
                </span>
                {c.user_type === 'business' && (
                  <>
                    <span className="text-foreground-muted">{t('customers.field.type')}</span>
                    <span className="text-foreground">
                      {c.bp_company_name ? t('customers.list.typeCompany', { company: c.bp_company_name }) : t('customers.biz.business')}
                    </span>
                  </>
                )}
                <span className="text-foreground-muted">{t('customers.field.joined')}</span>
                <span className="text-foreground">{joined(c.created_at, sf, true)}</span>
              </div>
              {c.tags?.length > 0 && (
                <div className="border-t border-border-default pt-2">
                  <p className="mb-1 text-[10px] uppercase tracking-wider text-foreground-muted">{t('customers.field.tags')}</p>
                  <TagChips tags={c.tags} max={99} />
                </div>
              )}
            </div>
          </HoverCard>
          {c.tags?.length > 0 && <TagChips tags={c.tags} max={3} />}
        </div>
      ),
    },
    {
      key: 'email',
      label: t('customers.field.email'),
      sortParam: 'email',
      render: c => <span className="block max-w-[240px] truncate text-foreground" title={c.email || undefined}><Ltr>{c.email}</Ltr></span>,
    },
    {
      key: 'phone',
      label: t('customers.field.phone'),
      sortParam: 'phone',
      hideBelow: 'lg',
      render: c => <span className="whitespace-nowrap text-foreground">{c.phone || '—'}</span>,
    },
    {
      key: 'joined',
      label: t('customers.field.joined'),
      sortParam: 'joined',
      sortType: 'date',
      hideBelow: 'lg',
      render: c => (
        <Tooltip
          content={sf.date(c.created_at, {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          })}
        >
          <span className="cursor-default whitespace-nowrap text-foreground">{joined(c.created_at, sf)}</span>
        </Tooltip>
      ),
    },
    {
      key: 'orders',
      label: t('customers.field.orders'),
      sortParam: 'orders',
      num: true,
      render: c => (
        <Tooltip content={t('customers.list.ordersPlaced', { count: Number(c.order_count), n: String(Number(c.order_count)) })}>
          <span className="cursor-default">{Number(c.order_count)}</span>
        </Tooltip>
      ),
    },
    {
      key: 'health',
      label: t('customers.field.health'),
      sortParam: 'health',
      sortType: 'number',
      render: c =>
        c.health_score == null ? (
          <span className="text-xs text-foreground-muted">—</span>
        ) : (
          <Tooltip
            content={c.trend_delta_30d
              ? t('customers.list.churnTrend', { risk: churnLabel(c.churn_risk || 'unknown'), delta: `${c.trend_delta_30d > 0 ? '+' : ''}${c.trend_delta_30d}` })
              : t('customers.list.churnRisk', { risk: churnLabel(c.churn_risk || 'unknown') })}
          >
            <span className={`${badgeCls(healthTone(c.health_score))} cursor-default font-bold tabular-nums`}>
              {c.health_score}
              {c.trend_delta_30d > 5 && <span className="ms-1 text-green-600">▲</span>}
              {c.trend_delta_30d < -5 && <span className="ms-1 text-red-500">▼</span>}
            </span>
          </Tooltip>
        ),
    },
    { key: 'status', label: t('customers.field.status'), sortParam: 'status', render: c => <StatusChips c={c} tooltips /> },
  ]

  return (
    <>
      <DataTable<any>
        mode="server"
        loadPage={loadPage}
        rows={customers}
        cols={cols}
        rowKey={c => c.id}
        exportKey="customers"
        ownColumns={{ list: 'customers' }}
        cardHead={{ title: 'name', status: 'status' }}
        selectable
        bulkActions={bulk.actions}
        total={total}
        page={page}
        pageSize={pageSize}
        pageHref={pageHref}
        onRowClick={setOpen}
        mobile={(rows, tick) => <CustomersMobileList customers={rows} backUrl={backUrl} tick={tick} />}
        empty={{ title: t('customers.list.empty'), body: t('customers.list.emptyBody') }}
        rowActions={c => [{ key: 'view', kind: 'view', label: t('customers.list.view'), href: viewHref(c) }]}
      />
      {bulk.dialog}

      <Dialog
        open={!!open}
        onClose={() => setOpen(null)}
        title={open ? nameOf(open) : ''}
        description={open?.email}
        zIndex="z-[300]"
        footer={
          open && (
            <Link
              href={viewHref(open)}
              onClick={() => setOpen(null)}
              className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600"
            >
              {t('customers.list.fullProfile')}
            </Link>
          )
        }
      >
        {open && (
          <div className="space-y-4">
            <StatusChips c={open} />
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-secondary p-3">
              <div>
                <p className="text-xs text-foreground-muted">{t('customers.field.totalOrders')}</p>
                <p className="text-sm font-bold text-foreground">{Number(open.order_count)}</p>
              </div>
              <div>
                <p className="text-xs text-foreground-muted">{t('customers.field.lifetimeSpend')}</p>
                <p className="text-sm font-bold text-foreground">{ltv(open.lifetime_value)}</p>
              </div>
            </div>
            <Fields>
              <Field label={t('customers.field.phone')} value={open.phone} />
              <Field label={t('customers.field.joined')} value={joined(open.created_at, sf, true)} />
              <Field label={t('customers.field.health')} value={open.health_score == null ? null : open.health_score} />
              {open.bp_company_name && <Field label={t('customers.field.company')} value={open.bp_company_name} />}
            </Fields>
          </div>
        )}
      </Dialog>
    </>
  )
}
