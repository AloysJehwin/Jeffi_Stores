'use client'

import { useAuth } from '@/contexts/AuthContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useEffect, useState, useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useUnitWord } from '@/components/shared/UnitLabel'
import { addressCountry, countryLine, localityLine } from '@/lib/site/address-lines'
import { formatDate, TIME_ZONE, zonedToday } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import Image from 'next/image'
import AccountMobileHeader from '@/components/visitor/AccountMobileHeader'
import { useAccountSearch } from '@/contexts/AccountSearchContext'
import { useInfiniteList, fetchJson, InfiniteFooter } from '@/components/admin/kit/infinite'
import { PaymentOnItsWay } from '@/components/shared/StripePayRow'
import { OrdersListSkeleton, OrderCardsSkeleton } from '@/components/visitor/skeletons/account'
import { useOrderStatusLabel } from './_lib/useOrderStatusLabel'
import Ltr from '@/components/ui/Ltr'

interface OrderItem {
  id: string
  product_id: string
  product_name: string
  quantity: number
  unit_price: number
  total_price: number
  buy_mode?: string
  buy_unit?: string | null
  products: {
    slug: string
    extra_delivery_days?: number | null
    product_images: Array<{
      thumbnail_url: string
      is_primary: boolean
    }>
  }
}

interface Order {
  id: string
  order_number: string
  created_at: string
  status: string
  payment_status: string
  total_amount: number
  subtotal: number
  awb_number: string | null
  estimated_delivery_date: string | null
  addresses: {
    address_line1: string
    address_line2?: string
    city: string
    state: string
    postal_code: string
    country?: string | null
    country_code?: string | null
  }
  order_items: OrderItem[]
}

function resolveOrderEdd(order: Order, locale: string): string | null {
  if (!order.estimated_delivery_date) return null
  // A calendar day, read in UTC so no time zone moves it.
  return formatDate(order.estimated_delivery_date + 'T00:00:00Z', locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }, 'UTC')
}
const AFTER_DELIVERY = ['return_requested', 'return_approved', 'return_received', 'return_rejected']
function getEddDisplay(
  order: Order,
  edd: string,
  t: ReturnType<typeof useTranslations>,
  zone: string
): { label: string; color: string } {
  // A return is asked for a delivered order only: it stays delivered.
  if (order.status === 'delivered' || AFTER_DELIVERY.includes(order.status))
    return {
      label: edd ? t('orders.edd.deliveredOn', { date: edd }) : t('orders.edd.delivered'),
      color: 'text-green-600 dark:text-green-400',
    }
  if (order.status === 'out_for_delivery')
    return { label: t('orders.edd.arrivingToday'), color: 'text-accent-500' }
  // Today in the store's zone, as a local midnight like eddDate.
  const today = new Date(zonedToday(zone) + 'T00:00:00')
  // Compare the stored day, not the formatted text, which is in the visitor's language.
  const eddDate = new Date(String(order.estimated_delivery_date).slice(0, 10) + 'T00:00:00')
  const diffDays = Math.round((eddDate.getTime() - today.getTime()) / 86400000)
  if (diffDays === 0) return { label: t('orders.edd.arrivingToday'), color: 'text-accent-500' }
  if (diffDays === 1) return { label: t('orders.edd.arrivingTomorrow'), color: 'text-accent-500' }
  if (diffDays < 0)
    return { label: t('orders.edd.delayed', { date: edd }), color: 'text-orange-500 dark:text-orange-400' }
  return { label: t('orders.edd.estimated', { date: edd }), color: 'text-foreground-muted' }
}

function getStatusColor(status: string) {
  switch (status) {
    case 'pending':
      return 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300'
    case 'confirmed':
      return 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300'
    case 'shipped':
      return 'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300'
    case 'out_for_delivery':
      return 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-800 dark:text-indigo-300'
    case 'delivered':
    case 'granted':
      return 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300'
    case 'cancel_requested':
      return 'bg-orange-100 dark:bg-orange-900/30 text-orange-800 dark:text-orange-300'
    case 'cancelled':
      return 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300'
    case 'return_requested':
      return 'bg-orange-100 dark:bg-orange-900/30 text-orange-800 dark:text-orange-300'
    case 'return_approved':
    case 'return_received':
      return 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300'
    case 'return_rejected':
      return 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300'
    case 'returned':
      return 'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300'
    default:
      return 'bg-surface-secondary text-foreground'
  }
}

export default function OrdersPage() {
  const { user, isLoading } = useAuth()
  const t = useTranslations('account')
  const unitWord = useUnitWord()
  const locale = useLocale()
  const f = useStoreFormatters()
  const fmt = (n: number | string | null | undefined) => f.money(Number(n))
  const zone = useStoreConfig().region?.timeZone || TIME_ZONE
  const statusLabel = useOrderStatusLabel()
  const router = useLocaleRouter()
  const { query: searchQuery, register } = useAccountSearch()
  const confirm = useConfirm()
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null)
  const PAGE_SIZE = 10
  const list = useInfiniteList<Order>({
    key: user ? 'orders' : null,
    pageSize: PAGE_SIZE,
    getKey: o => o.id,
    fetchPage: async (p, signal) => {
      const data = await fetchJson<{ orders: Order[]; total: number; pageSize?: number }>(`/api/orders?page=${p}`, signal)
      return { rows: data.orders || [], total: data.total ?? null }
    },
  })
  const orders = list.rows
  const total = list.total ?? 0
  const loading = list.loading
  const initialLoading = list.loading && orders.length === 0

  const suggestions = useMemo(() => {
    const set = new Set<string>()
    orders.forEach(o => {
      set.add(o.order_number)
      set.add(statusLabel(o.status))
      o.order_items.forEach(i => set.add(i.product_name))
    })
    return Array.from(set)
  }, [orders, statusLabel])

  useEffect(() => {
    register({ suggestions, placeholder: t('orders.searchPlaceholder') })
  }, [suggestions, register, t])

  const filteredOrders = useMemo(() => {
    if (!searchQuery.trim()) return orders
    const q = searchQuery.toLowerCase()
    return orders.filter(
      o =>
        o.order_number.toLowerCase().includes(q) ||
        statusLabel(o.status).toLowerCase().includes(q) ||
        o.order_items.some(i => i.product_name.toLowerCase().includes(q))
    )
  }, [orders, searchQuery, statusLabel])

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login?redirect=/account/orders')
    }
  }, [user, isLoading, router])

  const handleCancelOrder = async (orderId: string) => {
    const ok = await confirm({
      title: t('orders.cancelConfirm.title'),
      message: t('orders.cancelConfirm.message'),
      confirmLabel: t('orders.cancelConfirm.confirm'),
      cancelLabel: t('orders.cancelConfirm.keep'),
      variant: 'danger',
    })
    if (!ok) return
    setCancellingOrderId(orderId)
    try {
      await fetch(`/api/orders/${orderId}/cancel`, { method: 'POST' })
      list.reload()
    } catch {
    } finally {
      setCancellingOrderId(null)
    }
  }

  if (isLoading || initialLoading) return <OrdersListSkeleton />

  if (!user) {
    return null
  }

  return (
    <div className="bg-surface min-h-screen">
      {/* Mobile header */}
      <AccountMobileHeader />

      <div className="container mx-auto px-4 pt-4 pb-8">
        <PaymentOnItsWay refresh={list.reload} />
        <div>
          {filteredOrders.length === 0 && !loading ? (
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-6 sm:p-12 text-center">
              <svg
                className="w-16 h-16 text-foreground-muted mx-auto mb-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
                />
              </svg>
              <h3 className="ui-heading text-xl font-semibold text-foreground mb-2">{t('orders.empty.title')}</h3>
              <p className="text-foreground-secondary mb-6">{t('orders.empty.body')}</p>
              <LocaleLink
                href="/products"
                className="ui-btn inline-block px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 bg-accent-500 hover:bg-accent-600 text-white rounded-lg font-semibold transition-colors"
              >
                {t('orders.empty.cta')}
              </LocaleLink>
            </div>
          ) : loading ? (
            <OrderCardsSkeleton />
          ) : (
            <div className="space-y-4">
              {filteredOrders.map(order => {
                const firstItem = order.order_items[0]
                const firstItemImage =
                  firstItem?.products?.product_images?.find(img => img.is_primary) ||
                  firstItem?.products?.product_images?.[0]
                const extraItems = order.order_items.length - 1
                const orderDate = f.date(order.created_at, {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })

                return (
                  <div
                    key={order.id}
                    className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default overflow-hidden"
                  >
                    {/* Mobile card — compact header + first item only */}
                    <div className="sm:hidden">
                      <div className="bg-surface border-b border-border-default px-4 py-3">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <LocaleLink
                            href={`/account/orders/${order.id}`}
                            className="font-mono text-sm font-semibold text-foreground hover:text-accent-500 hover:underline transition-colors truncate max-md:relative max-md:z-[1] max-md:py-3 max-md:-my-3"
                          >
                            <Ltr>{order.order_number}</Ltr>
                          </LocaleLink>
                          <span
                            className={`ui-badge flex-shrink-0 inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusColor(order.status)}`}
                          >
                            {statusLabel(order.status)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground-secondary">
                          <span>{orderDate}</span>
                          <span className="w-px h-3 bg-border-default" />
                          <span className="font-semibold text-foreground">{fmt(order.total_amount)}</span>
                          {(() => {
                            const e = resolveOrderEdd(order, locale)
                            return e && !['cancelled', 'returned'].includes(order.status) ? (
                              <>
                                <span className="w-px h-3 bg-border-default" />
                                <span className={`font-medium ${getEddDisplay(order, e, t, zone).color}`}>
                                  {getEddDisplay(order, e, t, zone).label}
                                </span>
                              </>
                            ) : null
                          })()}
                        </div>
                      </div>
                      <div className="px-4 py-3">
                        {firstItem && (
                          <div className="flex gap-3 items-center">
                            <div className="w-12 h-12 flex-shrink-0 bg-surface rounded-lg overflow-hidden border border-border-default">
                              {firstItemImage ? (
                                <img
                                  src={firstItemImage.thumbnail_url}
                                  alt={firstItem.product_name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <svg
                                    className="w-5 h-5 text-foreground-muted"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                  >
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      strokeWidth={2}
                                      d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                                    />
                                  </svg>
                                </div>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-foreground truncate">{firstItem.product_name}</p>
                              <p className="text-xs text-foreground-secondary mt-0.5">
                                {t('orders.qtyShort', {
                                  quantity:
                                    firstItem.buy_mode === 'weight' || firstItem.buy_mode === 'length'
                                      ? `${Number(firstItem.quantity).toFixed(3)} ${unitWord(firstItem.buy_unit)}`
                                      : Math.round(Number(firstItem.quantity)),
                                })}
                                {extraItems > 0 && (
                                  <span className="ms-1.5 text-foreground-muted">
                                    {t('orders.moreItems', { count: extraItems })}
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>
                        )}
                        <div className="mt-3 pt-1 border-t border-border-default flex items-center justify-between gap-2">
                          <LocaleLink
                            href={`/account/orders/${order.id}`}
                            className="inline-flex min-h-11 items-center text-accent-600 hover:text-accent-700 dark:text-accent-400 dark:hover:text-accent-300 font-medium text-sm"
                          >
                            {t('orders.viewDetails')}
                            <svg className="w-4 h-4 ms-1 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                            </svg>
                          </LocaleLink>
                          {(order.status === 'pending' || order.status === 'confirmed') && (
                            <button
                              type="button"
                              onClick={() => handleCancelOrder(order.id)}
                              disabled={cancellingOrderId === order.id}
                              className="inline-flex min-h-11 items-center text-end text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 text-xs font-medium disabled:opacity-50"
                            >
                              {cancellingOrderId === order.id ? t('orders.submitting') : t('orders.requestCancellation')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Desktop card — full layout */}
                    <div className="hidden sm:block">
                      <div className="bg-surface border-b border-border-default px-6 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="flex flex-wrap items-center gap-6">
                            <div>
                              <p className="text-xs text-foreground-muted mb-1">{t('orders.orderNumber')}</p>
                              <LocaleLink
                                href={`/account/orders/${order.id}`}
                                className="font-mono text-sm font-medium text-foreground hover:text-accent-500 hover:underline transition-colors"
                              >
                                <Ltr>{order.order_number}</Ltr>
                              </LocaleLink>
                            </div>
                            <div>
                              <p className="text-xs text-foreground-muted mb-1">{t('orders.orderDate')}</p>
                              <p className="text-sm text-foreground">{orderDate}</p>
                            </div>
                            <div>
                              <p className="text-xs text-foreground-muted mb-1">{t('orders.total')}</p>
                              <p className="text-sm font-semibold text-foreground">{fmt(order.total_amount)}</p>
                            </div>
                            {(() => {
                              const e = resolveOrderEdd(order, locale)
                              return e && !['cancelled', 'returned'].includes(order.status) ? (
                                <div>
                                  <p className="text-xs text-foreground-muted mb-1">{t('orders.delivery')}</p>
                                  <p className={`text-sm font-medium ${getEddDisplay(order, e, t, zone).color}`}>
                                    {getEddDisplay(order, e, t, zone).label}
                                  </p>
                                </div>
                              ) : null
                            })()}
                          </div>
                          <span
                            className={`ui-badge inline-flex items-center px-3 py-1 rounded-full text-xs font-medium ${getStatusColor(order.status)}`}
                          >
                            {statusLabel(order.status)}
                          </span>
                        </div>
                      </div>
                      <div className="p-6">
                        <div className="space-y-4">
                          {order.order_items.slice(0, 2).map(item => {
                            const primaryImage =
                              item.products?.product_images?.find(img => img.is_primary) ||
                              item.products?.product_images?.[0]
                            return (
                              <div key={item.id} className="flex gap-4">
                                <div className="relative w-20 h-20 flex-shrink-0 bg-surface-elevated rounded-lg overflow-hidden border border-border-default">
                                  {primaryImage ? (
                                    <img
                                      src={primaryImage.thumbnail_url}
                                      alt={item.product_name}
                                      className="w-full h-full object-cover rounded-lg"
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center">
                                      <svg
                                        className="w-8 h-8 text-foreground-muted"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                      >
                                        <path
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          strokeWidth={2}
                                          d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                                        />
                                      </svg>
                                    </div>
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <LocaleLink
                                    href={`/products/${item.products?.slug}`}
                                    className="font-medium text-foreground hover:text-accent-600 dark:hover:text-accent-400 mb-1 block"
                                  >
                                    {item.product_name}
                                  </LocaleLink>
                                  <p className="text-sm text-foreground-secondary">
                                    {t('orders.quantity', {
                                      quantity:
                                        item.buy_mode === 'weight' || item.buy_mode === 'length'
                                          ? `${Number(item.quantity).toFixed(3)} ${unitWord(item.buy_unit)}`
                                          : Math.round(Number(item.quantity)),
                                    })}
                                  </p>
                                  <p className="text-sm font-semibold text-foreground mt-1">
                                    {fmt(item.unit_price)} ×{' '}
                                    {item.buy_mode === 'weight' || item.buy_mode === 'length'
                                      ? `${Number(item.quantity).toFixed(3)} ${unitWord(item.buy_unit)}`
                                      : Math.round(Number(item.quantity))}{' '}
                                    = {fmt(item.total_price)}
                                  </p>
                                </div>
                              </div>
                            )
                          })}
                          {order.order_items.length > 2 && (
                            <LocaleLink
                              href={`/account/orders/${order.id}`}
                              className="flex items-center gap-3 text-sm text-foreground-muted hover:text-accent-600 dark:hover:text-accent-400 transition-colors"
                            >
                              <div className="relative h-12 w-16 flex-shrink-0">
                                {order.order_items.slice(2, Math.min(order.order_items.length, 5)).map((item, idx) => {
                                  const img =
                                    item.products?.product_images?.find(i => i.is_primary) ||
                                    item.products?.product_images?.[0]
                                  const bgColors = ['bg-surface-elevated', 'bg-surface-secondary', 'bg-surface']
                                  return (
                                    <div
                                      key={item.id}
                                      className={`absolute rounded-xl overflow-hidden border-2 border-border-default ${bgColors[idx]}`}
                                      style={{ width: 44, height: 44, top: idx * 4, left: idx * 8, zIndex: 10 - idx }}
                                    >
                                      {img && (
                                        <img src={img.thumbnail_url} alt="" className="w-full h-full object-cover" />
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                              {t('orders.moreItemsViewAll', { count: order.order_items.length - 2 })}
                            </LocaleLink>
                          )}
                        </div>
                        {order.addresses && (
                          <div className="mt-6 pt-6 border-t border-border-default">
                            <h4 className="text-sm font-semibold text-foreground mb-2">{t('orders.shippingAddress')}</h4>
                            <div className="text-sm text-foreground-secondary">
                              <p><bdi>{order.addresses.address_line1}</bdi></p>
                              {order.addresses.address_line2 && <p><bdi>{order.addresses.address_line2}</bdi></p>}
                              <p>
                                <bdi>
                                  {addressCountry(order.addresses) === 'IN' ? (
                                    <>
                                      {order.addresses.city}, {order.addresses.state} {order.addresses.postal_code}
                                    </>
                                  ) : (
                                    localityLine(order.addresses)
                                  )}
                                </bdi>
                              </p>
                              {addressCountry(order.addresses) !== 'IN' && <p>{countryLine(order.addresses, locale)}</p>}
                            </div>
                          </div>
                        )}
                        <div className="mt-4 pt-4 border-t border-border-default flex items-center justify-between">
                          <LocaleLink
                            href={`/account/orders/${order.id}`}
                            className="inline-flex items-center text-accent-600 hover:text-accent-700 dark:text-accent-400 dark:hover:text-accent-300 font-medium text-sm"
                          >
                            {t('orders.viewOrderDetails')}
                            <svg className="w-4 h-4 ms-1 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                            </svg>
                          </LocaleLink>
                          {(order.status === 'pending' || order.status === 'confirmed') && (
                            <button
                              type="button"
                              onClick={() => handleCancelOrder(order.id)}
                              disabled={cancellingOrderId === order.id}
                              className="text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 text-sm font-medium disabled:opacity-50"
                            >
                              {cancellingOrderId === order.id ? t('orders.submitting') : t('orders.requestCancellation')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}

              <InfiniteFooter shown={orders.length} control={list} noun={t('orders.footerNoun')} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
