'use client'

import { pageHrefFrom, type PageUrls } from '@/lib/admin/page-urls'
import { useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Mail, Phone } from 'lucide-react'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import HoverCard from '@/components/ui/HoverCard'
import SubscriptionOrderBadge from '@/components/admin/SubscriptionOrderBadge'
import { useAp } from '@/contexts/AdminHostContext'
import { Badge, DataTable, StatusBadge, type DataCol, type LoadPage } from '@/components/admin/kit'
import OrderDetailModal from './OrderDetailModal'
import OrdersMobileList from './OrdersMobileList'
import { useMarketplaceBulk } from './marketplace-bulk'
import { useWarehouseBulk } from './warehouse-bulk'
import { useOrderBulk } from './order-bulk'
import { useWarehouseColumn } from './warehouse-column'
import { orderStatusMap, paymentStatusMap, sourceLabel, sourceTone } from './status-maps'
import { useOrderMoney } from './order-money'
import Ltr from '@/components/ui/Ltr'

const customerName = (o: any, guest: string) =>
  o.users ? `${o.users.first_name || ''} ${o.users.last_name || ''}`.trim() || o.customer_name || guest : o.customer_name || guest

function CustomerPopover({ order }: { order: any }) {
  const ap = useAp()
  const t = useTranslations('admin.commerce')
  const name = customerName(order, t('orders.guest'))
  const email = order.users?.email || order.customer_email
  const phone = order.users?.phone || order.customer_phone || order.billing_address?.phone
  return (
    <HoverCard
      trigger={
        <span className="inline-block max-w-[220px] cursor-default truncate align-bottom text-foreground underline decoration-dotted underline-offset-2 transition-colors hover:text-accent-500" title={name} onClick={e => e.stopPropagation()}>
          {name}
        </span>
      }
      align="left"
      side="bottom"
      width="260px"
    >
      <div className="space-y-2 p-3">
        <p className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{name}</p>
        {email && (
          <div className="flex items-center gap-2 text-xs text-foreground-secondary">
            <Mail className="h-3.5 w-3.5 shrink-0" />
            <a href={`mailto:${email}`} title={email} className="truncate hover:text-accent-500">
              {email}
            </a>
          </div>
        )}
        {phone && (
          <div className="flex items-center gap-2 text-xs text-foreground-secondary">
            <Phone className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 break-all"><Ltr>{phone}</Ltr></span>
          </div>
        )}
        {order.users?.id && (
          <div className="border-t border-border-default pt-1">
            <Link href={ap(`/admin/customers/${order.users.id}/view`)} className="text-xs font-medium text-accent-500 hover:text-accent-600">
              {t('orders.list.viewCustomerProfile')}
            </Link>
          </div>
        )}
      </div>
    </HoverCard>
  )
}

export default function OrdersTable({ orders, total, page, pageSize, backUrl, pageUrls, loadPage, checksBatches = false }: { orders: any[]; total: number; page: number; pageSize: number; backUrl: string; pageUrls: PageUrls; loadPage: LoadPage<any>; /** The store counts its stock: batches and serial numbers are picked per order. */ checksBatches?: boolean }) {
  const ap = useAp()
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  // DATE columns come as the server's midnight: India's zone keeps their day in any store.
  const dateCol = createFormatters(useLocale())
  const money = useOrderMoney()
  const india = useStoreIsIndia()
  const guest = t('orders.guest')
  const orderStatuses = orderStatusMap(t)
  const paymentStatuses = paymentStatusMap(t)
  const day: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }
  const canPackingSlips = useHasScope('packing_slips:read')
  const [selected, setSelected] = useState<any>(null)
  const canWriteOrders = useCanWrite('orders')
  const marketplaceBulk = useMarketplaceBulk()
  const warehouseBulk = useWarehouseBulk()
  const own = useOrderBulk(checksBatches)
  const bulk = [...own.actions, ...marketplaceBulk, ...warehouseBulk]
  const warehouseCol = useWarehouseColumn()
  const viewHref = (o: any) => ap(`/admin/orders/${o.id}/view?back=${encodeURIComponent(backUrl)}`)

  const cols: DataCol<any>[] = [
    {
      key: 'order_number',
      label: t('orders.columns.orderId'),
      sortParam: 'order_number',
      render: o => (
        <div onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 whitespace-nowrap">
          <HoverCard
            trigger={
              <a href={viewHref(o)} className="font-mono font-semibold text-accent-500 underline decoration-dotted underline-offset-2 hover:text-accent-600" onClick={e => e.stopPropagation()}>
                <Ltr>#{o.order_number || o.id.slice(0, 8)}</Ltr>
              </a>
            }
            align="left"
            side="bottom"
            width="260px"
          >
            <div className="space-y-2 p-3">
              <p className="font-mono text-sm font-semibold text-foreground"><Ltr>#{o.order_number || o.id.slice(0, 8)}</Ltr></p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                <span className="text-foreground-muted">{t('orders.columns.customer')}</span>
                <span className="truncate font-medium text-foreground" title={customerName(o, guest)}>{customerName(o, guest)}</span>
                <span className="text-foreground-muted">{t('orders.columns.date')}</span>
                <span className="text-foreground">{f.date(o.created_at, day)}</span>
                <span className="text-foreground-muted">{t('orders.columns.total')}</span>
                <span className="font-semibold text-foreground">{money(o.total_amount, o.currency)}</span>
                <span className="text-foreground-muted">{t('orders.columns.payment')}</span>
                <span>
                  <StatusBadge status={o.payment_status} map={paymentStatuses} />
                </span>
                <span className="text-foreground-muted">{t('orders.columns.source')}</span>
                <span className="text-foreground">{sourceLabel(o.source, t)}</span>
              </div>
            </div>
          </HoverCard>
          <SubscriptionOrderBadge subscriptionId={o.subscription_id} cycle={o.subscription_cycle} />
        </div>
        {o.external_order_id && (
          <div className="mt-0.5 max-w-[200px] truncate font-mono text-xs text-foreground-muted" title={t('orders.list.externalOrderTitle', { source: sourceLabel(o.source, t), id: o.external_order_id })}>
            {o.external_order_id}
          </div>
        )}
        {o.ajio_invoice && (
          <div className="mt-0.5 max-w-[200px] truncate font-mono text-xs text-foreground-muted" title={t('orders.list.ajioInvoiceNumber', { number: String(o.invoice_number ?? '') })}>
            {t('orders.list.ajioInvoiceNumber', { number: String(o.invoice_number ?? '') })}
          </div>
        )}
        </div>
      ),
    },
    { key: 'source', label: t('orders.columns.source'), sortParam: 'source', hideBelow: 'lg', render: o => <Badge tone={sourceTone(o.source)}>{sourceLabel(o.source, t)}</Badge> },
    {
      key: 'customer',
      label: t('orders.columns.customer'),
      sortParam: 'customer',
      render: o => (
        <div className="min-w-0">
          <CustomerPopover order={o} />
          <div className="mt-0.5 max-w-[220px] truncate text-xs text-foreground-muted" title={o.users?.email || o.customer_email || undefined}>{o.users?.email || o.customer_email}</div>
        </div>
      ),
    },
    {
      key: 'date',
      label: t('orders.columns.date'),
      sortParam: 'date',
      sortType: 'date',
      render: o => (
        <div className="whitespace-nowrap">
          <div className="text-sm text-foreground">{f.date(o.created_at, { day: 'numeric', month: 'numeric', year: 'numeric' })}</div>
          <div className="text-xs text-foreground-muted">{f.date(o.created_at, { hour: '2-digit', minute: '2-digit' })}</div>
        </div>
      ),
    },
    {
      key: 'edd',
      label: t('orders.columns.edd'),
      sortParam: 'edd',
      sortType: 'date',
      hideBelow: 'lg',
      render: o =>
        o.estimated_delivery_date ? (
          <span className="whitespace-nowrap text-sm text-foreground">{dateCol.date(o.estimated_delivery_date, day)}</span>
        ) : (
          <span className="text-foreground-muted">-</span>
        ),
    },
    { key: 'total', label: t('orders.columns.total'), sortParam: 'total', num: true, render: o => <span className="font-medium text-foreground">{money(o.total_amount, o.currency)}</span> },
    { key: 'payment', exportKey: 'payment_status', label: t('orders.columns.payment'), sortParam: 'payment', hideBelow: 'lg', render: o => <StatusBadge status={o.payment_status} map={paymentStatuses} /> },
    { key: 'status', label: t('orders.columns.status'), sortParam: 'status', render: o => <StatusBadge status={o.status} map={orderStatuses} /> },
    ...warehouseCol,
  ]

  return (
    <>
      <DataTable<any>
        mode="server"
        rows={orders}
        cols={cols}
        rowKey={o => o.id}
        exportKey="orders"
        ownColumns={{ list: 'orders' }}
        cardHead={{ title: 'order_number', status: 'status', amount: 'total' }}
        total={total}
        page={page}
        pageSize={pageSize}
        pageHref={pageHrefFrom(pageUrls)}
        loadPage={loadPage}
        onRowClick={setSelected}
        selectable={canWriteOrders}
        bulkActions={bulk}
        mobile={(rows, tick) => <OrdersMobileList orders={rows} backUrl={backUrl} tick={tick} />}
        empty={t('orders.list.empty')}
        rowActions={o => [
          { key: 'packing-slip', kind: 'print', label: t('orders.actions.packingSlip'), href: `/api/admin/packing-slips/${o.id}`, target: '_blank', hidden: !canPackingSlips },
          { key: 'shipping-label', kind: 'print', label: t('orders.actions.shippingLabel'), href: `/api/admin/orders/${o.id}/shipping-label?size=4R&print=1`, target: '_blank', hidden: !india || !o.awb_number || o.shipping_provider === 'manual' },
          { key: 'invoice', exportKey: 'invoice_number', kind: 'document', label: t('orders.actions.invoicePdf'), href: `/api/orders/${o.id}/invoice`, target: '_blank', hidden: !o.invoice_number || !!o.ajio_invoice },
          { key: 'view', kind: 'view', label: t('orders.actions.viewDetails'), href: viewHref(o) },
        ]}
      />
      <OrderDetailModal order={selected} onClose={() => setSelected(null)} />
      {own.dialog}
    </>
  )
}
