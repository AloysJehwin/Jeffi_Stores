'use client'

import { useState } from 'react'
import { Eye, FileText, Printer, Truck } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import Ltr from '@/components/ui/Ltr'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useAp } from '@/contexts/AdminHostContext'
import { useHasScope } from '@/contexts/AdminScopesContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import SubscriptionOrderBadge from '@/components/admin/SubscriptionOrderBadge'
import { Badge, StatusBadge } from '@/components/admin/kit'
import { orderStatusMap, paymentStatusMap, sourceLabel, sourceTone } from './status-maps'
import { useOrderMoney } from './order-money'

interface Props {
  orders: any[]
  backUrl: string
  /** Puts an order's tick box beside its card. */
  tick?: (order: any, card: React.ReactNode) => React.ReactNode
}

function customerName(order: any, guest: string) {
  return order.users
    ? `${order.users.first_name || ''} ${order.users.last_name || ''}`.trim() || order.customer_name || guest
    : order.customer_name || guest
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  const title = typeof value === 'string' ? value : undefined
  return (
    <div className="min-w-0">
      <p className="text-xs text-foreground-muted">{label}</p>
      <p className="text-sm text-foreground font-medium break-all" title={title}>{value}</p>
    </div>
  )
}

export default function OrdersMobileList({ orders, backUrl, tick = (_, card) => card }: Props) {
  const ap = useAp()
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  // DATE columns come as the server's midnight: India's zone keeps their day in any store.
  const dateCol = createFormatters(useLocale())
  const money = useOrderMoney()
  const guest = t('orders.guest')
  const orderStatuses = orderStatusMap(t)
  const paymentStatuses = paymentStatusMap(t)
  const shortDate = (v: string) => f.date(v, { day: 'numeric', month: 'numeric', year: 'numeric' })
  const canPackingSlips = useHasScope('packing_slips:read')
  const [selected, setSelected] = useState<any>(null)
  const [actionsOpen, setActionsOpen] = useState(false)

  function buildActions(order: any): MobileAction[] {
    const actions: MobileAction[] = [
      {
        key: 'view',
        label: t('orders.mobile.viewFull'),
        icon: <Eye className="w-4 h-4" />,
        href: ap(`/admin/orders/${order.id}/view?back=${encodeURIComponent(backUrl)}`),
      },
    ]
    if (canPackingSlips && order.status !== 'granted') {
      actions.push({
        key: 'packing',
        label: t('orders.mobile.packingSlip'),
        icon: <Printer className="w-4 h-4" />,
        onSelect: () => window.open(`/api/admin/packing-slips/${order.id}`, '_blank', 'noopener,noreferrer'),
      })
    }
    // The label is the booked courier's: none for the store's own carrier.
    if (india && order.awb_number && order.shipping_provider !== 'manual') {
      actions.push({
        key: 'label',
        label: t('orders.mobile.shippingLabel'),
        icon: <Truck className="w-4 h-4" />,
        onSelect: () =>
          window.open(`/api/admin/orders/${order.id}/shipping-label?size=4R&print=1`, '_blank', 'noopener,noreferrer'),
      })
    }
    if (order.invoice_number && !order.ajio_invoice) {
      actions.push({
        key: 'invoice',
        label: t('orders.actions.invoicePdf'),
        icon: <FileText className="w-4 h-4" />,
        onSelect: () => window.open(`/api/orders/${order.id}/invoice`, '_blank', 'noopener,noreferrer'),
      })
    }
    return actions
  }

  return (
    <div className="space-y-3">
      <>
          {orders.map((order: any) => tick(order,
            <MobileListCard
              key={order.id}
              ownId={order.id}
              ariaLabel={t('orders.mobile.openOrder', { number: String(order.order_number || order.id.slice(0, 8)) })}
              href={ap(`/admin/orders/${order.id}/view?back=${encodeURIComponent(backUrl)}`)}
              name={`#${order.order_number || order.id.slice(0, 8)}`}
              onTap={() => setSelected(order)}
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                {/* Never shortened: it tells two orders apart. */}
                <span className="min-w-0 text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                  <Ltr>#{order.order_number || order.id.slice(0, 8)}</Ltr>
                </span>
                <span className="flex shrink-0">
                  <StatusBadge status={order.status} map={orderStatuses} />
                </span>
              </div>
              {order.external_order_id && <div className="-mt-1 mb-2 truncate font-mono text-xs text-foreground-muted" title={order.external_order_id}>{order.external_order_id}</div>}
              {order.ajio_invoice && <div className="-mt-1 mb-2 truncate font-mono text-xs text-foreground-muted">{t('orders.list.ajioInvoiceNumber', { number: String(order.invoice_number ?? '') })}</div>}
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-sm text-foreground truncate" title={customerName(order, guest)}>{customerName(order, guest)}</span>
                <span className="text-sm font-semibold tabular-nums text-foreground shrink-0">{money(order.total_amount, order.currency)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground-muted">
                  {shortDate(order.created_at)}
                  <Badge tone={sourceTone(order.source)}>{sourceLabel(order.source, t)}</Badge>
                  <SubscriptionOrderBadge subscriptionId={order.subscription_id} cycle={order.subscription_cycle} />
                </span>
                <StatusBadge status={order.payment_status} map={paymentStatuses} />
              </div>
            </MobileListCard>
          ))}

          <MobileDetailSheet
            open={!!selected}
            onClose={() => setSelected(null)}
            title={selected ? `#${selected.order_number || selected.id.slice(0, 8)}` : ''}
            subtitle={selected ? customerName(selected, guest) : undefined}
            footer={
              <button
                type="button"
                onClick={() => setActionsOpen(true)}
                className="control-md w-full justify-center bg-accent-500 font-semibold text-white hover:bg-accent-600"
              >
                {t('orders.mobile.actions')}
              </button>
            }
          >
            {selected && (
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap gap-2">
                  <StatusBadge status={selected.status} map={orderStatuses} />
                  <StatusBadge status={selected.payment_status} map={paymentStatuses} />
                  <Badge tone={sourceTone(selected.source)}>{sourceLabel(selected.source, t)}</Badge>
                </div>
                <div>
                  <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1">{t('orders.columns.total')}</p>
                  <p className="text-xl font-bold tabular-nums text-foreground">{money(selected.total_amount, selected.currency)}</p>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border-default pt-4">
                  <Field label={t('orders.columns.customer')} value={customerName(selected, guest)} />
                  <Field label={t('orders.mobile.contact')} value={selected.users?.email || selected.customer_email || '—'} />
                  <Field label={t('orders.columns.date')} value={shortDate(selected.created_at)} />
                  <Field
                    label={t('orders.columns.edd')}
                    value={
                      selected.estimated_delivery_date
                        ? dateCol.date(selected.estimated_delivery_date, {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })
                        : '—'
                    }
                  />
                  <Field label={india ? 'AWB' : t('invoices.detail.tracking')} value={selected.awb_number || '—'} />
                  <Field label={selected.ajio_invoice ? t('orders.list.ajioInvoice') : t('orders.mobile.invoice')} value={selected.invoice_number || '—'} />
                </div>
              </div>
            )}
          </MobileDetailSheet>

          <MobileActionSheet
            open={actionsOpen && !!selected}
            onClose={() => setActionsOpen(false)}
            title={selected ? `#${selected.order_number || selected.id.slice(0, 8)}` : undefined}
            actions={selected ? buildActions(selected) : []}
          />
      </>
    </div>
  )
}
