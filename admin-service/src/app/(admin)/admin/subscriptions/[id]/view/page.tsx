import { recordId } from '@/lib/admin/record-id'
import Link from 'next/link'
import ShareMenu from '@/components/admin/share/ShareMenu'
import TextOnWhatsAppButton from '@/components/admin/whatsapp/TextOnWhatsAppButton'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { getAdminSubscriptionDetail } from '@/lib/queries/subscriptions'
import { Badge, Card, DetailHeader, EmptyState, EntityPage, Field, Fields, StatusBadge } from '@/components/admin/kit'
import { headers } from 'next/headers'
import { ChangeLog } from '@/components/admin/change-log'
import RecordReplies from '@/components/admin/replies/RecordReplies'
import { hasScope } from '@/lib/auth/scopes'
import { unitWords } from '@/lib/catalog/unit-words'
import { countText, formatters, intervalText, statusMap } from '../../_status'
import SubscriptionActions from '../SubscriptionActions'
import SubscriptionCycles from '../SubscriptionCycles'
import Ltr from '@/components/ui/Ltr'

export const dynamic = 'force-dynamic'
export const revalidate = 0

type Sub = Record<string, unknown>
const str = (v: unknown) => (v == null ? null : String(v))

export default async function SubscriptionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const id = recordId((await params).id)
  const [detail, host] = await Promise.all([getAdminSubscriptionDetail(id), getHost()])
  if (!detail) notFound()
  const h = await headers()
  const canWrite = hasScope(h.get('x-user-role') || '', JSON.parse(h.get('x-user-scopes') || '[]'), 'subscriptions:write')
  const { subscription: s, customer, product, cycles } = detail
  const sub = s as Sub & typeof s
  const status = String(sub.status)
  const t = await getTranslations('admin.commerce')
  const locale = await getLocale()
  const { inr, fmtDate } = formatters(locale)
  const unitWord = unitWords(await getTranslations('ui.units'), locale)
  const statuses = statusMap(t)
  const snap = (sub.address_snapshot ?? null) as Record<string, string | undefined> | null
  const address = snap
    ? {
        name: snap.full_name ?? snap.name,
        line1: snap.address_line1 ?? snap.line1,
        city: snap.city,
        state: snap.state,
        pincode: snap.postal_code ?? snap.pincode,
      }
    : null

  const fields: [string, React.ReactNode][] = [
    [t('subscriptions.cols.plan'), `${intervalText(t, sub.interval, String(sub.intervalLabel))}${countText(sub.quantity, sub.buy_unit, unitWord)}`],
    [t('subscriptions.cols.perCycle'), inr(sub.amount)],
    [t('subscriptions.detail.shippingPerCycle'), inr(Number(sub.shipping_paise || 0) / 100)],
    [t('subscriptions.detail.type'), sub.is_digital ? t('subscriptions.table.digital') : t('subscriptions.detail.physical')],
    [
      t('subscriptions.detail.cyclesPaid'),
      sub.totalCycles
        ? t('subscriptions.table.cycleOf', { current: String(sub.current_cycle), total: String(sub.totalCycles) })
        : t('subscriptions.detail.untilCancelled', { current: String(sub.current_cycle) }),
    ],
    [
      t('subscriptions.detail.commitment'),
      sub.min_cycles ? t('subscriptions.detail.minimum', { count: Number(sub.min_cycles), shown: String(sub.min_cycles) }) : t('subscriptions.detail.none'),
    ],
    [t('subscriptions.detail.currentPeriod'), `${fmtDate(str(sub.current_start))} – ${fmtDate(str(sub.current_end))}`],
    [t('subscriptions.detail.accessUntil'), fmtDate(str(sub.access_expires_at))],
    [t('subscriptions.detail.collectedBy'), sub.collecting_account === 'own' ? t('subscriptions.detail.storeAccount') : t('subscriptions.detail.platformAccount')],
    [t('subscriptions.detail.razorpayId'), str(sub.razorpay_subscription_id) || '—'],
    [t('subscriptions.detail.consent'), sub.consent_at ? `${sub.consent_version ?? ''} · ${fmtDate(str(sub.consent_at))}` : '—'],
    [t('subscriptions.detail.started'), fmtDate(str(sub.created_at))],
  ]
  if (sub.paused_at) fields.push([t('subscriptions.status.paused'), fmtDate(str(sub.paused_at))])
  if (sub.cancelled_at) fields.push([t('subscriptions.status.cancelled'), fmtDate(str(sub.cancelled_at))])

  return (
    <EntityPage
      header={
        <DetailHeader
          back={{ href: ap('/admin/subscriptions', host), label: t('subscriptions.title') }}
          title={product?.name ?? t('subscriptions.detail.fallbackTitle')}
          status={
            <>
              <StatusBadge status={status} map={statuses} label={statuses[status]?.label ?? String(sub.statusLabel)} />
              {sub.cancel_at_cycle_end && status !== 'cancelled' ? <Badge tone="red">{t('subscriptions.detail.cancelsAtEnd')}</Badge> : null}
            </>
          }
          actions={<>
            <ShareMenu record={{ kind: 'subscription', id }} title={product?.name ?? t('subscriptions.detail.fallbackTitle')} />
            {customer?.phone && <TextOnWhatsAppButton kind="customer" id={customer.id} />}
            <SubscriptionActions id={id} status={status} cancelAtCycleEnd={!!sub.cancel_at_cycle_end} autopay={sub.billing_provider === 'phonepe'} />
          </>}
        />
      }
      main={
        <>
          <Card title={t('subscriptions.detail.details')}>
            <Fields>
              {fields.map(([k, v]) => (
                <Field key={k} label={k} value={v} />
              ))}
            </Fields>
          </Card>
          <Card title={t('subscriptions.detail.cycles')} flush>
            {cycles.length === 0 ? (
              <EmptyState bare title={t('subscriptions.detail.noCycles')} />
            ) : (
              <SubscriptionCycles cycles={cycles.map(c => ({ ...c, orderHref: c.order ? ap(`/admin/orders/${c.order.id}`, host) : null }))} />
            )}
          </Card>
        </>
      }
      aside={
        <>
          <Card title={t('subscriptions.cols.customer')}>
            {customer ? (
              <div className="text-sm">
                <Link href={ap(`/admin/customers/${customer.id}`, host)} className="font-medium text-accent-500 hover:underline">
                  {customer.name}
                </Link>
                {customer.email && <p className="text-foreground-secondary break-words"><Ltr>{customer.email}</Ltr></p>}
                {customer.phone && <p className="text-foreground-secondary"><Ltr>{customer.phone}</Ltr></p>}
              </div>
            ) : (
              <p className="text-sm text-foreground-muted">{t('subscriptions.detail.unknownCustomer')}</p>
            )}
          </Card>
          {address && (
            <Card title={t('subscriptions.detail.deliveryAddress')}>
              <p className="text-sm text-foreground">{address.name}</p>
              <p className="text-sm text-foreground-secondary"><bdi>{[address.line1, address.city, address.state, address.pincode].filter(Boolean).join(', ')}</bdi></p>
            </Card>
          )}
          <RecordReplies entityType="subscriptions" entityId={id} canWrite={canWrite} />
          <ChangeLog kind="subscription" id={id} variant="compact" />
        </>
      }
    />
  )
}
