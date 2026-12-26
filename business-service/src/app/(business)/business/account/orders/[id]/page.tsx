'use client'

import { documentUrlForLocation } from '@/lib/tenancy/forms-host'
import { useAuth } from '@/contexts/AuthContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useRouter } from 'next/navigation'
import { use, useEffect, useState, useRef, useCallback } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { useUnitWord } from '@/components/shared/UnitLabel'
import { TIME_ZONE, ltrText, type Formatters } from '@jeffi/i18n'
import { useCart } from '@/contexts/CartContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import BusinessAccountMobileHeader from '@/components/business/AccountMobileHeader'
import DelhiveryTracking from '@/components/DelhiveryTracking'
import { DeliveryPromise } from '@/components/shared/DeliverySpeed'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import OrderAddressChange, { type AddressChangeInfo } from '@/components/shared/OrderAddressChange'
import OrderChangeCard, { type PendingOrderChange } from '@/components/shared/OrderChangeCard'
import { bp } from '@/lib/shared/business-path'
import { OrderDetailSkeleton } from '@/components/visitor/skeletons/account'
import { BankTransferCard, ManualPayCard, PaymentSections, UpiManualDialog, razorpayDisplayConfig, upiFlag, useUpiPayment, type PaymentChoice } from '@/components/payments'
import { watchBankTransfer } from '@/components/payments/razorpay-bank'
import { useToast } from '@/contexts/ToastContext'
import { AddonLineList } from '@/components/shared/CartLineAddons'
import { FileText, Vault, X } from 'lucide-react'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreCurrency } from '@/components/business/store-money'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { addressCountry, countryLine, localityLine } from '@/lib/site/address-lines'
import type { TaxLine } from '@jeffi/gst'
import { TaxRows } from '@/components/shared/CheckoutTax'
import { orderTax } from '@/lib/shared/order-tax'

const CANCELLABLE_STATUSES = ['pending', 'confirmed', 'processing']
const PH = { 'X-Auth-Portal': 'business' }
const CONTINUOUS_UNITS = new Set([
  'm',
  'cm',
  'mm',
  'km',
  'ft',
  'in',
  'kg',
  'g',
  'mg',
  'lb',
  'oz',
  'l',
  'ml',
  'm2',
  'cm2',
  'mm2',
  'm3',
  'cm3',
])

interface OrderItem {
  id: string
  productId: string
  productName: string
  productSku: string | null
  variantName: string | null
  subVariantName: string | null
  subVariantSku: string | null
  quantity: number
  unitPrice: number
  totalPrice: number
  addons?: Array<{ name: string; kind: string; durationMonths: number | null; quantity: number; totalPrice: number }>
  buyMode?: string
  buyUnit?: string | null
  isDigital?: boolean
  accessGranted?: boolean
  accessRevoked?: boolean
  vaultUrl?: string | null
  products: {
    slug: string
    extra_delivery_days?: number | null
    fragile?: boolean | null
    hazardous?: boolean | null
    flammable?: boolean | null
    product_images: Array<{ thumbnail_url: string; image_url: string; is_primary: boolean }>
  }
}

interface OrderDetails {
  id: string
  orderNumber: string
  invoiceNumber: string | null
  viewToken: string | null
  totalAmount: number
  subtotal: number
  taxAmount: number
  taxLines?: TaxLine[] | null
  pricesIncludeTax?: boolean
  discountAmount: number
  businessDiscountAmount: number
  shippingAmount: number
  addonsAmount?: number
  status: string
  paymentStatus: string
  paymentMode: string | null
  razorpayQrImageUrl: string | null
  createdAt: string
  updatedAt: string
  deliveredAt: string | null
  notes: string | null
  trackingUrl: string | null
  awbNumber: string | null
  estimatedDeliveryDate: string | null
  courierEdd?: string | null
  deliverySpeed?: 'standard' | 'same_day' | 'next_day'
  deliveryPromiseAt?: string | null
  originalOrderId: string | null
  originalOrderNumber: string | null
  orderType: string
  isAllDigital?: boolean
  hasDigital?: boolean
  vaultUrl?: string | null
  canChangeAddress?: boolean
  addressChange?: AddressChangeInfo | null
  pendingAdjustment?: PendingOrderChange | null
  shippingAddress: {
    full_name: string
    address_line1: string
    address_line2?: string
    landmark?: string
    city: string
    state: string
    postal_code: string
    country?: string | null
    country_code?: string | null
    phone: string
  } | null
  items: OrderItem[]
}

// `date`: the store's formatter. The delivery date is a calendar day (yyyy-mm-dd), handed over as it is.
function resolveOrderEdd(order: OrderDetails, date: Formatters['date']): string | null {
  if (!order.estimatedDeliveryDate) return null
  return date(order.estimatedDeliveryDate, { day: 'numeric', month: 'long', year: 'numeric' })
}
function getEddDisplay(
  order: OrderDetails,
  edd: string,
  date: Formatters['date'],
  timeZone: string,
  t: (key: string, values?: Record<string, string>) => string
): { label: string; sub: string; color: string } {
  // i18n-keys: business.order.edd.*
  if (order.status === 'delivered') {
    return {
      label: t('order.edd.delivered'),
      sub: order.deliveredAt ? date(order.deliveredAt, { day: 'numeric', month: 'long', year: 'numeric' }) : edd,
      color: 'text-green-600 dark:text-green-400',
    }
  }
  if (order.status === 'out_for_delivery') {
    return { label: t('order.edd.today'), sub: t('order.edd.outForDelivery'), color: 'text-accent-500' }
  }
  const today = new Date(new Date().toLocaleString('en-US', { timeZone }))
  today.setHours(0, 0, 0, 0)
  const eddDate = new Date(String(order.estimatedDeliveryDate).slice(0, 10) + 'T00:00:00Z')
  const diffDays = Math.round((eddDate.getTime() - today.getTime()) / 86400000)
  if (diffDays === 0) return { label: t('order.edd.today'), sub: edd, color: 'text-accent-500' }
  if (diffDays === 1) return { label: t('order.edd.tomorrow'), sub: edd, color: 'text-accent-500' }
  if (diffDays < 0)
    return { label: t('order.edd.expectedBy', { date: edd }), sub: t('order.edd.delayed'), color: 'text-orange-500 dark:text-orange-400' }
  if (order.courierEdd && order.courierEdd === String(order.estimatedDeliveryDate).slice(0, 10))
    return { label: t('order.edd.expectedBy', { date: edd }), sub: t('order.edd.courier'), color: 'text-foreground' }
  return { label: t('order.edd.estimated'), sub: edd, color: 'text-foreground' }
}

function getStatusColor(status: string) {
  switch (status) {
    case 'pending':
      return 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300'
    case 'confirmed':
      return 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300'
    case 'processing':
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

function getPaymentStatusColor(status: string) {
  switch (status) {
    case 'paid':
      return 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300'
    case 'pending':
    case 'unpaid':
      return 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300'
    case 'failed':
      return 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300'
    case 'refunded':
      return 'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300'
    default:
      return 'bg-surface-secondary text-foreground'
  }
}

const KNOWN_STATUSES = [
  'pending', 'confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'granted', 'cancelled', 'cancel_requested',
  'cancel_rejected', 'return_requested', 'return_approved', 'return_received', 'return_rejected', 'returned',
]
const KNOWN_PAYMENT_STATUSES = ['paid', 'unpaid', 'pending', 'failed', 'refunded', 'partial', 'cod_pending', 'cod_collected', 'cancelled']

export default function BusinessOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const t = useTranslations('business')
  const ta = useTranslations('account')
  const locale = useLocale()
  const tAddons = useTranslations('checkout.addons')
  const unitWord = useUnitWord()
  // i18n-keys: business.order.status.*
  const statusLabel = (status: string) =>
    KNOWN_STATUSES.includes(status) ? t(`order.status.${status}`) : status.charAt(0).toUpperCase() + status.slice(1)
  const { user, isLoading: authLoading } = useAuth()
  const {
    flags: { razorpayEnabled: isRazorpayEnabled },
    flags: storeFlags,
    orderAutoCancelMinutes,
    identity,
    region,
  } = useStoreConfig()
  const timeZone = region?.timeZone ?? TIME_ZONE
  const fmt = useStoreFormatters()
  const { loose } = useStoreCurrency()
  const isIndia = useStoreIsIndia()
  const upiEnabled = upiFlag(storeFlags)
  const offerBank = !!storeFlags.razorpayBankTransferEnabled
  const canPayOnline = isRazorpayEnabled || upiEnabled
  // null = default (UPI when the store offers it).
  const [payPick, setPayPick] = useState<PaymentChoice | null>(null)
  const payChoice: PaymentChoice = payPick === 'razorpay' && isRazorpayEnabled ? 'razorpay' : upiEnabled ? 'upi' : 'razorpay'
  const upi = useUpiPayment({
    returnTo: bp(`/business/account/orders/${id}`),
    headers: PH,
    returnPath: intentId => bp(`/business/pay/upi/${intentId}/return`),
  })
  const router = useRouter()
  const [order, setOrder] = useState<OrderDetails | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const { showToast } = useToast()
  const [isCancelling, setIsCancelling] = useState(false)
  const [changeBusy, setChangeBusy] = useState(false)
  const confirm = useConfirm()
  const [isPayingNow, setIsPayingNow] = useState(false)
  const [paymentError, setPaymentError] = useState('')
  const [razorpayLoaded, setRazorpayLoaded] = useState(false)
  const [timeLeft, setTimeLeft] = useState<number | null>(null)
  const [isAutoCancelling, setIsAutoCancelling] = useState(false)
  const autoCancelTriggeredRef = useRef(false)
  const { refreshCart } = useCart()

  useEffect(() => {
    if (!authLoading && !user) {
      router.push(bp(`/business/signin?callbackUrl=/business/account/orders/${id}`))
      return
    }
    if (user) fetchOrder()
  }, [user, authLoading, router])

  const fetchOrder = async () => {
    try {
      const res = await fetch(`/api/orders/${id}`, { credentials: 'include', headers: PH })
      if (!res.ok) throw new Error(t('order.detail.fetchFailed'))
      const data = await res.json()
      setOrder(data.order)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleAutoCancel = useCallback(async () => {
    if (autoCancelTriggeredRef.current) return
    autoCancelTriggeredRef.current = true
    setIsAutoCancelling(true)
    try {
      const res = await fetch(`/api/orders/${id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...PH },
        credentials: 'include',
        body: JSON.stringify({ restoreToCart: order?.orderType !== 'direct', autoCancelUnpaid: true }),
      })
      if (res.ok) {
        const data = await res.json().catch(() => null)
        await fetchOrder()
        await refreshCart()
        if (data?.notice) showToast(data.notice, 'info')
      }
    } catch {
    } finally {
      setIsAutoCancelling(false)
    }
  }, [id])

  useEffect(() => {
    if (!order || order.status === 'cancelled' || order.status === 'cancel_requested') return
    if (order.paymentStatus !== 'failed' && order.paymentStatus !== 'unpaid') return
    if (!isRazorpayEnabled) return
    // UPI QR orders are paid by scanning — no countdown or auto-cancel
    if (order.paymentMode === 'upi_qr') return
    const deadline = new Date(order.createdAt).getTime() + orderAutoCancelMinutes * 60 * 1000
    const tick = () => {
      const remaining = Math.max(0, deadline - Date.now())
      setTimeLeft(remaining)
      if (remaining <= 0) handleAutoCancel()
    }
    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [order, handleAutoCancel, orderAutoCancelMinutes, isRazorpayEnabled])

  // Poll every 5s for UPI QR orders until paid
  useEffect(() => {
    if (!order || order.paymentMode !== 'upi_qr' || order.paymentStatus === 'paid') return
    if (order.status === 'cancelled' || order.status === 'cancel_requested') return
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/orders/${id}`, { credentials: 'include', headers: PH })
        if (!res.ok) return
        const data = await res.json()
        if (data.order?.paymentStatus === 'paid') {
          setOrder(data.order)
          clearInterval(interval)
        }
      } catch {
        /* ignore */
      }
    }, 5000)
    return () => clearInterval(interval)
  }, [id, order?.paymentMode, order?.paymentStatus, order?.status])

  const handleCancelOrder = async () => {
    const isImmediate = order?.status === 'pending' && order?.paymentStatus === 'unpaid'
    const ok = await confirm({
      title: isImmediate ? t('order.confirm.cancelTitle') : t('order.confirm.requestTitle'),
      message: isImmediate ? t('order.confirm.cancelMessage') : t('order.confirm.requestMessage'),
      confirmLabel: isImmediate ? t('order.confirm.cancelYes') : t('order.confirm.requestYes'),
      cancelLabel: t('order.keepOrder'),
      variant: 'danger',
    })
    if (!ok) return
    setIsCancelling(true)
    try {
      const res = await fetch(`/api/orders/${id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...PH },
        credentials: 'include',
        body: JSON.stringify({ restoreToCart: order?.orderType !== 'direct' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('order.detail.cancelFailed'))
      await fetchOrder()
      await refreshCart()
      if (data.notice) showToast(data.notice, 'info')
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIsCancelling(false)
    }
  }

  const loadRazorpayScript = (): Promise<void> =>
    new Promise((resolve, reject) => {
      if (razorpayLoaded || document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]')) {
        setRazorpayLoaded(true)
        resolve()
        return
      }
      const script = document.createElement('script')
      script.src = 'https://checkout.razorpay.com/v1/checkout.js'
      script.async = true
      script.onload = () => {
        setRazorpayLoaded(true)
        resolve()
      }
      script.onerror = () => reject(new Error(t('order.pay.gatewayFailed')))
      document.body.appendChild(script)
    })

  const handlePayNow = async () => {
    if (!order) return
    setIsPayingNow(true)
    setPaymentError('')
    try {
      if (payChoice === 'upi') {
        const started = await upi.start({ purpose: 'order', orderId: order.id })
        if (!started || started.mode === 'manual') setIsPayingNow(false)
        return
      }
      await loadRazorpayScript()
      const rzpRes = await fetch('/api/razorpay/create-order', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...PH },
        body: JSON.stringify({ orderId: order.id }),
      })
      const rzpData = await rzpRes.json()
      if (!rzpRes.ok) throw new Error(rzpData.error || t('order.pay.initiateFailed'))
      let bank: ReturnType<typeof watchBankTransfer> | undefined
      const options = {
        key: rzpData.key_id ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: rzpData.amount,
        currency: rzpData.currency,
        name: identity.name,
        description: `Order #${order.orderNumber}`,
        order_id: rzpData.razorpayOrderId,
        handler: async (response: any) => {
          try {
            const verifyRes = await fetch('/api/razorpay/verify', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json', ...PH },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                orderId: order.id,
              }),
            })
            const verifyData = await verifyRes.json()
            if (!verifyRes.ok) throw new Error(verifyData.error || t('order.pay.verificationFailed'))
            await fetchOrder()
            setIsPayingNow(false)
          } catch (err: any) {
            setPaymentError(err?.message || t('order.pay.verifyContact'))
            setIsPayingNow(false)
          }
        },
        prefill: {
          name: order.shippingAddress?.full_name || '',
          email: user?.email || '',
          contact: order.shippingAddress?.phone || '',
        },
        theme: { color: '#f97316' },
        config: razorpayDisplayConfig({ hideUpi: upiEnabled, hideBankTransfer: !offerBank }),
        modal: {
          ondismiss: () => {
            setIsPayingNow(false)
            if (!bank?.submitted()) return
            void bank.orderId().then(id => {
              if (id) window.location.href = bp(`/business/pay/bank/${id}`)
            })
          },
        },
      }
      const rzp = new (window as any).Razorpay(options)
      if (offerBank) bank = watchBankTransfer(rzp, { razorpayOrderId: rzpData.razorpayOrderId, orderId: order.id }, PH)
      rzp.on('payment.failed', (response: any) => {
        setPaymentError(t('order.pay.failedReason', { reason: String(response.error.description) }))
        setIsPayingNow(false)
      })
      rzp.open()
    } catch (err: any) {
      setPaymentError(err.message)
      setIsPayingNow(false)
    }
  }

  // Changed items the store asks about: confirmed (an extra paid in Checkout, as in the shop) or declined.
  const confirmChange = async (adjId: string) => {
    if (!order) return
    setChangeBusy(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/adjustments/${adjId}/confirm`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...PH },
        body: '{}',
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || ta('orderDetail.errors.confirmChange'))
      if (data.settlement === 'collect' && payChoice === 'upi') {
        const started = await upi.start({ purpose: 'order_adjustment', adjustmentId: adjId })
        if (!started || started.mode === 'manual') setChangeBusy(false)
        return
      }
      if (data.settlement === 'collect' && data.razorpayOrderId) {
        await loadRazorpayScript()
        const rzp = new (window as any).Razorpay({
          key: data.key_id ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
          amount: data.amount,
          currency: data.currency,
          name: identity.name,
          description: ta('orderDetail.razorpay.orderChanges', { number: order.orderNumber }),
          order_id: data.razorpayOrderId,
          handler: async (response: any) => {
            try {
              const vr = await fetch('/api/razorpay/verify', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json', ...PH },
                body: JSON.stringify({
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                }),
              })
              const vd = await vr.json()
              if (!vr.ok) throw new Error(vd.error || ta('orderDetail.errors.verification'))
              await fetchOrder()
            } catch (err: any) {
              showToast(err?.message || ta('orderDetail.errors.confirmationFailed'), 'error')
            }
            setChangeBusy(false)
          },
          prefill: {
            name: order.shippingAddress?.full_name || '',
            email: user?.email || '',
            contact: order.shippingAddress?.phone || '',
          },
          theme: { color: '#f97316' },
          config: razorpayDisplayConfig({ hideUpi: upiEnabled, hideBankTransfer: true }),
          modal: { ondismiss: () => setChangeBusy(false) },
        })
        rzp.on('payment.failed', (r: any) => {
          showToast(ta('orderDetail.errors.paymentFailed', { reason: r.error?.description || '' }), 'error')
          setChangeBusy(false)
        })
        rzp.open()
        return
      }
      await fetchOrder()
    } catch (err: any) {
      showToast(err.message, 'error')
    }
    setChangeBusy(false)
  }

  const declineChange = async (adjId: string) => {
    if (!order) return
    setChangeBusy(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/adjustments/${adjId}/reject`, { method: 'POST', credentials: 'include', headers: PH })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || ta('orderDetail.errors.declineChanges'))
      await fetchOrder()
    } catch (err: any) {
      showToast(err.message, 'error')
    }
    setChangeBusy(false)
  }

  if (authLoading || loading) return <OrderDetailSkeleton portal="business" />

  if (!user) return null

  if (error || !order) {
    return (
      <div className="bg-surface min-h-screen">
        <BusinessAccountMobileHeader />
        <div className="container mx-auto px-4">
          <div className="py-4">
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-6 sm:p-12 text-center">
              <h3 className="ui-heading text-xl font-semibold text-foreground mb-2">{t('order.detail.notFound')}</h3>
              <p className="text-foreground-secondary mb-6">{error || t('order.detail.loadError')}</p>
              <Link
                href={bp('/business/account/orders')}
                className="ui-btn inline-block px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 bg-accent-500 hover:bg-accent-600 text-white rounded-lg font-semibold transition-colors"
              >
                {t('order.detail.viewAll')}
              </Link>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="bg-surface min-h-screen">
      <BusinessAccountMobileHeader />
      <div className="container mx-auto px-4 pb-8">
        <div className="py-4 sm:py-6 space-y-4 sm:space-y-6">
          {/* Order Header */}
          <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="ui-heading text-xl font-bold text-foreground break-words">{t('order.detail.heading', { number: order.orderNumber })}</h2>
                {order.originalOrderId && order.originalOrderNumber && (
                  <p className="text-sm text-blue-600 dark:text-blue-400 mt-0.5">
                    {t.rich('order.detail.replacementFor', {
                      number: order.originalOrderNumber,
                      link: chunks => (
                        <Link
                          href={bp(`/business/account/orders/${order.originalOrderId}`)}
                          className="underline hover:text-blue-800 dark:hover:text-blue-300"
                        >
                          {chunks}
                        </Link>
                      ),
                    })}
                  </p>
                )}
                <p className="text-sm text-foreground-secondary mt-1">
                  {t('order.detail.placedOn', {
                    date: fmt.date(order.createdAt, { day: 'numeric', month: 'long', year: 'numeric' }),
                    time: fmt.date(order.createdAt, { hour: '2-digit', minute: '2-digit' }),
                  })}
                </p>
              </div>
              {/* Page actions: icons on phones, labelled from sm */}
              <div className="flex shrink-0 items-center gap-2">
                {order.hasDigital && order.vaultUrl && (
                  <a
                    href={order.vaultUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('order.detail.openMyVault')}
                    title={t('order.detail.openMyVault')}
                    className="ui-btn inline-flex items-center justify-center gap-1.5 min-h-11 max-md:min-h-control min-w-11 max-md:min-w-control sm:px-3 rounded-lg text-xs font-semibold bg-green-600 hover:bg-green-700 text-white shadow-sm transition-colors"
                  >
                    <Vault className="w-5 h-5 sm:w-4 sm:h-4" aria-hidden />
                    <span className="hidden sm:inline">{t('order.detail.openMyVault')}</span>
                  </a>
                )}
                {order.invoiceNumber && !order.originalOrderId && order.viewToken && (
                  <a
                    href={documentUrlForLocation('invoice', window.location, order.viewToken)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('order.detail.viewInvoice')}
                    title={t('order.detail.viewInvoice')}
                    className="ui-btn inline-flex items-center justify-center gap-1.5 min-h-11 max-md:min-h-control min-w-11 max-md:min-w-control sm:px-3 rounded-lg text-xs font-semibold bg-accent-500 hover:bg-accent-600 text-white shadow-sm transition-colors"
                  >
                    <FileText className="w-5 h-5 sm:w-4 sm:h-4" aria-hidden />
                    <span className="hidden sm:inline">{t('order.detail.viewInvoice')}</span>
                  </a>
                )}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span
                className={`ui-badge inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium ${getStatusColor(order.status)}`}
              >
                {statusLabel(order.status)}
              </span>
              <span
                className={`ui-badge inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium capitalize ${getPaymentStatusColor(order.paymentStatus)}`}
              >
                {/* i18n-keys: business.order.paymentStatus.* */}
                {t('order.detail.payment', {
                  status: KNOWN_PAYMENT_STATUSES.includes(order.paymentStatus)
                    ? t(`order.paymentStatus.${order.paymentStatus}`)
                    : order.paymentStatus,
                })}
              </span>
            </div>
            {CANCELLABLE_STATUSES.includes(order.status) && !order.hasDigital && (
              <button
                type="button"
                onClick={handleCancelOrder}
                disabled={isCancelling}
                className="mt-4 w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-control md:min-h-0 px-4 sm:px-3 sm:py-1.5 rounded-lg text-sm sm:text-xs font-semibold bg-red-500 hover:bg-red-600 text-white shadow-sm transition-colors disabled:opacity-50"
              >
                <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden />
                {order.status === 'pending' && order.paymentStatus === 'unpaid'
                  ? t('order.detail.cancelOrder')
                  : t('order.requestCancellation')}
              </button>
            )}
          </div>

          {/* Status banners */}
          {order.status === 'cancel_requested' && (
            <div className="bg-orange-50 dark:bg-orange-900/30 border border-orange-200 dark:border-orange-800 rounded-lg p-4">
              <div className="flex gap-3">
                <svg
                  className="w-5 h-5 text-orange-600 dark:text-orange-400 flex-shrink-0 mt-0.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <p className="text-orange-800 dark:text-orange-300 text-sm">
                  {t('order.detail.cancelPending')}
                </p>
              </div>
            </div>
          )}

          {order.pendingAdjustment && (
            <OrderChangeCard
              change={order.pendingAdjustment}
              busy={changeBusy}
              onConfirm={confirmChange}
              onDecline={declineChange}
              payment={upiEnabled ? <PaymentSections compact upi razorpay={isRazorpayEnabled} value={payChoice} onChange={setPayPick} /> : undefined}
            />
          )}

          {/* Payment banners: the pay cards load the amount themselves, once more when a change moved the total. */}
          {(order.paymentMode === 'bank_transfer' || (offerBank && order.paymentStatus === 'pending')) && order.paymentStatus !== 'paid' && (
            <BankTransferCard key={`bank-${order.totalAmount}`} orderId={order.id} headers={PH} href={bp(`/business/pay/bank/${order.id}`)} />
          )}
          {order.paymentMode === 'manual_method' && order.paymentStatus !== 'paid' && order.status !== 'cancel_requested' && (
            <ManualPayCard key={`manual-${order.totalAmount}`} orderId={order.id} headers={PH} href={bp(`/business/pay/manual/${order.id}`)} />
          )}
          {order.paymentStatus === 'paid' && (
            <div className="bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-800 rounded-lg p-4">
              <div className="flex gap-3">
                <svg
                  className="w-5 h-5 text-green-600 dark:text-green-400 flex-shrink-0 mt-0.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <p className="text-green-800 dark:text-green-300 text-sm font-medium">
                  {t('order.pay.received')}
                </p>
              </div>
            </div>
          )}

          {order.paymentStatus === 'unpaid' &&
            canPayOnline &&
            order.status !== 'cancelled' &&
            order.status !== 'cancel_requested' && (
              <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex gap-3 flex-1 min-w-0">
                    <svg
                      className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                    <div className="min-w-0 flex-1">
                      <p className="text-blue-800 dark:text-blue-300 text-sm">
                        {t('order.pay.pending')}
                      </p>
                      {timeLeft !== null && timeLeft > 0 && (
                        <p className="text-blue-900 dark:text-blue-200 text-sm font-bold mt-2">
                          {t('order.pay.timeRemaining', {
                            time: `${Math.floor(timeLeft / 60000)}:${String(Math.floor((timeLeft % 60000) / 1000)).padStart(2, '0')}`,
                          })}
                        </p>
                      )}
                      {isAutoCancelling && (
                        <p className="text-blue-800 dark:text-blue-300 text-sm mt-2">
                          {t('order.pay.expired')}
                        </p>
                      )}
                      {upiEnabled && !isAutoCancelling && (
                        <div className="mt-3 max-w-md">
                          <PaymentSections compact upi razorpay={isRazorpayEnabled} value={payChoice} onChange={setPayPick} />
                        </div>
                      )}
                    </div>
                  </div>
                  {!isAutoCancelling && (
                    <button
                      type="button"
                      onClick={handlePayNow}
                      disabled={isPayingNow}
                      className="ui-btn flex-shrink-0 w-full sm:w-auto min-h-11 max-md:min-h-control justify-center px-4 py-2 bg-accent-500 hover:bg-accent-600 text-white rounded-lg font-semibold text-sm transition-colors disabled:bg-accent-300 disabled:cursor-not-allowed flex items-center"
                    >
                      {isPayingNow ? (
                        <>
                          <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full me-2" />
                          {t('order.pay.processing')}
                        </>
                      ) : (
                        t('order.pay.payAmount', { amount: loose(order.totalAmount) })
                      )}
                    </button>
                  )}
                </div>
              </div>
            )}

          {order.paymentStatus === 'unpaid' &&
            !canPayOnline &&
            order.status !== 'cancelled' &&
            order.status !== 'cancel_requested' && (
              <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                <div className="flex gap-3">
                  <svg
                    className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                  <p className="text-blue-800 dark:text-blue-300 text-sm">
                    {t('order.pay.contact')}
                  </p>
                </div>
              </div>
            )}

          {order.paymentStatus === 'failed' &&
            canPayOnline &&
            order.status !== 'cancelled' &&
            order.status !== 'cancel_requested' && (
              <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg p-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex gap-3 flex-1 min-w-0">
                    <svg
                      className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                    <div className="min-w-0 flex-1">
                      <p className="text-red-800 dark:text-red-300 text-sm">
                        {t('order.pay.failed')}
                      </p>
                      {timeLeft !== null && timeLeft > 0 && (
                        <p className="text-red-900 dark:text-red-200 text-sm font-bold mt-2">
                          {t('order.pay.timeRemaining', {
                            time: `${Math.floor(timeLeft / 60000)}:${String(Math.floor((timeLeft % 60000) / 1000)).padStart(2, '0')}`,
                          })}
                        </p>
                      )}
                      {isAutoCancelling && (
                        <p className="text-red-800 dark:text-red-300 text-sm mt-2">{t('order.pay.expired')}</p>
                      )}
                      {upiEnabled && !isAutoCancelling && (
                        <div className="mt-3 max-w-md">
                          <PaymentSections compact upi razorpay={isRazorpayEnabled} value={payChoice} onChange={setPayPick} />
                        </div>
                      )}
                    </div>
                  </div>
                  {!isAutoCancelling && (
                    <button
                      type="button"
                      onClick={handlePayNow}
                      disabled={isPayingNow}
                      className="ui-btn flex-shrink-0 w-full sm:w-auto min-h-11 max-md:min-h-control justify-center px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-semibold text-sm transition-colors disabled:bg-red-300 disabled:cursor-not-allowed flex items-center"
                    >
                      {isPayingNow ? (
                        <>
                          <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full me-2" />
                          {t('order.pay.processing')}
                        </>
                      ) : (
                        t('order.pay.retry')
                      )}
                    </button>
                  )}
                </div>
              </div>
            )}

          {(paymentError || (upi.error && !upi.manual)) && (
            <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg p-4">
              <p className="text-red-800 dark:text-red-300 text-sm">{paymentError || upi.error}</p>
            </div>
          )}
          <UpiManualDialog
            manual={upi.manual}
            busy={upi.busy}
            error={upi.error}
            onConfirm={upi.confirmUtr}
            onClose={() => {
              upi.dismissManual()
              setIsPayingNow(false)
            }}
          />

          {/* Estimated Delivery */}
          {!['cancelled', 'returned'].includes(order.status) &&
            !order.isAllDigital &&
            (() => {
              const edd = resolveOrderEdd(order, fmt.date)
              if (!edd) return null
              const { label, sub, color } = getEddDisplay(order, edd, fmt.date, timeZone, t)
              return (
                <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default px-4 sm:px-6 py-4 flex items-center gap-3">
                  <svg
                    className="w-5 h-5 text-accent-500 shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                    />
                  </svg>
                  <div className="min-w-0">
                    <p className={`text-sm font-semibold ${color}`}>{label}</p>
                    <p className="text-xs text-foreground-muted">{sub}</p>
                    {order.status !== 'delivered' && (
                      <DeliveryPromise speed={order.deliverySpeed} promiseAt={order.deliveryPromiseAt} className="text-xs font-medium text-accent-600 dark:text-accent-400 mt-0.5" />
                    )}
                  </div>
                </div>
              )
            })()}
          {order.awbNumber && !order.isAllDigital && (
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default">
              <div className="px-4 sm:px-6 py-4 border-b border-border-default flex items-center gap-2">
                <svg className="w-5 h-5 text-accent-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
                  />
                </svg>
                <h3 className="ui-heading text-base font-semibold text-foreground">{t('order.detail.tracking')}</h3>
              </div>
              <div className="p-4 sm:p-6">
                <DelhiveryTracking
                  orderId={order.id}
                  apiBase="/api/orders"
                  headers={{ 'x-auth-portal': 'business' }}
                  promise={order.deliveryPromiseAt && order.deliverySpeed !== 'standard' ? { speed: order.deliverySpeed, at: order.deliveryPromiseAt } : null}
                />
              </div>
            </div>
          )}

          {/* Order Items */}
          <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
            <h3 className="ui-heading text-lg font-bold text-foreground mb-4">
              {t('order.detail.items', { count: order.items.length })}
            </h3>
            <div className="space-y-4">
              {order.items.map(item => {
                const primaryImage =
                  item.products?.product_images?.find(img => img.is_primary) || item.products?.product_images?.[0]
                return (
                  <div key={item.id} className="flex gap-3 sm:gap-4 pb-4 border-b border-border-default last:border-b-0">
                    <div className="relative w-16 h-16 sm:w-20 sm:h-20 flex-shrink-0 bg-surface-elevated rounded-lg overflow-hidden border border-border-default">
                      {primaryImage ? (
                        <img
                          src={primaryImage.thumbnail_url || primaryImage.image_url}
                          alt={item.productName}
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
                      {item.products?.slug ? (
                        <Link
                          href={bp(`/business/products/${item.products.slug}`)}
                          className="font-medium text-foreground hover:text-accent-600 dark:hover:text-accent-400 block break-words"
                        >
                          {item.productName}
                        </Link>
                      ) : (
                        <p className="font-medium text-foreground break-words">{item.productName}</p>
                      )}
                      {item.variantName && (
                        <span className="ui-badge inline-flex items-center mt-1 px-2 py-0.5 rounded-full text-xs font-medium bg-accent-50 dark:bg-accent-900/30 text-accent-700 dark:text-accent-300 border border-accent-200 dark:border-accent-700">
                          <bdi>{item.variantName}</bdi>
                        </span>
                      )}
                      {item.subVariantName && (
                        <span className="ui-badge inline-flex items-center mt-1 ms-1 px-2 py-0.5 rounded-full text-xs font-medium bg-surface-secondary text-foreground-secondary border border-border-default">
                          <bdi>{item.subVariantName}</bdi>
                        </span>
                      )}
                      <AddonLineList
                        addons={item.addons?.map(a => ({ name: a.name, kind: a.kind, duration_months: a.durationMonths, quantity: a.quantity, total: a.totalPrice }))}
                      />
                      <ProductWarningBadges
                        fragile={item.products?.fragile}
                        hazardous={item.products?.hazardous}
                        flammable={item.products?.flammable}
                        size="xs"
                      />
                      {item.isDigital && (
                        <p className="text-xs mt-1">
                          {item.accessGranted ? (
                            <span className="text-green-700 dark:text-green-400 font-medium">
                              {t('order.detail.accessGranted')}
                              {item.vaultUrl && (
                                <>
                                  {' · '}
                                  <a href={item.vaultUrl} target="_blank" rel="noopener noreferrer" className="underline">
                                    {t('order.detail.openInVault')}
                                  </a>
                                </>
                              )}
                            </span>
                          ) : item.accessRevoked ? (
                            <span className="text-red-600 dark:text-red-400 font-medium">{t('order.detail.accessRevoked')}</span>
                          ) : (
                            <span className="text-foreground-muted">{t('order.detail.digitalPending')}</span>
                          )}
                        </p>
                      )}
                      {(() => {
                        const isFractional = item.buyUnit
                          ? CONTINUOUS_UNITS.has(item.buyUnit.toLowerCase())
                          : item.buyMode === 'weight' || item.buyMode === 'length'
                        const qtyDisplay = isFractional
                          ? `${Number(item.quantity).toFixed(3)}${item.buyUnit ? ` ${unitWord(item.buyUnit)}` : ''}`
                          : `${Math.round(Number(item.quantity))}${item.buyUnit && item.buyUnit !== 'unit' ? ` ${unitWord(item.buyUnit)}` : ''}`
                        const priceUnitSuffix = item.buyUnit && item.buyUnit !== 'unit' ? ` / ${unitWord(item.buyUnit)}` : ''
                        return (
                          <>
                            <p className="text-sm text-foreground-secondary mt-1">{t('order.quantity', { value: qtyDisplay })}</p>
                            <p className="text-sm font-semibold text-foreground mt-1">
                              {fmt.money(item.unitPrice)}
                              {priceUnitSuffix} × {qtyDisplay} ={' '}
                              {fmt.money(item.totalPrice)}
                            </p>
                          </>
                        )
                      })()}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Totals */}
            <div className="mt-6 pt-4 border-t-2 border-border-default space-y-2">
              <div className="flex justify-between gap-3 text-sm text-foreground-secondary">
                <span>{t('order.totals.subtotal')}</span>
                <span>{fmt.money(order.subtotal)}</span>
              </div>
              {order.taxAmount > 0 && !order.taxLines && (
                <div className="flex justify-between gap-3 text-sm text-foreground-muted">
                  <span>{t('order.totals.inclGst')}</span>
                  <span>{fmt.money(order.taxAmount)}</span>
                </div>
              )}
              {order.discountAmount > 0 && (
                <div className="flex justify-between gap-3 text-sm text-green-600 dark:text-green-400 font-medium">
                  <span>{t('order.totals.discount')}</span>
                  <span>−{fmt.money(order.discountAmount)}</span>
                </div>
              )}
              {order.businessDiscountAmount > 0 && (
                <div className="flex justify-between gap-3 text-sm text-green-600 dark:text-green-400 font-medium">
                  <span>{t('order.totals.businessDiscount')}</span>
                  <span>
                    −{fmt.money(order.businessDiscountAmount)}
                  </span>
                </div>
              )}
              {(order.addonsAmount ?? 0) > 0 && (
                <div className="flex justify-between gap-3 text-sm text-foreground-secondary">
                  <span>{tAddons('summary')}</span>
                  <span>{fmt.money(order.addonsAmount ?? 0)}</span>
                </div>
              )}
              {order.shippingAmount > 0 && (
                <div className="flex justify-between gap-3 text-sm text-foreground-secondary">
                  <span>{t('order.totals.delivery')}</span>
                  <span>{fmt.money(order.shippingAmount)}</span>
                </div>
              )}
              <div className="space-y-2 text-sm empty:hidden">
                <TaxRows tax={orderTax(order.taxLines, order.pricesIncludeTax)} place="above" />
              </div>
              <div className="flex justify-between items-center gap-3 pt-2">
                <span className="text-lg font-bold text-foreground">{t('order.total')}</span>
                <span className="text-xl sm:text-2xl font-bold text-primary-600 dark:text-primary-400 whitespace-nowrap">
                  {fmt.money(order.totalAmount)}
                </span>
              </div>
              <TaxRows tax={orderTax(order.taxLines, order.pricesIncludeTax)} place="below" />
              {isIndia && order.taxAmount > 0 && <p className="text-xs text-foreground-muted">{t('order.totals.inclusive')}</p>}
            </div>
          </div>

          {/* Shipping Address */}
          {order.shippingAddress && (
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
              <h3 className="ui-heading text-lg font-bold text-foreground mb-4">
                {order.isAllDigital ? t('order.detail.billingAddress') : t('order.shippingAddress')}
              </h3>
              <div className="text-foreground-secondary [overflow-wrap:anywhere]">
                <p className="font-semibold">{order.shippingAddress.full_name}</p>
                <p className="mt-2"><bdi>{order.shippingAddress.address_line1}</bdi></p>
                {order.shippingAddress.address_line2 && <p><bdi>{order.shippingAddress.address_line2}</bdi></p>}
                {order.shippingAddress.landmark && (
                  <p className="text-sm">{t('order.detail.landmark', { landmark: order.shippingAddress.landmark })}</p>
                )}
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
                {order.shippingAddress.phone && (
                  <p className="mt-2">{t('order.detail.phone', { phone: ltrText(order.shippingAddress.phone, locale) })}</p>
                )}
              </div>
              <OrderAddressChange
                orderId={order.id}
                canChange={!!order.canChangeAddress && !order.isAllDigital}
                request={order.addressChange ?? null}
                currentAddress={order.shippingAddress}
                portalHeader="business"
                onChanged={fetchOrder}
              />
            </div>
          )}

          {/* Order Notes */}
          {order.notes && (
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
              <h3 className="ui-heading text-lg font-bold text-foreground mb-2">{t('order.detail.notes')}</h3>
              <p className="text-foreground-secondary whitespace-pre-wrap [overflow-wrap:anywhere]">{order.notes}</p>
            </div>
          )}



          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-4">
            <Link
              href={bp('/business/account/orders')}
              className="ui-btn flex-1 bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-colors text-center"
            >
              {t('order.detail.viewAll')}
            </Link>
            <Link
              href={bp('/business/products')}
              className="ui-btn flex-1 bg-surface-elevated text-foreground-secondary px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1 rounded-lg border-2 border-border-secondary hover:bg-surface-secondary transition-colors text-center font-semibold"
            >
              {t('order.detail.continueShopping')}
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
