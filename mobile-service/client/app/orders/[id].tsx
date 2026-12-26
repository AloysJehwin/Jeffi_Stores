import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import RazorpayCheckout from 'react-native-razorpay'
import { PackageOpen } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { api } from '../../src/api/client'
import { createRazorpayOrder, razorpayDisplayConfig, verifyPayment } from '../../src/api/razorpay'
import {
  cancelOrderWith,
  confirmOrderChange,
  getOrderDetails,
  getOrderReviews,
  getReturnInfo,
  rejectAdjustment,
  rejectVariantChange,
  submitReturnRequest,
  type OrderReview,
} from '../../src/api/account'
import ReviewModal from '../../src/components/account/ReviewModal'
import { useRequireAuth } from '../../src/components/account/hooks'
import OrderLoading from '../../src/components/orders/OrderLoading'
import OrderHeader from '../../src/components/orders/OrderHeader'
import { AdjustmentNotice, CancelConfirm, VariantChangeNotice } from '../../src/components/orders/OrderChanges'
import { StatusNotices } from '../../src/components/orders/StatusNotices'
import { ReturnForm, ReturnItems } from '../../src/components/orders/Returns'
import { DeliveryEstimate, TrackingCard } from '../../src/components/orders/Delivery'
import { OrderItemRow, OrderItemsTop, OrderTotals } from '../../src/components/orders/OrderItems'
import { ReviewPrompt } from '../../src/components/orders/Reviews'
import { OrderNote, StoreNotes } from '../../src/components/orders/Notes'
import { ShippingAddress } from '../../src/components/orders/ShippingAddress'
import { PaymentNotices } from '../../src/components/orders/Payment'
import { invoiceUrl, RETURN_STATUSES, returnEligibility, returnTitle } from '../../src/components/orders/shared'
import { Button, EmptyState, List, Screen } from '../../src/ui'
import { useStoreConfig } from '../../src/hooks/useStoreConfig'
import { currentRegion } from '../../src/stores/regionStore'
import { useCartStore } from '../../src/stores/cartStore'
import { showToast } from '../../src/stores/toastStore'
import { accent } from '../../src/theme'
import { ltr } from '../../src/i18n/bidi'

// Mirror of controller-service app/(storefront)/account/orders/[id]/page.tsx; the sections live in
// src/components/orders.

const RAZORPAY_ENABLED = process.env.EXPO_PUBLIC_ENABLE_RAZORPAY !== 'false'

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const qc = useQueryClient()
  const user = useRequireAuth()
  const config = useStoreConfig()
  const storeIdentity = config.identity
  const isRazorpayEnabled = config.flags.razorpayEnabled && RAZORPAY_ENABLED
  const isUpiEnabled = !!config.flags.upiEnabled
  const orderAutoCancelMinutes = Number((config as { orderAutoCancelMinutes?: number }).orderAutoCancelMinutes ?? 10)
  const resetCart = useCartStore(s => s.reset)
  const tr = useTranslations('mobile.orders')
  const trReturns = useTranslations('mobile.returns')
  const trPay = useTranslations('mobile.payment')
  const title = tr('detail.title')

  const orderQ = useQuery({ queryKey: ['order', id], queryFn: () => getOrderDetails(id), enabled: !!user && !!id, retry: 0 })
  const reviewsQ = useQuery({ queryKey: ['order-reviews', id], queryFn: () => getOrderReviews(id), enabled: !!orderQ.data })
  const returnQ = useQuery({ queryKey: ['order-return', id], queryFn: () => getReturnInfo(id), enabled: !!orderQ.data })
  const order = orderQ.data
  const reviewMap = reviewsQ.data ?? {}
  const returnRequest = returnQ.data?.returnRequest ?? null
  const monthlyLimitReached = !!returnQ.data?.monthlyLimitReached
  const refundBreakdown = returnQ.data?.refundBreakdown ?? null
  const refundSent = returnQ.data?.refundSent ?? null
  const nothingPaid = !!returnQ.data?.nothingPaid

  const [showCancelConfirm, setShowCancelConfirm] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)
  const [isPayingNow, setIsPayingNow] = useState(false)
  const [vcrBusy, setVcrBusy] = useState(false)
  const [timeLeft, setTimeLeft] = useState<number | null>(null)
  const [isAutoCancelling, setIsAutoCancelling] = useState(false)
  const autoCancelTriggeredRef = useRef(false)
  const [showReturnForm, setShowReturnForm] = useState(false)
  const [returnType, setReturnType] = useState<'refund' | 'replacement'>('refund')
  const [returnReason, setReturnReason] = useState('')
  const [returnDescription, setReturnDescription] = useState('')
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false)
  const [returnError, setReturnError] = useState('')
  const [returnSelectedItems, setReturnSelectedItems] = useState<Record<string, boolean>>({})
  // How many of a line go back; a line not in here goes back whole.
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({})
  const [showReviewModal, setShowReviewModal] = useState(false)

  const fetchOrder = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['order', id] }),
      qc.invalidateQueries({ queryKey: ['order-return', id] }),
      qc.invalidateQueries({ queryKey: ['order-reviews', id] }),
    ])
    qc.invalidateQueries({ queryKey: ['orders'] })
    qc.invalidateQueries({ queryKey: ['orders-list'] })
  }, [qc, id])
  const refreshCart = () => qc.invalidateQueries({ queryKey: ['cart'] })

  const handleAutoCancel = useCallback(async () => {
    if (autoCancelTriggeredRef.current) return
    autoCancelTriggeredRef.current = true
    setIsAutoCancelling(true)
    try {
      await cancelOrderWith(id, { restoreToCart: order?.orderType !== 'direct', autoCancelUnpaid: true })
      await fetchOrder()
      refreshCart()
    } catch {
    } finally {
      setIsAutoCancelling(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, order?.orderType, fetchOrder])

  useEffect(() => {
    if (!order) return
    if (order.status === 'cancelled' || order.status === 'cancel_requested') return
    if (order.paymentStatus !== 'failed' && order.paymentStatus !== 'unpaid') return
    // Only an online-payment checkout has a pay-by deadline; COD, manual, bank transfer, manual method and UPI QR orders wait.
    if (['cod', 'manual', 'bank_transfer', 'manual_method', 'upi_qr'].includes(order.paymentMode ?? '')) return
    if (order.status !== 'pending') return
    if (!isRazorpayEnabled && !isUpiEnabled) return
    const deadline = new Date(order.createdAt).getTime() + orderAutoCancelMinutes * 60 * 1000
    const tick = () => {
      const remaining = Math.max(0, deadline - Date.now())
      setTimeLeft(remaining)
      if (remaining <= 0) handleAutoCancel()
    }
    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [order, handleAutoCancel, orderAutoCancelMinutes, isRazorpayEnabled, isUpiEnabled])

  // A UPI QR order is paid by scanning; watch for the payment like the web does.
  useEffect(() => {
    if (!order || order.paymentMode !== 'upi_qr' || order.paymentStatus === 'paid') return
    if (order.status === 'cancelled' || order.status === 'cancel_requested') return
    const interval = setInterval(fetchOrder, 5000)
    return () => clearInterval(interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.paymentMode, order?.paymentStatus, order?.status, fetchOrder])

  const handleCancelOrder = async () => {
    setIsCancelling(true)
    try {
      await cancelOrderWith(id, { restoreToCart: order?.orderType !== 'direct' })
      await fetchOrder()
      refreshCart()
      setShowCancelConfirm(false)
    } catch (err: any) {
      showToast(err?.message || tr('errors.cancel'), 'error')
    } finally {
      setIsCancelling(false)
    }
  }

  const handleSubmitReturn = async () => {
    if (!order) return
    setReturnError('')
    if (!returnReason) return setReturnError(trReturns('errors.reason'))
    const selectedItemIds = Object.entries(returnSelectedItems)
      .filter(([, v]) => v)
      .map(([k]) => k)
    if (selectedItemIds.length === 0) return setReturnError(trReturns('errors.items'))
    setIsSubmittingReturn(true)
    try {
      // No image picker in the app: the request goes without photos.
      await submitReturnRequest(id, {
        type: returnType,
        reason: returnReason,
        description: returnDescription || undefined,
        image_urls: [],
        items: selectedItemIds.map(itemId => ({ order_item_id: itemId, quantity: returnQuantities[itemId] ?? order.items.find(i => i.id === itemId)!.quantity })),
      })
      showToast(trReturns('submitted'), 'success')
      setShowReturnForm(false)
      setReturnSelectedItems({})
      setReturnQuantities({})
      await fetchOrder()
    } catch (err: any) {
      showToast(err?.message || trReturns('errors.submit'), 'error')
    } finally {
      setIsSubmittingReturn(false)
    }
  }

  const prefill = () => ({ email: user?.email || '', contact: (order?.shippingAddress?.phone || '').replace(/\D/g, '').slice(-10), name: order?.shippingAddress?.full_name || '' })

  // Pay now: UPI goes to the app's UPI screen (purpose 'order'); otherwise the Razorpay retry flow
  // (create-order → native Checkout → verify), on the web's copy.
  const handlePayNow = async (method: 'upi' | 'razorpay') => {
    if (!order || !user) return
    if (method === 'upi') {
      router.push({ pathname: '/checkout/upi', params: { orderId: order.id } })
      return
    }
    setIsPayingNow(true)
    try {
      const rzp = await createRazorpayOrder({ orderId: order.id })
      const paymentData = await RazorpayCheckout.open({
        description: tr('header.orderNumber', { number: ltr(order.orderNumber) }),
        currency: rzp.currency,
        key: rzp.key_id,
        amount: String(rzp.amount),
        order_id: rzp.razorpayOrderId,
        name: storeIdentity.name || 'Jeffi Stores',
        prefill: prefill(),
        theme: { color: accent[500] },
        ...razorpayDisplayConfig(isUpiEnabled),
      })
      await verifyPayment({
        razorpay_order_id: paymentData.razorpay_order_id ?? rzp.razorpayOrderId,
        razorpay_payment_id: paymentData.razorpay_payment_id,
        razorpay_signature: paymentData.razorpay_signature ?? '',
        orderId: order.id,
      })
      resetCart()
      refreshCart()
      await fetchOrder()
    } catch (err: any) {
      if (err?.code !== 0) {
        api(`/api/orders/${order.id}/payment-failed`, {
          method: 'POST',
          body: JSON.stringify({ errorDescription: err?.description || err?.message || 'Payment failed' }),
        }).catch(() => {})
        showToast(err?.description ? tr('errors.paymentFailedReasonRetry', { reason: String(err.description) }) : err?.message || tr('errors.paymentFailedRetry'), 'error')
      }
      qc.invalidateQueries({ queryKey: ['order', id] })
    } finally {
      setIsPayingNow(false)
    }
  }

  // Confirm a proposed change; when extra is due, pay it in Checkout and verify.
  // `label` goes into the Razorpay description, stored with the payment in the shopper's language.
  const confirmChange = async (path: string, label: string) => {
    if (!order) return
    setVcrBusy(true)
    try {
      const data = await confirmOrderChange(path)
      if (data.settlement === 'collect' && data.razorpayOrderId) {
        try {
          const r = await RazorpayCheckout.open({
            description: trPay('razorpay.withLabel', { label, number: ltr(order.orderNumber) }),
            currency: data.currency || currentRegion().currency,
            key: data.key_id || '',
            amount: String(data.amount ?? 0),
            order_id: data.razorpayOrderId,
            name: storeIdentity.name || 'Jeffi Stores',
            prefill: prefill(),
            theme: { color: accent[500] },
            ...razorpayDisplayConfig(false),
          })
          await verifyPayment({ razorpay_order_id: r.razorpay_order_id ?? data.razorpayOrderId, razorpay_payment_id: r.razorpay_payment_id, razorpay_signature: r.razorpay_signature ?? '' })
        } catch (err: any) {
          if (err?.code === 0) return
          throw new Error(err?.description ? tr('errors.paymentFailedReason', { reason: String(err.description) }) : err?.message || tr('errors.unconfirmed'))
        }
      }
      await fetchOrder()
    } catch (err: any) {
      showToast(err?.message || tr('errors.confirmChange'), 'error')
    } finally {
      setVcrBusy(false)
    }
  }

  const reject = async (fn: () => Promise<unknown>, fallback: string) => {
    setVcrBusy(true)
    try {
      await fn()
      await fetchOrder()
    } catch (err: any) {
      showToast(err?.message || fallback, 'error')
    } finally {
      setVcrBusy(false)
    }
  }

  if (!user || orderQ.isLoading) return <Screen title={title} loading skeleton={<OrderLoading />} />

  if (orderQ.isError || !order) {
    return (
      <Screen title={title}>
        <EmptyState
          fill
          icon={PackageOpen}
          title={tr('detail.notFound')}
          message={(orderQ.error as Error)?.message || tr('detail.loadFailed')}
          actionLabel={tr('detail.viewAll')}
          onAction={() => router.replace('/orders')}
        />
      </Screen>
    )
  }

  const { deliveryTs, canRefund, canReplace, canReturn, returnWindowExpired } = returnEligibility(order, returnRequest, monthlyLimitReached)
  const unpaidPending = order.status === 'pending' && order.paymentStatus === 'unpaid'
  // Every order with an invoice shows it: a refund, in part or in full, leaves the invoice issued.
  const showInvoice = !!order.invoiceNumber && !order.originalOrderId && !!order.viewToken
  const countdown = timeLeft !== null && timeLeft > 0 ? `${Math.floor(timeLeft / 60000)}:${String(Math.floor((timeLeft % 60000) / 1000)).padStart(2, '0')}` : null

  const a = order.pendingAdjustment
  const vc = order.pendingVariantChange

  return (
    <>
      {/* Items are list rows (the card sliced per row); everything above and below rides as header and footer. */}
      <Screen title={title} mode="none">
        <List
          data={order.items}
          keyExtractor={item => item.id}
          keyboard
          renderItem={({ item, index }) => <OrderItemRow item={item} index={index} />}
          ListHeaderComponent={
            <View className="gap-4">
              <OrderHeader
                order={order}
                unpaidPending={unpaidPending}
                returnLabel={returnTitle(canRefund, canReplace)}
                showReturn={canReturn && !showReturnForm}
                returnWindowExpired={returnWindowExpired}
                limitReached={monthlyLimitReached && (canRefund || canReplace) && !returnRequest}
                invoiceUrl={showInvoice ? invoiceUrl(config.slug, order.viewToken!) : null}
                onCancel={() => setShowCancelConfirm(true)}
                onReturn={() => {
                  setReturnType(canRefund ? 'refund' : 'replacement')
                  setShowReturnForm(true)
                }}
              />

              {showCancelConfirm && <CancelConfirm unpaidPending={unpaidPending} busy={isCancelling} onConfirm={handleCancelOrder} onKeep={() => setShowCancelConfirm(false)} />}

              <StatusNotices order={order} returnRequest={returnRequest} refundBreakdown={refundBreakdown} refundSent={refundSent} nothingPaid={nothingPaid} />

              {a && (
                <AdjustmentNotice
                  order={order}
                  busy={vcrBusy}
                  onConfirm={() => confirmChange(`/api/orders/${order.id}/adjustments/${a.id}/confirm`, trPay('razorpay.orderChanges'))}
                  onDecline={() => reject(() => rejectAdjustment(order.id, a.id), tr('errors.declineChanges'))}
                />
              )}

              {vc && vc.status === 'pending_customer' && (
                <VariantChangeNotice
                  order={order}
                  busy={vcrBusy}
                  onConfirm={() => confirmChange(`/api/orders/${order.id}/variant-change/confirm`, trPay('razorpay.variantChange'))}
                  onDecline={() => reject(() => rejectVariantChange(order.id), tr('errors.declineChange'))}
                />
              )}

              {returnRequest && !!returnRequest.items?.length && RETURN_STATUSES.includes(order.status) && <ReturnItems returnRequest={returnRequest} refundBreakdown={refundBreakdown} />}

              {showReturnForm && (
                <ReturnForm
                  order={order}
                  title={returnTitle(canRefund, canReplace)}
                  canRefund={canRefund}
                  canReplace={canReplace}
                  deliveryTs={deliveryTs}
                  returnType={returnType}
                  onType={rt => {
                    setReturnType(rt)
                    setReturnSelectedItems({})
                    setReturnQuantities({})
                  }}
                  selected={returnSelectedItems}
                  onToggle={(itemId, on) => setReturnSelectedItems(prev => ({ ...prev, [itemId]: on }))}
                  quantities={returnQuantities}
                  onQuantity={(itemId, n) => setReturnQuantities(prev => ({ ...prev, [itemId]: n }))}
                  lineSums={returnQ.data?.returnableLines ?? null}
                  charge={returnQ.data?.returnCharge ?? 0}
                  reason={returnReason}
                  onReason={setReturnReason}
                  description={returnDescription}
                  onDescription={setReturnDescription}
                  error={returnError}
                  submitting={isSubmittingReturn}
                  onSubmit={handleSubmitReturn}
                  onCancel={() => {
                    setShowReturnForm(false)
                    setReturnError('')
                    setReturnSelectedItems({})
                    setReturnQuantities({})
                  }}
                />
              )}

              <DeliveryEstimate order={order} />

              {!!order.awbNumber && !order.isAllDigital && <TrackingCard orderId={order.id} />}

              {RETURN_STATUSES.includes(order.status) && !!returnRequest?.rvp_awb_number && <TrackingCard orderId={order.id} reverse />}
              <OrderItemsTop order={order} />
            </View>
          }
          ListFooterComponent={
            <View className="gap-4">
              <OrderTotals order={order} />
              {(order.status === 'delivered' || order.status === 'granted') && <ReviewPrompt order={order} reviewMap={reviewMap} onOpen={() => setShowReviewModal(true)} />}

              {!!order.sharedNotes?.length && <StoreNotes notes={order.sharedNotes} />}

              {order.shippingAddress && <ShippingAddress order={order} onChanged={fetchOrder} />}

              {!!order.notes && <OrderNote notes={order.notes} />}

              <PaymentNotices
                order={order}
                razorpay={isRazorpayEnabled}
                upi={isUpiEnabled}
                countdown={countdown}
                autoCancelling={isAutoCancelling}
                paying={isPayingNow}
                onPay={handlePayNow}
                store={storeIdentity}
              />

              <View className="gap-3">
                <Button label={tr('detail.viewAll')} onPress={() => router.navigate('/orders')} />
                <Button label={tr('detail.continueShopping')} variant="outline" onPress={() => router.navigate('/(tabs)/products')} />
              </View>
            </View>
          }
        />
      </Screen>

      {showReviewModal && (
        <ReviewModal
          items={order.items.map(i => ({
            productId: i.productId,
            productName: i.productName,
            productImage: i.products?.product_images?.find(img => img.is_primary)?.thumbnail_url || i.products?.product_images?.[0]?.thumbnail_url || null,
          }))}
          reviewMap={reviewMap}
          onClose={() => setShowReviewModal(false)}
          onSuccess={(productId, review: OrderReview) => qc.setQueryData<Record<string, OrderReview>>(['order-reviews', id], prev => ({ ...(prev ?? {}), [productId]: review }))}
        />
      )}
    </>
  )
}
