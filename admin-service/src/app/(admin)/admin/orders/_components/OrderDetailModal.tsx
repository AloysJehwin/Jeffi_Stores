'use client'

import { useEffect, useCallback, useState } from 'react'
import Link from 'next/link'
import { Calendar, FileText, Printer, Truck } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import type { Formatters } from '@jeffi/i18n'
import Ltr from '@/components/ui/Ltr'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { addressInOneLine } from '@/lib/site/address-lines'
import { useHasScope } from '@/contexts/AdminScopesContext'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import { ap } from '@/lib/shared/admin-path'
import CopySku from '@/components/ui/CopySku'
import { fmtQty } from '@/lib/shared/number-display'
import { soldUnitPrice } from '@/lib/orders/unit-price'
import { lineSku } from '@/lib/catalog/product-label'
import { Badge, Dialog, Field, Fields, StatusBadge } from '@/components/admin/kit'
import { orderStatusMap, paymentStatusMap, sourceLabel, sourceTone } from './status-maps'
import { useOrderMoney } from './order-money'

// The stored EDD is the only source: computeEdd at order time, then courier/admin updates.
function resolveOrderEdd(o: any, f: Formatters): string | null {
  const raw = o.estimated_delivery_date
  if (!raw) return null
  // A calendar day, so it reads the same in every zone.
  return f.date(String(raw).slice(0, 10), {
    day: 'numeric',
    month: 'short',
  })
}

interface Props {
  order: any | null
  onClose: () => void
}

const linkBtn = 'control-md border border-border-default bg-surface-secondary font-medium text-foreground hover:bg-surface'

export default function OrderDetailModal({ order, onClose }: Props) {
  const t = useTranslations('admin.commerce')
  const locale = useLocale()
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const region = useStoreConfig().region
  const money = useOrderMoney()
  const canPackingSlips = useHasScope('packing_slips:read')
  const [detail, setDetail] = useState<{ order: any; items: any[] } | null>(null)
  const [loading, setLoading] = useState(false)

  const fetchDetail = useCallback(async (id: string) => {
    setLoading(true)
    setDetail(null)
    try {
      const res = await fetch(`/api/admin/orders/${id}`)
      if (res.ok) setDetail(await res.json())
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (order) fetchDetail(order.id)
  }, [order, fetchDetail])

  const o = detail?.order || order
  const items: any[] = detail?.items || []
  const orderNum = o ? o.order_number || o.id.slice(0, 8) : ''
  const customer = o
    ? o.users
      ? `${o.users.first_name || ''} ${o.users.last_name || ''}`.trim() || o.customer_name || t('orders.guest')
      : o.customer_name || t('orders.guest')
    : ''
  const addr = o?.shipping_address || o?.billing_address
  // Only an all-digital order reaches 'granted', so it has nothing to pack or ship.
  const isAllDigital = o?.status === 'granted'
  const edd = o && !isAllDigital ? resolveOrderEdd(o, f) : null

  return (
    <Dialog
      open={!!order}
      onClose={onClose}
      size="xl"
      zIndex="z-[300]"
      title={<Ltr className="font-mono">#{orderNum}</Ltr>}
      description={
        o &&
        `${f.date(o.created_at, { day: 'numeric', month: 'short', year: 'numeric' })} · ${f.date(o.created_at, { hour: '2-digit', minute: '2-digit' })}`
      }
      footer={
        order && (
          <>
            {canPackingSlips && !isAllDigital && (
              <a href={`/api/admin/packing-slips/${order.id}`} target="_blank" rel="noopener noreferrer" className={linkBtn}>
                <Printer className="h-3.5 w-3.5" /> {t('orders.actions.packingSlip')}
              </a>
            )}
            {india && o?.awb_number && o.shipping_provider !== 'manual' && (
              <a href={`/api/admin/orders/${order.id}/shipping-label?size=4R&print=1`} target="_blank" rel="noopener noreferrer" className={linkBtn}>
                <Truck className="h-3.5 w-3.5" /> {t('orders.actions.shippingLabel')}
              </a>
            )}
            {order.ajio_invoice ? (
              <span className="self-center text-sm text-foreground-muted [overflow-wrap:anywhere]">{t('orders.list.ajioInvoiceNumber', { number: String(order.invoice_number ?? '') })}</span>
            ) : (
              o?.invoice_number && (
                <a href={`/api/orders/${order.id}/invoice`} target="_blank" rel="noopener noreferrer" className={linkBtn}>
                  <FileText className="h-3.5 w-3.5" /> {t('orders.actions.invoicePdf')}
                </a>
              )
            )}
            <Link href={ap(`/admin/orders/${order.id}/view`)} className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600">
              {t('orders.detail.fullDetails')}
            </Link>
          </>
        )
      }
    >
      {o && (
        <div className={`space-y-5 ${loading ? 'opacity-60' : ''}`}>
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={o.status} map={orderStatusMap(t)} />
            <StatusBadge status={o.payment_status} map={paymentStatusMap(t)} />
            <Badge tone={sourceTone(o.source)}>{sourceLabel(o.source, t)}</Badge>
            {edd && (
              <Badge tone="blue">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3" /> {t('orders.detail.edd', { date: edd })}
                </span>
              </Badge>
            )}
          </div>

          <Fields>
            <Field
              label={t('orders.columns.customer')}
              value={
                <div>
                  <p className="font-semibold">{customer}</p>
                  {(o.users?.email || o.customer_email) && <p className="text-xs text-foreground-secondary">{o.users?.email || o.customer_email}</p>}
                  {(o.users?.phone || o.customer_phone || o.billing_address?.phone) && <p className="text-xs text-foreground-secondary">{o.users?.phone || o.customer_phone || o.billing_address?.phone}</p>}
                  {o.users?.id && (
                    <Link href={ap(`/admin/customers/${o.users.id}/view`)} className="mt-1 inline-block text-xs text-accent-500 hover:underline">
                      {t('orders.detail.viewCustomer')}
                    </Link>
                  )}
                </div>
              }
            />
            <Field
              label={t('orders.detail.shippingAddress')}
              value={!addr ? null : india || !region ? [addr.address_line1, addr.address_line2, addr.city, addr.state, addr.postal_code].filter(Boolean).join(', ') : addressInOneLine({ ...addr, line1: addr.address_line1, line2: addr.address_line2 }, region.country, locale)}
            />
          </Fields>

          <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-secondary p-3 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1 sm:grid-cols-4">
            <div>
              <p className="text-xs text-foreground-muted">{t('orders.amounts.subtotal')}</p>
              <p className="text-sm font-semibold tabular-nums text-foreground">{money(o.subtotal, o.currency)}</p>
            </div>
            {Number(o.discount_amount) > 0 && (
              <div>
                <p className="text-xs text-foreground-muted">{t('orders.amounts.discount')}</p>
                <p className="text-sm font-semibold tabular-nums text-red-500">-{money(o.discount_amount, o.currency)}</p>
              </div>
            )}
            {Number(o.business_discount_amount) > 0 && (
              <div>
                <p className="text-xs text-foreground-muted">{t('orders.amounts.businessDiscount')}</p>
                <p className="text-sm font-semibold tabular-nums text-red-500">-{money(o.business_discount_amount, o.currency)}</p>
              </div>
            )}
            {Number(o.shipping_amount) > 0 && (
              <div>
                <p className="text-xs text-foreground-muted">{t('orders.amounts.shipping')}</p>
                <p className="text-sm font-semibold tabular-nums text-foreground">{money(o.shipping_amount, o.currency)}</p>
              </div>
            )}
            <div>
              <p className="text-xs text-foreground-muted">{t('orders.columns.total')}</p>
              <p className="text-sm font-bold tabular-nums text-foreground">{money(o.total_amount, o.currency)}</p>
            </div>
          </div>

          {items.length > 0 && (
            <div>
              <p className="mb-2 text-xs uppercase tracking-wide text-foreground-muted">{t('orders.detail.itemsHeading', { count: items.length })}</p>
              <div className="overflow-x-auto rounded-lg border border-border-default">
                <table className="table-stack w-full min-w-[540px] table-fixed text-sm sm:min-w-0">
                  <thead>
                    <tr className="border-b border-border-default bg-surface-secondary/50 text-xs text-foreground-muted">
                      <th className="w-[45%] px-3 py-2 text-start font-medium">{t('orders.items.product')}</th>
                      {/* i18n-ignore */}
                      <th className="w-[15%] px-3 py-2 text-start font-medium">SKU</th>
                      <th className="w-[12%] px-3 py-2 text-end font-medium">{t('orders.items.qty')}</th>
                      <th className="w-[14%] px-3 py-2 text-end font-medium">{t('orders.items.unit')}</th>
                      <th className="w-[14%] px-3 py-2 text-end font-medium">{t('orders.columns.total')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item: any) => (
                      <tr key={item.id} className="border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/40">
                        <td className="px-3 py-2 font-medium text-foreground">
                          <p className="truncate" title={item.product_name}>
                            {item.product_name}
                          </p>
                          {item.variant_name && <p className="truncate text-xs text-foreground-muted" title={item.variant_name}>{item.variant_name}</p>}
                          <ProductWarningBadges fragile={item.fragile} hazardous={item.hazardous} flammable={item.flammable} size="xs" />
                          {item.is_digital && (
                            <span className="mt-0.5 inline-block">
                              <Badge tone="green">{t('orders.items.digital')}</Badge>
                            </span>
                          )}
                        </td>
                        <td data-label="SKU" className="truncate px-3 py-2 text-xs text-foreground-muted" title={lineSku(item) || undefined}>
                          <span className="inline-flex items-center gap-1">
                            {lineSku(item) || '-'}
                            <CopySku sku={lineSku(item)} />
                          </span>
                        </td>
                        <td data-label={t('orders.items.qty')} className="px-3 py-2 text-end tabular-nums text-foreground">{fmtQty(item.quantity)}</td>
                        <td data-label={t('orders.items.unit')} className="px-3 py-2 text-end tabular-nums text-foreground">{india ? <>₹{f.number(soldUnitPrice(item))}</> : money(soldUnitPrice(item), o.currency)}</td>
                        <td data-label={t('orders.columns.total')} className="px-3 py-2 text-end font-semibold tabular-nums text-foreground">{india ? <>₹{f.number(Number(item.total_price))}</> : money(item.total_price, o.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {loading && !detail && <p className="text-center text-xs text-foreground-muted">{t('orders.detail.loading')}</p>}
        </div>
      )}
    </Dialog>
  )
}
