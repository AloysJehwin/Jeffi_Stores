import { useEffect, useRef, useState } from 'react'
import { BackHandler, NativeModules, Platform, View } from 'react-native'
import { Button, Card, Notice, Screen, ScreenHeader, Spinner, Text } from '../../src/ui'
import { Stack, useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import RazorpayCheckout from 'react-native-razorpay'
import { useTranslations } from 'use-intl'
import { useCheckoutStore, type PlaceOrderRequest } from '../../src/components/checkout/checkoutStore'
import { createDraftForRequest } from '../../src/components/checkout/draft'
import { placeUnpaidOrder } from '../../src/api/orders'
import { manualMethodIdOf } from '../../src/api/manualPay'
import { checkPendingPayment, createRazorpayOrder, razorpayDisplayConfig, verifyPayment } from '../../src/api/razorpay'
import { useAuthStore } from '../../src/stores/authStore'
import { useCartStore } from '../../src/stores/cartStore'
import { useStoreConfig } from '../../src/hooks/useStoreConfig'
import { showToast } from '../../src/stores/toastStore'
import { absUrl } from '../../src/lib/links'
import { getTranslations } from '../../src/i18n'
import { accent } from '../../src/theme'

// The payment step behind the storefront's Order Review: the web's in-page Razorpay modal + verify, its
// "Confirming your payment…" recovery card and /checkout/payment-callback spinner, and COD or bank transfer
// placement.
// Online payment uses the web's draft flow (orders/draft → razorpay/create-order → verify with draftToken),
// so nothing is committed until the payment verifies.

type Phase = 'processing' | 'verifying'
interface Pending {
  razorpayOrderId: string
  razorpayPaymentId: string
  razorpaySignature: string
  draftToken: string
}

const MAX_POLLS = 20

function isCancelled(err: any): boolean {
  const desc = String(err?.description ?? err?.error?.description ?? '').toLowerCase()
  if (desc.includes('cancel')) return true
  return Platform.OS === 'android' ? err?.code === 0 : err?.code === 2
}

function errorText(err: any): string {
  const raw = err?.error?.description ?? err?.description ?? err?.message
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parsed?.error?.description || raw
    } catch {
      return raw
    }
  }
  const tr = getTranslations('mobile.payment')
  return tr('failed')
}

export default function CheckoutPaymentScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.payment')
  const checkout = useTranslations('mobile.checkout')
  const qc = useQueryClient()
  const user = useAuthStore(s => s.user)
  const { identity, flags } = useStoreConfig()
  const resetCart = useCartStore(s => s.reset)
  const [request] = useState<PlaceOrderRequest | null>(() => useCheckoutStore.getState().request)
  const [phase, setPhase] = useState<Phase>('processing')
  const [pending, setPending] = useState<Pending | null>(null)
  const [error, setError] = useState('')
  const [retrying, setRetrying] = useState(false)
  const started = useRef(false)
  const done = useRef(false)
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Hardware back can't abandon a payment mid-flight.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true)
    return () => {
      sub.remove()
      if (pollTimer.current) clearTimeout(pollTimer.current)
    }
  }, [])

  const finish = (orderId: string, toast?: string, next: '/checkout/confirmation' | '/checkout/bank-transfer' | '/checkout/manual-pay' = '/checkout/confirmation') => {
    if (done.current) return
    done.current = true
    if (pollTimer.current) clearTimeout(pollTimer.current)
    if (toast) showToast(toast, 'success')
    if (request?.mode !== 'buyNow') resetCart()
    useCheckoutStore.getState().reset()
    qc.invalidateQueries({ queryKey: ['cart'] })
    qc.invalidateQueries({ queryKey: ['orders'] })
    if (router.canDismiss()) router.dismissAll()
    router.push({ pathname: next, params: { orderId } })
  }

  // Back to the review screen, which shows the error (and the unpaid-order actions on a 409) and the cart as it is now.
  const abort = (message: string, existing?: { id: string; orderNumber: string } | null) => {
    if (done.current) return
    done.current = true
    qc.invalidateQueries({ queryKey: ['cart'] })
    useCheckoutStore.getState().fail(message, existing ?? null)
    if (router.canGoBack()) router.back()
    else router.replace('/checkout/review')
  }

  // Verify failed after Razorpay took the money: poll the webhook-backed check until the order shows up.
  const pollPending = (p: Pending, attempt = 0) => {
    checkPendingPayment({ razorpayOrderId: p.razorpayOrderId, draftToken: p.draftToken })
      .then(d => {
        if (d.order?.id) return finish(d.order.id, tr('confirmed'))
        if (d.status === 'pending' && attempt < MAX_POLLS) {
          pollTimer.current = setTimeout(() => pollPending(p, attempt + 1), 3000)
        }
      })
      .catch(() => {
        if (attempt < MAX_POLLS) pollTimer.current = setTimeout(() => pollPending(p, attempt + 1), 3000)
      })
  }

  const verify = async (p: Pending) => {
    setPhase('verifying')
    setPending(p)
    setError('')
    try {
      const data = await verifyPayment({
        razorpay_order_id: p.razorpayOrderId,
        razorpay_payment_id: p.razorpayPaymentId,
        razorpay_signature: p.razorpaySignature,
        draftToken: p.draftToken,
      })
      if (!data?.order?.id) throw new Error('Payment verification failed')
      finish(data.order.id, tr('success'))
    } catch {
      setError(tr('verifyFailed', { paymentId: p.razorpayPaymentId }))
      pollPending(p)
    }
  }

  const payOnline = async (r: PlaceOrderRequest) => {
    if (!NativeModules.RNRazorpayCheckout) {
      return abort(tr('notInBuild'))
    }
    const draft = await createDraftForRequest(r)
    if (!draft.ok) return abort(draft.error, draft.existing)
    const draftToken = draft.draftToken

    let rzp
    try {
      rzp = await createRazorpayOrder({ draftToken })
    } catch (e) {
      return abort(e instanceof Error && e.message ? e.message : checkout('paymentStartFailed'))
    }

    let paid
    try {
      paid = await RazorpayCheckout.open({
        key: rzp.key_id,
        amount: String(rzp.amount),
        currency: rzp.currency,
        name: identity.name || 'Jeffi Stores',
        // In the shopper's language; Razorpay keeps it with the payment.
        description: tr('razorpay.orderPayment'),
        order_id: rzp.razorpayOrderId,
        ...(absUrl(identity.logoUrl) ? { image: absUrl(identity.logoUrl)! } : {}),
        prefill: {
          name: r.address.full_name || '',
          email: user?.email || '',
          contact: (r.address.phone || '').replace(/\D/g, '').slice(-10),
        },
        theme: { color: accent[500] },
        // UPI has its own section on Order Review when the store collects it; don't offer it twice.
        ...razorpayDisplayConfig(!!flags.upiEnabled),
      })
    } catch (err: any) {
      if (isCancelled(err)) {
        showToast(tr('cancelledToast'), 'info')
        return abort('')
      }
      return abort(errorText(err))
    }

    await verify({
      razorpayOrderId: paid.razorpay_order_id || rzp.razorpayOrderId,
      razorpayPaymentId: paid.razorpay_payment_id,
      razorpaySignature: paid.razorpay_signature || '',
      draftToken,
    })
  }

  const payOnDelivery = async (r: PlaceOrderRequest) => {
    const a = r.address
    const manualId = manualMethodIdOf(r.method)
    const res = await placeUnpaidOrder(r.mode, {
      shippingAddress: {
        fullName: a.full_name,
        addressLine1: a.address_line1,
        addressLine2: a.address_line2,
        landmark: a.landmark,
        city: a.city,
        state: a.state,
        postalCode: a.postal_code,
        country: a.country,
        phone: a.phone,
      },
      notes: r.notes,
      paymentMethod: manualId ? 'manual_method' : r.method === 'manual' || r.method === 'bank_transfer' ? r.method : 'cod',
      ...(manualId ? { manualMethodId: manualId } : {}),
      couponId: r.couponId,
      discountAmount: r.discountAmount,
      shippingAmount: r.shippingAmount,
      codFeeAmount: r.codFeeAmount,
      ...(r.intent ? { intent: r.intent } : {}),
    })
    if (res.status === 409 && res.data.existingOrderId) {
      return abort(res.data.error || checkout('unpaidOrder'), {
        id: res.data.existingOrderId,
        orderNumber: res.data.existingOrderNumber || '',
      })
    }
    if (!res.ok || !res.data.order?.id) return abort(res.data.error || tr('orderFailed'))
    // A bank transfer or manual method order goes straight to where to pay and the record of it.
    finish(res.data.order.id, undefined, r.method === 'bank_transfer' ? '/checkout/bank-transfer' : manualId ? '/checkout/manual-pay' : undefined)
  }

  useEffect(() => {
    if (started.current) return
    started.current = true
    if (!request) {
      router.replace('/checkout/review')
      return
    }
    // UPI has its own screen; Order Review routes there, this is a safety net.
    if (request.method === 'upi') {
      router.replace('/checkout/upi')
      return
    }
    // Let the push transition settle before the native sheet opens.
    requestIdleCallback(() => {
      const run = request.method === 'razorpay' ? payOnline(request) : payOnDelivery(request)
      run.catch((e: unknown) => abort(e instanceof Error && e.message ? e.message : checkout('unreachable')))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const retry = async () => {
    if (!pending) return
    setRetrying(true)
    await verify(pending)
    setRetrying(false)
  }

  // No back button: like the hardware back, it can't abandon a payment mid-flight.
  return (
    <Screen header={<ScreenHeader title={tr('title')} back={false} menu={false} />} mode="none">
      <Stack.Screen options={{ gestureEnabled: false }} />
      {phase === 'verifying' ? (
        <View className="flex-1 items-center justify-center px-4 py-8">
          <Card padded={false} className="w-full items-center gap-4 p-8">
            <View className="h-12 w-12 items-center justify-center rounded-full bg-accent-100 dark:bg-accent-900/30">
              <Spinner size="small" fill={false} />
            </View>
            <Text accessibilityRole="header" className="text-center font-display text-lg font-extrabold text-foreground">
              {tr('confirming')}
            </Text>
            <Text className="text-center text-sm text-foreground-secondary">
              {tr('confirmingHint')}
            </Text>
            {error ? (
              <Notice tone="danger" className="w-full">
                <Text className="text-center text-sm text-red-600 dark:text-red-400">{error}</Text>
              </Notice>
            ) : null}
            {error ? (
              <View className="w-full gap-2">
                <Button label={tr('retryConfirm')} size="md" loading={retrying} loadingLabel={tr('retrying')} onPress={retry} />
                <Button
                  label={tr('myOrders')}
                  variant="ghost"
                  size="md"
                  onPress={() => {
                    done.current = true
                    if (pollTimer.current) clearTimeout(pollTimer.current)
                    if (router.canDismiss()) router.dismissAll()
                    router.push('/orders')
                  }}
                />
              </View>
            ) : null}
          </Card>
        </View>
      ) : (
        <Spinner label={request?.method === 'razorpay' ? tr('processing') : tr('placing')} />
      )}
    </Screen>
  )
}
