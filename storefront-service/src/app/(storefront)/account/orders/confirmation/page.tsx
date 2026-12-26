'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import RecommendedProducts from '@/components/visitor/RecommendedProducts'
import OrderAffirmation from '@/components/storefront-ai/OrderAffirmation'
import OrderCelebration from './OrderCelebration'
import ConfirmationSkeleton from './ConfirmationSkeleton'
import { useOrderStatusLabel } from '../_lib/useOrderStatusLabel'
import { trackPurchase } from '@/lib/client/analytics'
import { consentAllows } from '@/lib/client/consent'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { isEuropeanStore } from '@/lib/legals/europe'
import UnitLabel from '@/components/shared/UnitLabel'
import { addressCountry, countryLine, localityLine } from '@/lib/site/address-lines'
import { ltrText } from '@jeffi/i18n'

interface OrderDetails {
  id: string
  orderNumber: string
  totalAmount: number
  taxAmount?: number
  shippingAmount?: number
  couponCode?: string | null
  status: string
  createdAt: string
  // The order's address snapshot as it is stored.
  shippingAddress: {
    address_line1: string
    address_line2?: string | null
    city: string
    state: string
    postal_code: string
    phone: string
    country?: string | null
    country_code?: string | null
  }
  items: Array<{
    id: string
    productName: string
    productSku?: string | null
    subVariantSku?: string | null
    variantName?: string | null
    quantity: number
    unitPrice: number
    totalPrice: number
    buyMode?: string
    buyUnit?: string | null
  }>
}

export default function OrderConfirmationPageWrapper() {
  return (
    <Suspense fallback={<ConfirmationSkeleton />}>
      <OrderConfirmationPage />
    </Suspense>
  )
}

function OrderConfirmationPage() {
  const searchParams = useSearchParams()
  const router = useLocaleRouter()
  const t = useTranslations('checkout')
  const locale = useLocale()
  const f = useStoreFormatters()
  const statusLabel = useOrderStatusLabel()
  const orderId = searchParams.get('orderId')
  // A store in Europe keeps the sent-order guard on the browser only with the visitor's consent.
  const region = useStoreConfig().region
  const consentFirst = isEuropeanStore(region?.country)

  const [order, setOrder] = useState<OrderDetails | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!orderId) {
      router.push('/account/orders')
      return
    }

    const fetchOrder = async () => {
      try {
        const response = await fetch(`/api/orders/${orderId}`)
        if (!response.ok) {
          throw new Error(t('confirmation.fetchFailed'))
        }
        const data = await response.json()
        setOrder(data.order)
        const o: OrderDetails | undefined = data.order
        if (o && o.status !== 'cancelled') {
          trackPurchase({
            orderNumber: o.orderNumber,
            currency: region?.currency,
            totalAmount: o.totalAmount,
            taxAmount: o.taxAmount,
            shippingAmount: o.shippingAmount,
            couponCode: o.couponCode,
            items: o.items.map(i => ({
              sku: i.subVariantSku || i.productSku,
              name: i.productName,
              price: i.unitPrice,
              quantity: Number(i.quantity),
              variant: i.variantName,
            })),
          }, !consentFirst || consentAllows('analytics') || consentAllows('ads'))
        }
      } catch (err: any) {
        setError(err.message)
      } finally {
        setIsLoading(false)
      }
    }

    fetchOrder()
  }, [orderId, router, t, consentFirst])

  if (isLoading) return <ConfirmationSkeleton />

  if (error || !order) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center px-4">
        <div className="ui-card bg-surface-elevated p-4 sm:p-6 lg:p-8 rounded-lg shadow-md max-w-md w-full text-center">
          <div className="text-red-600 dark:text-red-400 text-5xl mb-4">!</div>
          <h1 className="ui-heading text-2xl font-bold text-foreground mb-2">{t('confirmation.notFound')}</h1>
          <p className="text-foreground-secondary mb-6">{error || t('confirmation.loadFailed')}</p>
          <LocaleLink
            href="/account/orders"
            className="ui-btn inline-flex items-center justify-center max-md:min-h-control bg-accent-600 text-white px-6 py-2 rounded-lg hover:bg-accent-700 transition-colors"
          >
            {t('confirmation.viewAllOrders')}
          </LocaleLink>
        </div>
      </div>
    )
  }

  return (
    <div className="bg-surface min-h-screen py-6 sm:py-12">
      <div className="container mx-auto px-4">
        {/* Success Message */}
        <OrderCelebration orderId={order.id} orderNumber={order.orderNumber} />

        <div className="grid gap-6 lg:grid-cols-3 lg:items-start mb-8">
          <div className="lg:col-span-2">
            {/* Order Summary */}
            <div className="ui-card bg-surface-elevated rounded-lg shadow-md p-4 sm:p-6">
              <h2 className="ui-heading text-xl font-bold text-foreground mb-4">{t('confirmation.orderSummary')}</h2>

              <div className="space-y-4 mb-6">
                {order.items.map(item => {
                  const isFractional =
                    (item.buyMode && item.buyMode !== 'unit') || (item.buyUnit && item.buyUnit !== 'unit')
                  const unitLabel =
                    item.buyUnit && item.buyUnit !== 'unit'
                      ? item.buyUnit
                      : item.buyMode && item.buyMode !== 'unit'
                        ? item.buyMode
                        : null
                  const qtyNum = isFractional
                    ? Number(Number(item.quantity).toFixed(6)).toString()
                    : String(Math.round(Number(item.quantity)))
                  return (
                    <div
                      key={item.id}
                      className="flex justify-between items-start gap-3 pb-4 border-b border-border-default last:border-b-0"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-foreground break-words">{item.productName}</p>
                        <p className="text-sm text-foreground-secondary">
                          {t('confirmation.quantity', { quantity: qtyNum })}
                          {unitLabel ? (
                            <>
                              {' '}
                              <UnitLabel label={unitLabel} />
                            </>
                          ) : (
                            ''
                          )}
                        </p>
                        <p className="text-sm text-foreground-secondary">
                          {f.money(item.unitPrice)}
                          {unitLabel ? (
                            <>
                              {' '}
                              / <UnitLabel label={unitLabel} />
                            </>
                          ) : (
                            ''
                          )}{' '}
                          × {qtyNum}
                          {unitLabel ? (
                            <>
                              {' '}
                              <UnitLabel label={unitLabel} />
                            </>
                          ) : (
                            ''
                          )}
                        </p>
                      </div>
                      <p className="font-semibold text-foreground shrink-0">{f.money(item.unitPrice * item.quantity)}</p>
                    </div>
                  )
                })}
              </div>

              <div className="border-t-2 border-border-default pt-4">
                <div className="flex justify-between items-center">
                  <span className="text-lg font-bold text-foreground">{t('confirmation.total')}</span>
                  <span className="text-2xl font-bold text-accent-600 dark:text-accent-400">
                    {f.money(order.totalAmount)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-6">
            {/* Shipping Address */}
            <div className="ui-card bg-surface-elevated rounded-lg shadow-md p-4 sm:p-6">
              <h2 className="ui-heading text-xl font-bold text-foreground mb-4">{t('confirmation.shippingAddress')}</h2>
              <div className="text-foreground-secondary break-words">
                <p><bdi>{order.shippingAddress.address_line1}</bdi></p>
                {order.shippingAddress.address_line2 && <p><bdi>{order.shippingAddress.address_line2}</bdi></p>}
                <p>
                  <bdi>
                    {addressCountry(order.shippingAddress) === 'IN' ? (
                      <>
                        {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postal_code}
                      </>
                    ) : (
                      localityLine(order.shippingAddress)
                    )}
                  </bdi>
                </p>
                {addressCountry(order.shippingAddress) !== 'IN' && <p>{countryLine(order.shippingAddress, locale)}</p>}
                {order.shippingAddress.phone && <p className="mt-2">{t('confirmation.phone', { phone: ltrText(order.shippingAddress.phone, locale) })}</p>}
              </div>
            </div>

            {/* Order Status */}
            <div className="ui-card bg-surface-elevated rounded-lg shadow-md p-4 sm:p-6">
              <h2 className="ui-heading text-xl font-bold text-foreground mb-4">{t('confirmation.orderStatus')}</h2>
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`px-4 py-2 rounded-full font-semibold ${
                    order.status === 'pending'
                      ? 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300'
                      : order.status === 'processing'
                        ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300'
                        : order.status === 'shipped'
                          ? 'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300'
                          : order.status === 'out_for_delivery'
                            ? 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-800 dark:text-indigo-300'
                            : order.status === 'delivered' || order.status === 'granted'
                              ? 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300'
                              : 'bg-surface-secondary text-foreground'
                  }`}
                >
                  {statusLabel(order.status)}
                </span>
                <span className="text-foreground-secondary">
                  {t('confirmation.placedOn', {
                    date: f.date(order.createdAt, {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                  })}
                </span>
              </div>
            </div>

            {/* Confirmation Email Notice */}
            <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <p className="text-blue-900 dark:text-blue-300 text-sm">{t('confirmation.emailSent')}</p>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col gap-3">
              <LocaleLink
                href="/account/orders"
                className="ui-btn bg-accent-600 text-white px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 rounded-lg hover:bg-accent-700 transition-colors text-center font-semibold"
              >
                {t('confirmation.viewAllOrders')}
              </LocaleLink>
              <LocaleLink
                href="/"
                className="ui-btn bg-surface-elevated text-foreground-secondary px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1 rounded-lg border-2 border-border-secondary hover:bg-surface-secondary transition-colors text-center font-semibold"
              >
                {t('confirmation.continueShopping')}
              </LocaleLink>
            </div>
          </div>
        </div>

        {/* On-device affirmation + profile update */}
        {order && <OrderAffirmation items={order.items} total={order.totalAmount} />}

        <RecommendedProducts title={t('confirmation.shopMore')} limit={4} />
      </div>
    </div>
  )
}
