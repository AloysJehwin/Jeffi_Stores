import { recordId } from '@/lib/admin/record-id'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { useTranslations } from 'next-intl'
import { getLocale, getTranslations } from 'next-intl/server'
import { formatNumber } from '@jeffi/i18n'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { AlertTriangle, Tag } from 'lucide-react'
import {
  Badge,
  Card,
  DetailHeader,
  EmptyState,
  EntityPage,
  Field,
  Fields,
  Kpi,
  StatusBadge,
  badgeCls,
  type StatusMap,
  type Tone,
} from '@/components/admin/kit'
import { businessTone, partnerLabel } from '../../_components/status-maps'
import { ChangeLog } from '@/components/admin/change-log'
import { headers } from 'next/headers'
import { getCustomerById } from '@/lib/queries'
import { ap } from '@/lib/shared/admin-path'
import ShareMenu from '@/components/admin/share/ShareMenu'
import { isFulfilledStatus } from '@/lib/orders/fulfilled-status'
import { getHost } from '@/lib/tenancy/get-host'
import { hasScope } from '@/lib/auth/scopes'
import CustomerActionButton from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerActionButton'
import EraseCustomerButton from '@admin/app/(admin)/admin/customers/[id]/_components/EraseCustomerButton'
import CustomerMailerPanel from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerMailerPanel'
import CustomerEngagementChips from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerEngagementChips'
import CustomerTags from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerTags'
import CustomerNotes from '@/components/admin/CustomerNotes'
import RowActions from '@/components/admin/RowActions'
import { listNotes } from '@/lib/shared/customer-notes'
import CustomerTasks from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerTasks'
import CustomerTimeline from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerTimeline'
import CustomerAiSummary from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerAiSummary'
import CustomerConversations from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerConversations'
import HealthScoreCard from '@admin/app/(admin)/admin/customers/[id]/_components/HealthScoreCard'
import CustomerLoyaltyCard from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerLoyaltyCard'
import CustomerReferralsCard from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerReferralsCard'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// i18n-keys: admin.customers.customers.orderStatus.*
// i18n-keys: admin.customers.customers.paymentStatus.*
type T = ReturnType<typeof useTranslations<'admin.customers'>>

const titleCase = (status: string) => status.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())

function formatOrderStatus(status: string, t: T) {
  const key = `customers.orderStatus.${status}`
  return t.has(key) ? t(key) : titleCase(status)
}

function formatPaymentStatus(status: string, t: T) {
  const key = `customers.paymentStatus.${status}`
  return t.has(key) ? t(key) : titleCase(status)
}

function orderTone(status: string): Tone {
  if (isFulfilledStatus(status) || status === 'replaced') return 'green'
  if (['cancelled', 'return_rejected'].includes(status)) return 'red'
  if (['shipped', 'dispatched', 'out_for_delivery'].includes(status)) return 'blue'
  if (['return_requested', 'return_approved', 'return_picked_up', 'refunded'].includes(status)) return 'muted'
  return 'amber'
}

function paymentTone(status: string): Tone {
  if (status === 'paid') return 'green'
  if (status === 'refunded' || status === 'partial_refund') return 'blue'
  if (status === 'failed') return 'red'
  return 'amber'
}

const segmentMap = (t: T): StatusMap => ({
  vip: { label: t('customers.segment.vip'), tone: 'amber' },
  loyal: { label: t('customers.segment.loyal'), tone: 'green' },
  repeat: { label: t('customers.segment.repeat'), tone: 'blue' },
  one_time: { label: t('customers.segment.oneTime'), tone: 'muted' },
  new: { label: t('customers.segment.new'), tone: 'blue' },
  at_risk: { label: t('customers.segment.atRisk'), tone: 'amber' },
  dormant: { label: t('customers.segment.dormant'), tone: 'red' },
  b2b: { label: 'B2B', tone: 'blue' },
  lead: { label: t('customers.segment.lead'), tone: 'muted' },
})

const customerStatusMap = (t: T): StatusMap => ({
  active: { label: t('customers.status.active'), tone: 'green' },
  inactive: { label: t('customers.status.inactive'), tone: 'muted' },
  flagged: { label: t('customers.status.flagged'), tone: 'red' },
})

const partnerStatusMap = (t: T): StatusMap => ({
  approved: { label: t('customers.biz.approved'), tone: 'blue' },
  rejected: { label: t('customers.biz.rejected'), tone: 'red' },
  pending: { label: t('customers.biz.pending'), tone: 'amber' },
})

export default async function CustomerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ chat?: string; back?: string }>
}) {
  const id = recordId((await params).id)
  const resolvedSearchParams = await searchParams
  const t = await getTranslations('admin.customers')
  const locale = await getLocale()
  // India's figures read as they did; abroad they are in the store's currency. Dates are on the store's clock.
  const [f, region] = await Promise.all([getStoreFormatters(locale), getStoreRegion().catch(() => INDIA_REGION)])
  const india = region.isIndia
  const day = (d: string) => f.date(d, { day: '2-digit', month: 'short', year: 'numeric' })
  const money2 = (v: unknown) => formatNumber(Number(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const host = await getHost()
  const back = resolvedSearchParams?.back
  const backUrl = back && back.startsWith('/admin/customers') ? back : '/admin/customers'
  let customer: any
  try {
    customer = await getCustomerById(id)
  } catch {
    notFound()
  }

  const h = await headers()
  const role = h.get('x-user-role') || ''
  const scopes: string[] = JSON.parse(h.get('x-user-scopes') || '[]')
  const canWrite = hasScope(role, scopes, 'customers:write')
  const hasCrm = hasScope(role, scopes, 'crm:read')
  const canMail = hasScope(role, scopes, 'mailer:write')

  const name = [customer.first_name, customer.last_name].filter(Boolean).join(' ')
  const fullName = name || t('customers.unknown')
  const initials = [customer.first_name?.[0], customer.last_name?.[0]].filter(Boolean).join('').toUpperCase() || '?'
  const currentStatus: 'active' | 'inactive' | 'flagged' = customer.is_flagged
    ? 'flagged'
    : customer.is_active
      ? 'active'
      : 'inactive'

  const notes = await listNotes({ userId: customer.id })
  const totalOrders = Number(customer.total_orders)
  const listedOrders = Number(customer.listed_orders)
  const lifetime = Number(customer.lifetime_value)
  const average = customer.average_order === null ? null : Math.round(customer.average_order)

  const aside = (
    <>
      {hasCrm && (
        <div id="engagement" data-tour="customerDetail.engagement" className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
          <CustomerEngagementChips
            customerId={customer.id}
            phone={customer.phone}
            marketingOptOut={customer.marketing_opt_out}
            autoOpenChat={resolvedSearchParams.chat === 'true'}
          />
          <WidgetArea area="customers.detail.health" kind="blocks" cols={1}>
            <HealthScoreCard customerId={customer.id} initial={customer.health || null} />
          </WidgetArea>
        </div>
      )}

      <div data-tour="customerDetail.actions">
      <Card title={t('customers.detail.accountActions')}>
        {canWrite ? (
          <>
            <CustomerActionButton
              customerId={customer.id}
              customerName={fullName}
              isActive={customer.is_active}
              isFlagged={customer.is_flagged}
            />
            <EraseCustomerButton customerId={customer.id} customerName={fullName} />
          </>
        ) : (
          <p className="text-xs text-foreground-muted">{t('customers.detail.readOnly')}</p>
        )}
      </Card>
      </div>

      <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <CustomerTags customerId={customer.id} initialTags={customer.tags || []} canWrite={canWrite} />
      </div>

      <div data-tour="customerDetail.notes" className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <CustomerNotes customerId={customer.id} initialNotes={notes} canWrite={canWrite} />
      </div>

      <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <CustomerTasks customerId={customer.id} canWrite={canWrite} />
      </div>

      <CustomerLoyaltyCard customerId={customer.id} />

      <CustomerReferralsCard customerId={customer.id} email={customer.email} host={host} />

      {(customer.company_name || customer.gst_number || customer.credit_limit) && (
        <Card title={t('customers.detail.businessDetails')}>
          <Fields cols={1}>
            {customer.company_name && <Field label={t('customers.field.company')} value={customer.company_name} />}
            {customer.gst_number && (
              <Field label={india ? t('customers.detail.gstNumber') : t('business.abroad.taxId')} value={customer.gst_number} mono copy={customer.gst_number} />
            )}
            {customer.credit_limit && (
              <Field label={t('customers.detail.creditLimit')} value={india ? `₹${formatNumber(Number(customer.credit_limit))}` : f.money(Number(customer.credit_limit))} />
            )}
          </Fields>
        </Card>
      )}

      {customer.user_type === 'business' && customer.bp_company_name && (
        <Card
          title={t('customers.detail.businessPartner')}
          action={<StatusBadge status={customer.bp_approval_status || 'pending'} map={partnerStatusMap(t)} />}
        >
          <Fields cols={1}>
            <Field label={t('customers.field.company')} value={customer.bp_company_name} />
            {customer.bp_gst_number && (
              <Field label={india ? t('customers.detail.gstNumber') : t('business.abroad.taxId')} value={customer.bp_gst_number} mono copy={customer.bp_gst_number} />
            )}
            {customer.bp_industry && <Field label={t('customers.detail.industry')} value={customer.bp_industry} />}
            {customer.bp_business_address && <Field label={t('customers.detail.businessAddress')} value={customer.bp_business_address} />}
            {customer.bp_created_at && <Field label={t('customers.detail.applied')} value={day(customer.bp_created_at)} />}
            {customer.bp_approved_at && customer.bp_approval_status === 'approved' && (
              <Field label={t('customers.detail.approvedOn')} value={day(customer.bp_approved_at)} />
            )}
            {customer.bp_rejection_note && customer.bp_approval_status === 'rejected' && (
              <Field
                label={t('customers.detail.rejectionNote')}
                value={<span className="text-red-600 dark:text-red-400">{customer.bp_rejection_note}</span>}
              />
            )}
          </Fields>
          <div className="mt-4 border-t border-border-default pt-3">
            <Link
              href={ap(`/admin/business/customers/${customer.id}`, host)}
              className="text-xs font-medium text-accent-500 hover:text-accent-600"
            >
              {t('customers.detail.manageBusiness')}
            </Link>
          </div>
        </Card>
      )}

      <ChangeLog kind="customer" id={customer.id} variant="compact" title={t('customers.detail.profileChanges')} version={customer.updated_at ? String(customer.updated_at) : undefined} />
    </>
  )

  const main = (
    <>
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <CustomerAiSummary customerId={customer.id} canWrite={canWrite} />
      </div>
      <div data-card="" data-tour="customerDetail.conversations" className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <CustomerConversations
          customerId={customer.id}
          email={customer.email}
          phone={customer.phone}
          canWrite={canWrite}
          isBusiness={customer.user_type === 'business'}
        />
      </div>
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <CustomerTimeline customerId={customer.id} />
      </div>

      <div data-tour="customerDetail.orders">
      <Card
        title={t('customers.field.orders')}
        flush
        action={
          listedOrders > 10 && (
            <Link
              href={ap(`/admin/orders?customer=${customer.id}`, host)}
              className="text-xs font-medium text-accent-500 hover:text-accent-600"
            >
              {t('customers.detail.viewAllOrders', { n: String(listedOrders) })}
            </Link>
          )
        }
      >
        {customer.recent_orders && customer.recent_orders.length > 0 ? (
          <>
            {/* Mobile card list */}
            <div className="md:hidden px-4 pb-4 pt-3 space-y-3">
              {customer.recent_orders.map((order: any) => (
                <Link
                  key={order.id}
                  href={ap(`/admin/orders/${order.id}`, host)}
                  className="block rounded-lg border border-border-default bg-surface-elevated p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p title={`#${order.order_number || order.id.slice(0, 8)}`} className="font-mono text-xs font-semibold text-foreground truncate">
                        <Ltr>#{order.order_number || order.id.slice(0, 8)}</Ltr>
                      </p>
                      <p className="text-xs text-foreground-muted">{day(order.created_at)}</p>
                    </div>
                    <p className="font-semibold tabular-nums text-foreground whitespace-nowrap">
                      {india ? (
                        <>
                          ₹
                          {money2(order.total_amount)}
                        </>
                      ) : (
                        f.money(Number(order.total_amount))
                      )}
                    </p>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={badgeCls(paymentTone(order.payment_status))}>
                        {formatPaymentStatus(order.payment_status, t)}
                      </span>
                      <span className={badgeCls(orderTone(order.status))}>{formatOrderStatus(order.status, t)}</span>
                    </div>
                    <span className="text-xs font-medium text-accent-500">{t('customers.detail.viewArrow')}</span>
                  </div>
                </Link>
              ))}
            </div>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-border-default bg-surface-secondary/50 text-xs text-foreground-muted">
                    <th className="px-5 py-2.5 text-start font-medium">{t('customers.detail.orderNo')}</th>
                    <th className="hidden px-3 py-2.5 text-start font-medium xl:table-cell">{t('customers.detail.date')}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{t('customers.detail.total')}</th>
                    <th className="hidden px-3 py-2.5 text-start font-medium xl:table-cell">{t('customers.detail.payment')}</th>
                    <th className="px-3 py-2.5 text-start font-medium">{t('customers.field.status')}</th>
                    <th className="px-5 py-2.5 text-end font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {customer.recent_orders.map((order: any) => (
                    <tr
                      key={order.id}
                      className="border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/40"
                    >
                      <td className="whitespace-nowrap px-5 py-2.5 font-mono text-xs font-semibold text-foreground">
                        <Ltr>#{order.order_number || order.id.slice(0, 8)}</Ltr>
                        <span className="mt-0.5 block font-sans text-xs font-normal text-foreground-muted xl:hidden">{day(order.created_at)}</span>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-2.5 text-foreground-secondary xl:table-cell">{day(order.created_at)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-end font-semibold tabular-nums text-foreground">
                        {india ? (
                          <>
                            ₹
                            {money2(order.total_amount)}
                          </>
                        ) : (
                          f.money(Number(order.total_amount))
                        )}
                      </td>
                      <td className="hidden px-3 py-2.5 xl:table-cell">
                        <span className={badgeCls(paymentTone(order.payment_status))}>
                          {formatPaymentStatus(order.payment_status, t)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={badgeCls(orderTone(order.status))}>{formatOrderStatus(order.status, t)}</span>
                        <span className={`mt-1 block w-fit xl:hidden ${badgeCls(paymentTone(order.payment_status))}`}>
                          {formatPaymentStatus(order.payment_status, t)}
                        </span>
                      </td>
                      <td className="w-px px-5 py-1.5 text-end">
                        <RowActions
                          actions={[{ key: 'view', kind: 'view', label: t('customers.detail.view'), href: ap(`/admin/orders/${order.id}`, host) }]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <EmptyState bare title={t('customers.detail.noOrders')} />
        )}
      </Card>
      </div>

      {canMail && (
        <div id="mailer">
          <Card title={t('customers.mailer.title')}>
            <CustomerMailerPanel
              customerId={customer.id}
              // The name goes into the mail itself, so its fallback stays English.
              customerName={name || 'Unknown'}
              displayName={fullName}
              customerEmail={customer.email}
              segments={customer.segments}
              healthScore={customer.health?.score ?? null}
              totalOrders={customer.total_orders}
              lifetimeValue={customer.lifetime_value}
              daysSinceLastOrder={customer.days_since_last_order}
              lastOrderAt={customer.last_order_at}
              recentOrders={customer.recent_orders ?? []}
            />
          </Card>
        </div>
      )}
    </>
  )

  return (
    <EntityPage
      header={
        <DetailHeader
          back={{ href: ap(backUrl, host), label: t('customers.title') }}
          media={
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-default bg-surface-secondary text-lg font-bold text-foreground">
              {initials}
            </div>
          }
          title={fullName}
          status={
            <>
              <StatusBadge status={currentStatus} map={customerStatusMap(t)} />
              {customer.user_type === 'business' && (
                <span className={badgeCls(businessTone(customer.bp_approval_status))}>
                  {partnerLabel(customer.bp_approval_status, t)}
                </span>
              )}
              {customer.customer_type && customer.customer_type !== 'retail' && (
                <Badge>
                  <span className="capitalize">{customer.customer_type}</span>
                </Badge>
              )}
              {customer.segments?.map((seg: string) => (
                <StatusBadge key={seg} status={seg} map={segmentMap(t)} />
              ))}
            </>
          }
          actions={<ShareMenu record={{ kind: 'customer', id: customer.id }} title={fullName} />}
          subtitle={customer.email}
          identifiers={customer.phone ? [{ label: t('customers.field.phone'), value: india ? `+91 ${customer.phone}` : customer.phone, copy: true }] : undefined}
        />
      }
      notices={
        <>
          {customer.is_flagged && customer.flag_reason && (
            <div className="flex items-start gap-3 rounded-xl border border-red-500/40 bg-red-500/5 px-4 py-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-red-600 dark:text-red-400">{t('customers.detail.accountFlagged')}</p>
                <p className="mt-0.5 text-sm text-foreground break-words">{customer.flag_reason}</p>
              </div>
            </div>
          )}
          {customer.assigned_coupons && customer.assigned_coupons.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3">
              <div className="mb-2 flex items-center gap-2">
                <Tag className="h-4 w-4 shrink-0 text-amber-500" />
                <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                  {t('customers.detail.couponsAssigned', {
                    count: customer.assigned_coupons.length,
                    n: String(customer.assigned_coupons.length),
                  })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {customer.assigned_coupons.map(
                  (c: {
                    id: string
                    code: string
                    discount_type: string
                    discount_value: number
                    valid_until: string | null
                    times_used: number
                  }) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-border-default bg-surface-elevated px-3 py-1.5 text-xs"
                    >
                      <span className="min-w-0 break-all font-mono font-bold text-foreground"><Ltr>{c.code}</Ltr></span>
                      <span className="text-foreground-muted">
                        {c.discount_type === 'percentage'
                          ? t('customers.detail.percentOff', { value: String(c.discount_value) })
                          : india
                            ? t('customers.detail.amountOff', { value: String(c.discount_value) })
                            : t('customers.abroad.amountOff', { amount: f.money(Number(c.discount_value)) })}
                      </span>
                      {c.times_used > 0 && <span className={badgeCls('green')}>{t('customers.detail.used')}</span>}
                      {c.valid_until && (
                        <span className="text-foreground-muted">
                          {t('customers.detail.until', { date: f.date(c.valid_until, { day: '2-digit', month: 'short' }) })}
                        </span>
                      )}
                    </div>
                  )
                )}
              </div>
            </div>
          )}
        </>
      }
      kpis={
        <WidgetArea area="customers.detail.kpis">
          <Kpi label={t('customers.detail.totalOrders')} value={f.number(totalOrders)} highlight />
          <Kpi label={t('customers.detail.lifetimeSpend')} value={india ? `₹${formatNumber(lifetime, { maximumFractionDigits: 0 })}` : f.money(lifetime, { fractionDigits: 0 })} />
          <Kpi
            label={t('customers.detail.avgOrder')}
            value={average === null ? '-' : india ? `₹${formatNumber(average)}` : f.money(average, { fractionDigits: 0 })}
          />
          <Kpi label={t('customers.detail.memberSince')} value={day(customer.created_at)} />
        </WidgetArea>
      }
      main={main}
      aside={aside}
    />
  )
}
