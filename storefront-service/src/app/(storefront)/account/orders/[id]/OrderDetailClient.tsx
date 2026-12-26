'use client'

import { documentUrlForLocation } from '@/lib/tenancy/forms-host'
import { useAuth } from '@/contexts/AuthContext'
import { use, useEffect, useState, useRef, useCallback, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate, ltrText, TIME_ZONE, zonedToday } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocaleRouter, useLocalizedHref } from '@/components/i18n/LocaleRouting'
import { useCart } from '@/contexts/CartContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useToast } from '@/contexts/ToastContext'
import AccountMobileHeader from '@/components/visitor/AccountMobileHeader'
import CustomSelect from '@/components/visitor/CustomSelect'
import DelhiveryTracking from '@/components/DelhiveryTracking'
import { DeliveryPromise } from '@/components/shared/DeliverySpeed'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import ReviewModal from './ReviewModal'
import OrderAddressChange, { type AddressChangeInfo } from '@/components/shared/OrderAddressChange'
import { fmtQty } from '@/lib/shared/number-display'
import { OrderDetailSkeleton } from '@/components/visitor/skeletons/account'
import { BankTransferCard, PaymentSections, UpiManualDialog, razorpayDisplayConfig, upiFlag, useUpiPayment, type PaymentChoice, type UpiStartBody } from '@/components/payments'
import { watchBankTransfer } from '@/components/payments/razorpay-bank'
import ManualPayCard from '@/components/payments/ManualPayCard'
import { useOrderStatusLabel } from '../_lib/useOrderStatusLabel'
import UnitLabel from '@/components/shared/UnitLabel'
import { AddonLineList } from '@/components/shared/CartLineAddons'
import { addressCountry, countryLine, localityLine } from '@/lib/site/address-lines'
import { ChevronLeft, Clock, FileText, FolderLock, Minus, Plus, Undo2, X } from 'lucide-react'
import type { TaxLine } from '@jeffi/gst'
import { TaxRows } from '@/components/shared/CheckoutTax'
import { orderTax } from '@/lib/shared/order-tax'
import { lineRefund, returnRefund } from '@jeffi/api-contracts/src/return-refund'

const CANCELLABLE_STATUSES = ['pending', 'confirmed', 'processing']
const RETURN_STATUSES = ['return_requested', 'return_approved', 'return_received', 'return_rejected', 'returned']
// The return reason that declares a withdrawal (WITHDRAWAL_REASON on the server).
const WITHDRAWAL = 'withdrawal'
// A return can be asked again after one was refused (RETURNABLE_ORDER_STATUSES on the server).
const RETURNABLE = ['delivered', 'return_rejected']

interface OrderItemAddon {
  name: string
  kind: string
  durationMonths: number | null
  quantity: number
  totalPrice: number
}

const addonRows = (a?: OrderItemAddon[]) =>
  a?.map(x => ({ name: x.name, kind: x.kind, duration_months: x.durationMonths, quantity: x.quantity, total: x.totalPrice }))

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
  addons?: OrderItemAddon[]
  buyMode?: string
  buyUnit?: string | null
  returnAllowed: boolean
  returnWindowDays: number
  replacementAllowed: boolean
  replacementWindowDays: number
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
    product_images: Array<{
      thumbnail_url: string
      image_url: string
      is_primary: boolean
    }>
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
  shippingAmount: number
  codFeeAmount?: number
  addonsAmount?: number
  status: string
  paymentStatus: string
  paymentMode?: string | null
  source?: string | null
  /** A UTR the customer submitted, waiting for the store to approve it. */
  upiConfirmation?: { utr: string | null; submittedAt: string | null } | null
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
  pendingAdjustment?: {
    id: string
    status: string
    settlement_type: 'refund' | 'collect' | 'cod_adjust' | 'none'
    net_diff: string | number
    old_total?: string | number
    new_total: string | number
    /** Not paid yet: they pay new_total instead of old_total. */
    unpaid?: boolean
    lines: Array<{
      action: 'switch' | 'remove' | 'quantity'
      old: { name: string; quantity: number; unit: string | null }
      new: { productName: string; quantity: number; unit: string | null; total: number } | null
    }> | null
  } | null
  pendingVariantChange?: {
    id: string
    productName: string
    oldVariantName: string | null
    newVariantName: string | null
    oldUnitPrice: number
    newUnitPrice: number
    qty: number
    priceDiff: number
    settlementType: 'refund' | 'collect' | 'cod_adjust' | 'none'
    status: string
  } | null
}

const LONG_DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }

function resolveOrderEdd(order: OrderDetails, locale: string): string | null {
  if (!order.estimatedDeliveryDate) return null
  // A calendar day, read in UTC so no time zone moves it.
  return formatDate(order.estimatedDeliveryDate + 'T00:00:00Z', locale, LONG_DATE, 'UTC')
}
function getEddDisplay(
  order: OrderDetails,
  edd: string,
  t: ReturnType<typeof useTranslations>,
  locale: string,
  zone: string
): { label: string; sub: string; color: string } {
  // A return is asked for a delivered order only: it stays delivered.
  if (order.status === 'delivered' || RETURN_STATUSES.includes(order.status)) {
    return {
      label: t('orderDetail.edd.delivered'),
      sub: order.deliveredAt ? formatDate(order.deliveredAt, locale, LONG_DATE, zone) : edd,
      color: 'text-green-600 dark:text-green-400',
    }
  }
  if (order.status === 'out_for_delivery') {
    return { label: t('orderDetail.edd.arrivingToday'), sub: t('orderDetail.edd.outForDelivery'), color: 'text-accent-500' }
  }
  // Today in the store's zone, as a local midnight.
  const today = new Date(zonedToday(zone) + 'T00:00:00')
  // Compute the day diff from the normalized ISO date (YYYY-MM-DD) parsed as UTC —
  // matching the admin page — so both surfaces agree on the calendar day regardless
  // of the server's local timezone. (`edd` is the already-formatted display string.)
  const eddDate = new Date(String(order.estimatedDeliveryDate).slice(0, 10) + 'T00:00:00Z')
  const diffDays = Math.round((eddDate.getTime() - today.getTime()) / 86400000)
  if (diffDays === 0) return { label: t('orderDetail.edd.arrivingToday'), sub: edd, color: 'text-accent-500' }
  if (diffDays === 1) return { label: t('orderDetail.edd.arrivingTomorrow'), sub: edd, color: 'text-accent-500' }
  if (diffDays < 0)
    return {
      label: t('orderDetail.edd.expectedBy', { date: edd }),
      sub: t('orderDetail.edd.delayed'),
      color: 'text-orange-500 dark:text-orange-400',
    }
  if (order.courierEdd && order.courierEdd === String(order.estimatedDeliveryDate).slice(0, 10))
    return {
      label: t('orderDetail.edd.expectedBy', { date: edd }),
      sub: t('orderDetail.edd.courierEstimate'),
      color: 'text-foreground',
    }
  return { label: t('orderDetail.edd.estimated'), sub: edd, color: 'text-foreground' }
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

export default function OrderDetailClient({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const t = useTranslations('account')
  const tq = useTranslations('ui.quantity')
  const tAddons = useTranslations('checkout.addons')
  const locale = useLocale()
  const f = useStoreFormatters()
  // Whole amounts print without decimals.
  const rupees = (n: number) => f.money(n, { fractionDigits: Number.isInteger(n) ? 0 : 2 })
  const statusLabel = useOrderStatusLabel()
  const localize = useLocalizedHref()
  const { user, isLoading: authLoading } = useAuth()
  const {
    flags: { razorpayEnabled: isRazorpayEnabled },
    flags: storeFlags,
    orderAutoCancelMinutes,
    identity: storeIdentity,
    region,
  } = useStoreConfig()
  const zone = region?.timeZone || TIME_ZONE
  const upiEnabled = upiFlag(storeFlags)
  const offerBank = !!storeFlags.razorpayBankTransferEnabled
  const canPayOnline = isRazorpayEnabled || upiEnabled
  // null = default (UPI when the store offers it).
  const [payPick, setPayPick] = useState<PaymentChoice | null>(null)
  const payChoice: PaymentChoice = payPick === 'razorpay' && isRazorpayEnabled ? 'razorpay' : upiEnabled ? 'upi' : 'razorpay'
  const upi = useUpiPayment({ returnTo: `/account/orders/${id}` })
  const router = useLocaleRouter()
  const [order, setOrder] = useState<OrderDetails | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showCancelConfirm, setShowCancelConfirm] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)
  const [isPayingNow, setIsPayingNow] = useState(false)

  const [razorpayLoaded, setRazorpayLoaded] = useState(false)
  const [vcrBusy, setVcrBusy] = useState(false)
  const [timeLeft, setTimeLeft] = useState<number | null>(null)
  const [isAutoCancelling, setIsAutoCancelling] = useState(false)
  const autoCancelTriggeredRef = useRef(false)
  const { refreshCart } = useCart()
  const { showToast } = useToast()

  const [returnRequest, setReturnRequest] = useState<{
    id: string
    type: string
    status: string
    reason: string
    description?: string | null
    admin_notes?: string | null
    replacement_order_id?: string | null
    replacement_order_number?: string | null
    rvp_awb_number?: string | null
    items?: Array<{
      id: string
      product_name?: string | null
      variant_name?: string | null
      quantity: number
      unit_price: number
      refund_amount: number
    }> | null
  } | null>(null)
  const [monthlyLimitReached, setMonthlyLimitReached] = useState(false)
  const [refundBreakdown, setRefundBreakdown] = useState<{
    grossRefund: number
    charge: number
    netRefund: number
  } | null>(null)
  // False while a refund is still owed: no gateway took it and the store has not recorded sending it.
  const [refundSent, setRefundSent] = useState<boolean | null>(null)
  const [nothingPaid, setNothingPaid] = useState(false)
  const [showReturnForm, setShowReturnForm] = useState(false)
  const [returnType, setReturnType] = useState<'refund' | 'replacement'>('refund')
  const [returnReason, setReturnReason] = useState('')
  const [returnDescription, setReturnDescription] = useState('')
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false)
  const [returnError, setReturnError] = useState('')
  const [returnImages, setReturnImages] = useState<File[]>([])
  const [returnImagePreviews, setReturnImagePreviews] = useState<string[]>([])
  const [isUploadingImages, setIsUploadingImages] = useState(false)
  const [returnSelectedItems, setReturnSelectedItems] = useState<Record<string, boolean>>({})
  // How many of a line go back; a line not in here goes back whole.
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({})
  // What each line gives back when all of it is returned, from the server.
  const [returnableLines, setReturnableLines] = useState<Record<string, number> | null>(null)
  // Kept back from a refund once per return, when it is closed.
  const [returnCharge, setReturnCharge] = useState(0)
  // Stores in Europe: the refund the return names (what went back, or after a withdrawal from the whole order its sum),
  // and the form's refund when every line goes back after a withdrawal on record.
  const [refundTotal, setRefundTotal] = useState<number | null>(null)
  const [wholeRefund, setWholeRefund] = useState<number | null>(null)
  // A store in Europe's 14 days: money back as a withdrawal, no reason or photo needed; every line back is everything paid.
  const [withdrawalUntil, setWithdrawalUntil] = useState<string | null>(null)
  const [withdrawalRefund, setWithdrawalRefund] = useState<number | null>(null)
  const withdrawing = returnType === 'refund' && !!withdrawalUntil
  const withdrawalAsked = withdrawing && returnReason === WITHDRAWAL
  const photoMissing = !withdrawalAsked && returnImages.length === 0

  const [reviewMap, setReviewMap] = useState<
    Record<
      string,
      {
        id: string
        rating: number
        title: string | null
        comment: string
        tags: string[]
        image_urls: string[]
        image_thumbnail_urls: string[]
      }
    >
  >({})
  const [showReviewModal, setShowReviewModal] = useState(false)

  useEffect(() => {
    if (!authLoading && !user) {
      router.push(`/login?redirect=/account/orders/${id}`)
      return
    }
    if (user) {
      fetchOrder()
    }
  }, [user, authLoading, router])

  const fetchOrder = async () => {
    try {
      const response = await fetch(`/api/orders/${id}`, { credentials: 'include' })
      if (!response.ok) {
        throw new Error(t('orderDetail.errors.fetch'))
      }
      const data = await response.json()
      setOrder(data.order)

      const revRes = await fetch(`/api/reviews?orderId=${id}`, { credentials: 'include' })
      if (revRes.ok) {
        const revData = await revRes.json()
        const map: typeof reviewMap = {}
        for (const r of revData.reviews ?? []) map[r.product_id] = r
        setReviewMap(map)
      }

      const retRes = await fetch(`/api/orders/${id}/return`, { credentials: 'include' })
      if (retRes.ok) {
        const retData = await retRes.json()
        setReturnRequest(retData.returnRequest ? { ...retData.returnRequest, items: retData.returnItems || [] } : null)
        setMonthlyLimitReached(!!retData.monthlyLimitReached)
        setRefundBreakdown(retData.refundBreakdown ?? null)
        setRefundSent(retData.refundSent ?? null)
        setNothingPaid(!!retData.nothingPaid)
        setReturnableLines(retData.returnableLines ?? null)
        setReturnCharge(Number(retData.returnCharge) || 0)
        setRefundTotal(retData.refundTotal ?? null)
        setWholeRefund(retData.wholeRefund ?? null)
        setWithdrawalUntil(retData.withdrawalUntil ?? null)
        setWithdrawalRefund(retData.withdrawalRefund ?? null)
      }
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
      const response = await fetch(`/api/orders/${id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          restoreToCart: order?.orderType !== 'direct',
          autoCancelUnpaid: true,
        }),
      })
      if (response.ok) {
        const data = await response.json().catch(() => null)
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
    if (!order) return
    if (order.status === 'cancelled' || order.status === 'cancel_requested') return
    if (order.paymentStatus !== 'failed' && order.paymentStatus !== 'unpaid') return
    if (order.paymentMode === 'cod') return // COD is paid on delivery — never a pay-now countdown
    if (order.source && order.source !== 'online') return // invoices and admin-made orders wait for payment
    if (order.upiConfirmation) return
    if (!isRazorpayEnabled) return

    const orderCreatedAt = new Date(order.createdAt).getTime()
    const deadline = orderCreatedAt + orderAutoCancelMinutes * 60 * 1000

    const tick = () => {
      const remaining = Math.max(0, deadline - Date.now())
      setTimeLeft(remaining)

      if (remaining <= 0) {
        handleAutoCancel()
      }
    }

    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [order, handleAutoCancel, orderAutoCancelMinutes, isRazorpayEnabled])

  const handleCancelOrder = async () => {
    setIsCancelling(true)
    try {
      const response = await fetch(`/api/orders/${id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ restoreToCart: order?.orderType !== 'direct' }),
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || t('orderDetail.errors.cancel'))
      }
      await fetchOrder()
      await refreshCart()
      setShowCancelConfirm(false)
      if (data.notice) showToast(data.notice, 'info')
    } catch (err: any) {
      showToast(err.message, 'error')
    } finally {
      setIsCancelling(false)
    }
  }

  const handleReturnImageAdd = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    const remaining = 3 - returnImages.length
    const toAdd = files.slice(0, remaining)
    setReturnImages(prev => [...prev, ...toAdd])
    toAdd.forEach(f => {
      const reader = new FileReader()
      reader.onload = ev => setReturnImagePreviews(prev => [...prev, ev.target?.result as string])
      reader.readAsDataURL(f)
    })
    e.target.value = ''
  }

  const handleReturnImageRemove = (idx: number) => {
    setReturnImages(prev => prev.filter((_, i) => i !== idx))
    setReturnImagePreviews(prev => prev.filter((_, i) => i !== idx))
  }

  const handleSubmitReturn = async () => {
    setIsSubmittingReturn(true)
    setReturnError('')
    if (!returnReason) {
      setReturnError(t('orderDetail.errors.reasonRequired'))
      setIsSubmittingReturn(false)
      return
    }
    if (photoMissing) {
      setReturnError(t('orderDetail.errors.photoRequired'))
      setIsSubmittingReturn(false)
      return
    }
    const selectedItemIds = Object.entries(returnSelectedItems)
      .filter(([, v]) => v)
      .map(([k]) => k)
    if (selectedItemIds.length === 0) {
      setReturnError(t('orderDetail.errors.itemRequired'))
      setIsSubmittingReturn(false)
      return
    }
    try {
      let uploadedUrls: string[] = []
      if (returnImages.length > 0) {
        setIsUploadingImages(true)
        for (const file of returnImages) {
          const fd = new FormData()
          fd.append('file', file)
          const res = await fetch(`/api/orders/${id}/return-images`, {
            method: 'POST',
            body: fd,
            credentials: 'include',
          })
          const data = await res.json()
          if (!res.ok) throw new Error(data.error || t('orderDetail.errors.imageUpload'))
          uploadedUrls.push(data.url)
        }
        setIsUploadingImages(false)
      }
      const response = await fetch(`/api/orders/${id}/return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          type: returnType,
          reason: returnReason,
          description: returnDescription || undefined,
          image_urls: uploadedUrls,
          items: selectedItemIds.map(itemId => ({
            order_item_id: itemId,
            quantity: returnQuantities[itemId] ?? order!.items.find(i => i.id === itemId)!.quantity,
          })),
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || t('orderDetail.errors.submitReturn'))
      showToast(t('orderDetail.returnSubmitted'), 'success')
      setShowReturnForm(false)
      setReturnSelectedItems({})
      setReturnQuantities({})
      await fetchOrder()
    } catch (err: any) {
      showToast(err.message, 'error')
    } finally {
      setIsSubmittingReturn(false)
    }
  }

  const loadRazorpayScript = (): Promise<void> => {
    return new Promise((resolve, reject) => {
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
      script.onerror = () => reject(new Error(t('orderDetail.errors.gateway')))
      document.body.appendChild(script)
    })
  }

  // UPI start errors surface as toasts; the manual dialog shows its own confirm errors.
  useEffect(() => {
    if (upi.error && !upi.manual) {
      showToast(upi.error, 'error')
      upi.clearError()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upi.error, upi.manual])

  const handlePayNow = async () => {
    if (!order) return
    setIsPayingNow(true)

    try {
      if (payChoice === 'upi') {
        const started = await upi.start({ purpose: 'order', orderId: order.id })
        if (!started || started.mode === 'manual') setIsPayingNow(false)
        return
      }
      await loadRazorpayScript()

      const rzpResponse = await fetch('/api/razorpay/create-order', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: order.id }),
      })
      const rzpData = await rzpResponse.json()
      if (!rzpResponse.ok) throw new Error(rzpData.error || t('orderDetail.errors.initiatePayment'))

      let bank: ReturnType<typeof watchBankTransfer> | undefined
      const options = {
        key: rzpData.key_id ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: rzpData.amount,
        currency: rzpData.currency,
        name: storeIdentity.name,
        description: t('orderDetail.razorpay.order', { number: order.orderNumber }),
        order_id: rzpData.razorpayOrderId,
        handler: async function (response: any) {
          try {
            const verifyResponse = await fetch('/api/razorpay/verify', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                orderId: order.id,
              }),
            })
            const verifyData = await verifyResponse.json()
            if (!verifyResponse.ok) throw new Error(verifyData.error || t('orderDetail.errors.verification'))

            await fetchOrder()
            setIsPayingNow(false)
          } catch (err: any) {
            showToast(err?.message || t('orderDetail.errors.verifiedFailed'), 'error')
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
          ondismiss: function () {
            setIsPayingNow(false)
            if (!bank?.submitted()) return
            void bank.orderId().then(id => {
              if (id) window.location.href = localize(`/pay/bank/${id}`)
            })
          },
        },
      }

      const rzp = new (window as any).Razorpay(options)
      if (offerBank) bank = watchBankTransfer(rzp, { razorpayOrderId: rzpData.razorpayOrderId, orderId: order.id })
      rzp.on('payment.failed', function (response: any) {
        showToast(t('orderDetail.errors.paymentFailedRetry', { reason: response.error.description }), 'error')
        setIsPayingNow(false)
      })
      rzp.open()
    } catch (err: any) {
      showToast(err.message, 'error')
      setIsPayingNow(false)
    }
  }

  const handleConfirmVariantChange = () =>
    confirmChange(`/api/orders/${order?.id}/variant-change/confirm`, 'variantChange', { purpose: 'variant_change', requestId: order?.pendingVariantChange?.id })
  const handleConfirmAdjustment = (adjId: string) =>
    confirmChange(`/api/orders/${order?.id}/adjustments/${adjId}/confirm`, 'orderChanges', { purpose: 'order_adjustment', adjustmentId: adjId })
  const handleRejectAdjustment = async (adjId: string) => {
    if (!order) return
    setVcrBusy(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/adjustments/${adjId}/reject`, { method: 'POST', credentials: 'include' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || t('orderDetail.errors.declineChanges'))
      await fetchOrder()
    } catch (err: any) {
      showToast(err.message, 'error')
    } finally {
      setVcrBusy(false)
    }
  }

  // Confirm a proposed change; when extra is due, pay it in Checkout (on the store's own keys) and verify.
  async function confirmChange(confirmUrl: string, kind: 'variantChange' | 'orderChanges', upiBody: UpiStartBody) {
    if (!order) return
    setVcrBusy(true)
    try {
      const res = await fetch(confirmUrl, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('orderDetail.errors.confirmChange'))

      // Collect path over UPI: same request, settled by the intent (the swap applies when it completes).
      if (data.settlement === 'collect' && payChoice === 'upi') {
        const started = await upi.start({ ...upiBody, requestId: upiBody.requestId ?? data.requestId })
        if (!started || started.mode === 'manual') setVcrBusy(false)
        return
      }

      // Collect path: pay the extra via Razorpay Checkout; the swap applies on verify.
      if (data.settlement === 'collect' && data.razorpayOrderId) {
        await loadRazorpayScript()
        const options = {
          key: data.key_id ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
          amount: data.amount,
          currency: data.currency,
          name: storeIdentity.name,
          description:
            kind === 'variantChange'
              ? t('orderDetail.razorpay.variantChange', { number: order.orderNumber })
              : t('orderDetail.razorpay.orderChanges', { number: order.orderNumber }),
          order_id: data.razorpayOrderId,
          handler: async function (response: any) {
            try {
              const vr = await fetch('/api/razorpay/verify', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                }),
              })
              const vd = await vr.json()
              if (!vr.ok) throw new Error(vd.error || t('orderDetail.errors.verification'))
              await fetchOrder()
              setVcrBusy(false)
            } catch (err: any) {
              showToast(err?.message || t('orderDetail.errors.confirmationFailed'), 'error')
              setVcrBusy(false)
            }
          },
          prefill: {
            name: order.shippingAddress?.full_name || '',
            email: user?.email || '',
            contact: order.shippingAddress?.phone || '',
          },
          theme: { color: '#f97316' },
          config: razorpayDisplayConfig({ hideUpi: upiEnabled, hideBankTransfer: true }),
          modal: {
            ondismiss: function () {
              setVcrBusy(false)
            },
          },
        }
        const rzp = new (window as any).Razorpay(options)
        rzp.on('payment.failed', function (r: any) {
          showToast(t('orderDetail.errors.paymentFailed', { reason: r.error?.description || '' }), 'error')
          setVcrBusy(false)
        })
        rzp.open()
        return
      }

      // Refund / COD / no-diff: applied server-side.
      await fetchOrder()
      setVcrBusy(false)
    } catch (err: any) {
      showToast(err.message, 'error')
      setVcrBusy(false)
    }
  }

  const handleRejectVariantChange = async () => {
    if (!order) return
    setVcrBusy(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/variant-change/reject`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('orderDetail.errors.declineChange'))
      await fetchOrder()
    } catch (err: any) {
      showToast(err.message, 'error')
    } finally {
      setVcrBusy(false)
    }
  }

  if (authLoading || loading) return <OrderDetailSkeleton />

  if (!user) return null

  // Delivered, and no request but a refused one.
  const mayAsk = !!order && RETURNABLE.includes(order.status) && (!returnRequest || returnRequest.status === 'rejected')

  const canRefund =
    !!order &&
    mayAsk &&
    order.items.length > 0 &&
    (() => {
      const deliveryDate = order.deliveredAt || order.updatedAt
      if (!deliveryDate) return false
      const ts = new Date(deliveryDate).getTime()
      return order.items.some(
        (item: OrderItem) => item.returnAllowed && Date.now() <= ts + item.returnWindowDays * 24 * 60 * 60 * 1000
      )
    })()

  const canReplace =
    !!order &&
    mayAsk &&
    order.items.length > 0 &&
    (() => {
      const deliveryDate = order.deliveredAt || order.updatedAt
      if (!deliveryDate) return false
      const ts = new Date(deliveryDate).getTime()
      return order.items.some(
        (item: OrderItem) =>
          item.replacementAllowed && Date.now() <= ts + item.replacementWindowDays * 24 * 60 * 60 * 1000
      )
    })()

  const canReturn = !monthlyLimitReached && (canRefund || canReplace)

  const returnWindowExpired =
    !!order &&
    mayAsk &&
    !monthlyLimitReached &&
    !(canRefund || canReplace) &&
    (() => {
      const deliveryDate = order.deliveredAt || order.updatedAt
      if (!deliveryDate) return false
      const ts = new Date(deliveryDate).getTime()
      // True only if every item that HAD a policy now has an expired window
      const eligibleItems = order.items.filter((item: OrderItem) => item.returnAllowed || item.replacementAllowed)
      if (eligibleItems.length === 0) return false
      return eligibleItems.every((item: OrderItem) => {
        const days = Math.max(item.returnWindowDays, item.replacementWindowDays)
        return Date.now() > ts + days * 24 * 60 * 60 * 1000
      })
    })()

  if (error || !order) {
    return (
      <div className="bg-surface min-h-screen">
        <AccountMobileHeader />
        <div className="container mx-auto px-4">
          <div className="py-4">
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-12 text-center">
              <h3 className="ui-heading text-xl font-semibold text-foreground mb-2">{t('orderDetail.notFound')}</h3>
              <p className="text-foreground-secondary mb-6">{error || t('orderDetail.loadFailed')}</p>
              <LocaleLink
                href="/account/orders"
                className="ui-btn inline-block px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-2 bg-accent-500 hover:bg-accent-600 text-white rounded-lg font-semibold transition-colors"
              >
                {t('orderDetail.viewAllOrders')}
              </LocaleLink>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const paymentKey = order.upiConfirmation
    ? 'confirming'
    : order.paymentStatus.replace(/_([a-z])/g, (_, c) => c.toUpperCase())
  // i18n-keys: account.orderDetail.paymentStatus.*
  const paymentLabel = t.has(`orderDetail.paymentStatus.${paymentKey}`)
    ? t(`orderDetail.paymentStatus.${paymentKey}`)
    : order.paymentStatus
  const returnHeading =
    canRefund && canReplace
      ? t('orderDetail.returnActions.both')
      : canRefund
        ? t('orderDetail.returnActions.refund')
        : t('orderDetail.returnActions.replacement')
  // A request stored before its discount counted can ask for more than the order cost.
  const returnedTotal = rupees(Math.min((returnRequest?.items ?? []).reduce((s, i) => s + parseFloat(String(i.refund_amount)), 0), order.totalAmount))
  // The form's refund, as the server will store it: the chosen part of each line, at most what the order cost.
  const formLines =
    returnType === 'refund' && returnableLines
      ? order.items
          .filter(i => returnSelectedItems[i.id] && returnableLines[i.id] != null)
          .map(i => lineRefund(returnableLines[i.id], Number(i.quantity), returnQuantities[i.id] ?? Number(i.quantity)))
      : []
  // Every line going back in full after a withdrawal, on record or asked now: everything paid comes back, the delivery included.
  const wholeSum = wholeRefund ?? (withdrawalAsked ? withdrawalRefund : null)
  const wholeBack =
    wholeSum != null &&
    returnType === 'refund' &&
    order.items.every(i => returnSelectedItems[i.id] && returnableLines?.[i.id] != null && (returnQuantities[i.id] ?? Number(i.quantity)) >= Number(i.quantity))
  const formRefund = wholeBack && wholeSum != null ? { gross: wholeSum, charge: 0, net: wholeSum } : formLines.length ? returnRefund(formLines, returnCharge, order.totalAmount) : null
  // Every order with an invoice shows it: a refund, in part or in full, leaves the invoice issued.
  const canViewInvoice = !!order.invoiceNumber && !order.originalOrderId && !!order.viewToken
  // The return form's − and +: a 44px square on phones, as the header's actions.
  const stepButton =
    'flex h-control w-control md:h-8 md:w-8 items-center justify-center rounded-full border border-border-secondary bg-surface text-foreground hover:border-accent-400 disabled:cursor-not-allowed disabled:opacity-40'
  // Phones: a 44px icon square (the label stays for screen readers); wider: the labelled pill.
  const headerAction =
    'ui-btn relative inline-flex h-control max-md:h-control w-control max-md:w-control sm:h-auto sm:w-auto max-md:min-h-control items-center justify-center gap-1.5 sm:px-3 sm:py-1.5 rounded-lg text-xs font-semibold shadow-sm transition-colors'
  const utrRef = (chunks: ReactNode) => <span className="font-mono font-medium">{chunks}</span>
  const bold = (chunks: ReactNode) => <strong>{chunks}</strong>
  const struck = (chunks: ReactNode) => <span className="line-through">{chunks}</span>

  return (
    <>
      <div className="bg-surface min-h-screen">
        <AccountMobileHeader />
        <div className="container mx-auto px-4 pb-8">
          <div className="py-4 sm:py-6 space-y-4 sm:space-y-6">
            {/* Order header: the key facts first, document actions as icons top-right (as the admin order view) */}
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
              <LocaleLink
                href="/account/orders"
                className="lg:hidden relative hit-44 mb-2 inline-flex items-center gap-1 text-xs text-foreground-muted hover:text-foreground transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5 shrink-0" aria-hidden />
                {t('sidebar.orders')}
              </LocaleLink>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="ui-heading text-xl font-bold text-foreground [overflow-wrap:anywhere]">
                    {t('orderDetail.heading', { number: order.orderNumber })}
                  </h2>
                  {order.originalOrderId && order.originalOrderNumber && (
                    <p className="text-sm text-blue-600 dark:text-blue-400 mt-0.5">
                      {t.rich('orderDetail.replacementFor', {
                        number: order.originalOrderNumber,
                        link: chunks => (
                          <a
                            href={localize(`/account/orders/${order.originalOrderId}`)}
                            className="underline hover:text-blue-800 dark:hover:text-blue-300"
                          >
                            {chunks}
                          </a>
                        ),
                      })}
                    </p>
                  )}
                  <p className="text-sm text-foreground-secondary mt-1">
                    {t('orderDetail.placedOn', {
                      date: f.date(order.createdAt, LONG_DATE),
                      time: f.date(order.createdAt, { hour: '2-digit', minute: '2-digit' }),
                    })}
                  </p>
                  <p className="text-sm text-foreground-secondary mt-0.5">
                    {t('orderDetail.totals.total')}{' '}
                    <span className="font-semibold text-foreground">{f.money(order.totalAmount)}</span>
                  </p>
                </div>
                {((order.hasDigital && order.vaultUrl) || canViewInvoice) && (
                  <div className="flex shrink-0 items-center gap-2">
                    {order.hasDigital && order.vaultUrl && (
                      <a
                        href={order.vaultUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={t('orderDetail.openMyVault')}
                        className={`${headerAction} bg-green-600 hover:bg-green-700 text-white`}
                      >
                        <FolderLock className="w-5 h-5 sm:w-3.5 sm:h-3.5 shrink-0" aria-hidden />
                        <span className="max-sm:sr-only">{t('orderDetail.openMyVault')}</span>
                      </a>
                    )}
                    {canViewInvoice && (
                      <a
                        href={documentUrlForLocation('invoice', window.location, order.viewToken!)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={t('orderDetail.viewInvoice')}
                        className={`${headerAction} bg-accent-500 hover:bg-accent-600 text-white`}
                      >
                        <FileText className="w-5 h-5 sm:w-3.5 sm:h-3.5 shrink-0" aria-hidden />
                        <span className="max-sm:sr-only">{t('orderDetail.viewInvoice')}</span>
                      </a>
                    )}
                  </div>
                )}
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
                  {t('orderDetail.paymentBadge', { status: paymentLabel })}
                </span>
                {returnWindowExpired && (
                  <span className="ui-badge inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-surface-secondary text-foreground-muted italic">
                    <Clock className="w-3 h-3 shrink-0" aria-hidden />
                    {t('orderDetail.returnWindowClosed')}
                  </span>
                )}
                {monthlyLimitReached && (canRefund || canReplace) && (
                  <span className="ui-badge inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 italic">
                    <Clock className="w-3 h-3 shrink-0" aria-hidden />
                    {t('orderDetail.monthlyLimit')}
                  </span>
                )}
              </div>
              {((CANCELLABLE_STATUSES.includes(order.status) && !order.hasDigital && !order.upiConfirmation) ||
                (canReturn && !showReturnForm)) && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {CANCELLABLE_STATUSES.includes(order.status) && !order.hasDigital && !order.upiConfirmation && (
                    <button
                      type="button"
                      onClick={() => setShowCancelConfirm(true)}
                      className="ui-btn inline-flex flex-1 sm:flex-none min-h-control md:min-h-0 items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-sm sm:text-xs font-semibold bg-red-500 hover:bg-red-600 text-white shadow-sm transition-colors"
                    >
                      <X className="w-3.5 h-3.5 shrink-0" aria-hidden />
                      {order.status === 'pending' && order.paymentStatus === 'unpaid'
                        ? t('orderDetail.cancelOrder')
                        : t('orderDetail.requestCancellation')}
                    </button>
                  )}
                  {canReturn && !showReturnForm && (
                    <button
                      type="button"
                      onClick={() => {
                        setReturnType(canRefund ? 'refund' : 'replacement')
                        setReturnReason(r => (canRefund && withdrawalUntil ? r || WITHDRAWAL : r === WITHDRAWAL ? '' : r))
                        setShowReturnForm(true)
                      }}
                      className="ui-btn inline-flex flex-1 sm:flex-none min-h-control md:min-h-0 items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-sm sm:text-xs font-semibold bg-orange-500 hover:bg-orange-600 text-white shadow-sm transition-colors"
                    >
                      <Undo2 className="w-3.5 h-3.5 shrink-0" aria-hidden />
                      {returnHeading}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Cancel Confirmation Dialog */}
            {showCancelConfirm && (
              <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg p-4 sm:p-6">
                {order.status === 'pending' && order.paymentStatus === 'unpaid' ? (
                  <>
                    <h3 className="ui-heading text-lg font-bold text-red-900 dark:text-red-300 mb-2">
                      {t('orderDetail.cancelDialog.unpaidTitle')}
                    </h3>
                    <p className="text-red-800 dark:text-red-300 text-sm mb-4">{t('orderDetail.cancelDialog.unpaidBody')}</p>
                  </>
                ) : (
                  <>
                    <h3 className="ui-heading text-lg font-bold text-red-900 dark:text-red-300 mb-2">
                      {t('orderDetail.cancelDialog.title')}
                    </h3>
                    <p className="text-red-800 dark:text-red-300 text-sm mb-4">{t('orderDetail.cancelDialog.body')}</p>
                  </>
                )}
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={handleCancelOrder}
                    disabled={isCancelling}
                    className="ui-btn px-4 py-2 max-md:min-h-control bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium text-sm transition-colors disabled:bg-red-300 disabled:cursor-not-allowed flex items-center"
                  >
                    {isCancelling ? (
                      <>
                        <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full me-2"></div>
                        {order.status === 'pending' && order.paymentStatus === 'unpaid'
                          ? t('orderDetail.cancelDialog.cancelling')
                          : t('orderDetail.submitting')}
                      </>
                    ) : order.status === 'pending' && order.paymentStatus === 'unpaid' ? (
                      t('orderDetail.cancelDialog.yesCancel')
                    ) : (
                      t('orderDetail.cancelDialog.yesRequest')
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCancelConfirm(false)}
                    disabled={isCancelling}
                    className="ui-btn px-4 py-2 max-md:min-h-control bg-surface-elevated hover:bg-surface-secondary text-foreground-secondary rounded-lg font-medium text-sm border border-border-secondary transition-colors"
                  >
                    {t('orderDetail.cancelDialog.keep')}
                  </button>
                </div>
              </div>
            )}

            {/* Payment near the top, so an unpaid order shows its Pay button first */}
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
                  <p className="text-green-800 dark:text-green-300 text-sm font-medium">{t('orderDetail.payment.received')}</p>
                </div>
              </div>
            )}

            {(order.paymentMode === 'bank_transfer' || (offerBank && order.paymentStatus === 'pending')) && order.paymentStatus !== 'paid' && <BankTransferCard orderId={order.id} href={`/pay/bank/${order.id}`} />}
            {order.paymentMode === 'manual_method' && order.paymentStatus !== 'paid' && order.status !== 'cancel_requested' && <ManualPayCard orderId={order.id} href={`/pay/manual/${order.id}`} />}

            {order.upiConfirmation && order.status !== 'cancelled' && order.status !== 'cancel_requested' && (
              <div className="bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
                <div className="flex gap-3">
                  <svg className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <div className="text-sm text-amber-900 dark:text-amber-200">
                    <p className="font-semibold">{t('orderDetail.payment.upiSubmitted')}</p>
                    <p className="mt-1">
                      {order.upiConfirmation.utr ? (
                        <>
                          {order.upiConfirmation.submittedAt
                            ? t.rich('orderDetail.payment.utrSent', {
                                utr: order.upiConfirmation.utr,
                                time: f.date(order.upiConfirmation.submittedAt, {
                                  day: 'numeric',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                }),
                                ref: utrRef,
                              })
                            : t.rich('orderDetail.payment.utr', { utr: order.upiConfirmation.utr, ref: utrRef })}{' '}
                        </>
                      ) : null}
                      {t('orderDetail.payment.upiMatching')}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {order.paymentStatus === 'unpaid' &&
              !order.upiConfirmation &&
              order.paymentMode !== 'cod' &&
              canPayOnline &&
              order.status !== 'cancelled' &&
              order.status !== 'cancel_requested' && (
                <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
                      <div>
                        <p className="text-blue-800 dark:text-blue-300 text-sm">{t('orderDetail.payment.pending')}</p>
                        {timeLeft !== null && timeLeft > 0 && (
                          <p className="text-blue-900 dark:text-blue-200 text-sm font-bold mt-2">
                            {t('orderDetail.payment.timeLeft', {
                              time: `${Math.floor(timeLeft / 60000)}:${String(Math.floor((timeLeft % 60000) / 1000)).padStart(2, '0')}`,
                            })}
                          </p>
                        )}
                        {isAutoCancelling && (
                          <p className="text-blue-800 dark:text-blue-300 text-sm mt-2">
                            {t('orderDetail.payment.expired')}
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
                        className="ui-btn flex-shrink-0 w-full sm:w-auto min-h-control md:min-h-0 justify-center px-4 py-2 bg-accent-500 hover:bg-accent-600 text-white rounded-lg font-semibold text-sm transition-colors disabled:bg-accent-300 disabled:cursor-not-allowed flex items-center"
                      >
                        {isPayingNow ? (
                          <>
                            <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full me-2"></div>
                            {t('orderDetail.payment.processing')}
                          </>
                        ) : (
                          t('orderDetail.payment.pay', { amount: rupees(order.totalAmount) })
                        )}
                      </button>
                    )}
                  </div>
                </div>
              )}

            {order.paymentStatus === 'unpaid' &&
              !order.upiConfirmation &&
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
                      {t('orderDetail.payment.teamContact')}
                      {storeIdentity.email ? ` ${t('orderDetail.payment.queriesEmail', { email: storeIdentity.email })}` : null}
                    </p>
                  </div>
                </div>
              )}

            {order.paymentStatus === 'failed' &&
              canPayOnline &&
              order.status !== 'cancelled' &&
              order.status !== 'cancel_requested' && (
                <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
                      <div>
                        <p className="text-red-800 dark:text-red-300 text-sm">{t('orderDetail.payment.failed')}</p>
                        {timeLeft !== null && timeLeft > 0 && (
                          <p className="text-red-900 dark:text-red-200 text-sm font-bold mt-2">
                            {t('orderDetail.payment.timeLeft', {
                              time: `${Math.floor(timeLeft / 60000)}:${String(Math.floor((timeLeft % 60000) / 1000)).padStart(2, '0')}`,
                            })}
                          </p>
                        )}
                        {isAutoCancelling && (
                          <p className="text-red-800 dark:text-red-300 text-sm mt-2">
                            {t('orderDetail.payment.expired')}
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
                        className="ui-btn flex-shrink-0 w-full sm:w-auto min-h-control md:min-h-0 justify-center px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-semibold text-sm transition-colors disabled:bg-red-300 disabled:cursor-not-allowed flex items-center"
                      >
                        {isPayingNow ? (
                          <>
                            <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full me-2"></div>
                            {t('orderDetail.payment.processing')}
                          </>
                        ) : (
                          t('orderDetail.payment.retry')
                        )}
                      </button>
                    )}
                  </div>
                </div>
              )}

            {/* Cancel Requested Banner */}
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
                  <p className="text-orange-800 dark:text-orange-300 text-sm">{t('orderDetail.cancelPending')}</p>
                </div>
              </div>
            )}

            {/* Pending variant-change request — awaiting this customer's approval */}
            {order.pendingAdjustment && (() => {
              const a = order.pendingAdjustment
              const amt = f.money(Math.abs(Number(a.net_diff)))
              const qty = (q: number, u: string | null) => `${q}${u ? ` ${u}` : ''}`
              return (
                <div className="bg-orange-50 dark:bg-orange-900/30 border border-orange-200 dark:border-orange-800 rounded-lg p-4">
                  <h3 className="ui-heading font-semibold text-foreground">
                    {a.status === 'awaiting_payment' ? t('orderDetail.adjustment.awaitingPayment') : t('orderDetail.adjustment.needsApproval')}
                  </h3>
                  <ul className="mt-2 space-y-1 text-sm text-foreground-secondary">
                    {(a.lines || []).map((l, i) => (
                      <li key={i}>
                        {l.action === 'remove' ? (
                          t.rich('orderDetail.adjustment.removeLine', { name: l.old.name, quantity: qty(l.old.quantity, l.old.unit), s: struck })
                        ) : l.action === 'quantity' ? (
                          <>{l.old.name}: {qty(l.old.quantity, l.old.unit)} → <strong>{qty(l.new!.quantity, l.new!.unit)}</strong></>
                        ) : (
                          <><span className="line-through">{l.old.name}</span> → <strong>{l.new!.productName}</strong> ({qty(l.new!.quantity, l.new!.unit)})</>
                        )}
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm mt-2">
                    {a.settlement_type === 'refund' ? t.rich('orderDetail.settlement.refund', { amount: amt, b: bold })
                      : a.settlement_type === 'collect' ? t.rich('orderDetail.settlement.collect', { amount: amt, b: bold })
                      : a.settlement_type === 'cod_adjust' ? t.rich('orderDetail.settlement.codTotal', { amount: f.money(Number(a.new_total)), b: bold })
                      : a.unpaid && Number(a.old_total) !== Number(a.new_total)
                        ? t.rich('orderDetail.settlement.unpaidPays', { amount: f.money(Number(a.new_total)), before: f.money(Number(a.old_total)), b: bold })
                        : t('orderDetail.settlement.nonePay')}
                  </p>
                  {a.settlement_type === 'collect' && upiEnabled && (
                    <div className="mt-3 max-w-md">
                      <PaymentSections compact upi razorpay={isRazorpayEnabled} value={payChoice} onChange={setPayPick} />
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button onClick={() => handleConfirmAdjustment(a.id)} disabled={vcrBusy}
                      className="ui-btn px-4 py-2 max-md:min-h-control text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg disabled:opacity-50">
                      {vcrBusy ? t('orderDetail.processingShort') : a.settlement_type === 'collect' ? t('orderDetail.adjustment.confirmAndPay', { amount: amt }) : t('orderDetail.adjustment.confirm')}
                    </button>
                    <button onClick={() => handleRejectAdjustment(a.id)} disabled={vcrBusy}
                      className="px-4 py-2 max-md:min-h-control text-sm text-foreground-muted hover:text-foreground disabled:opacity-50">
                      {t('orderDetail.decline')}
                    </button>
                  </div>
                </div>
              )
            })()}

            {order.pendingVariantChange && order.pendingVariantChange.status === 'pending_customer' && (
              <div className="bg-orange-50 dark:bg-orange-900/30 border border-orange-200 dark:border-orange-800 rounded-lg p-4">
                <div className="flex items-start gap-3">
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
                      d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
                    />
                  </svg>
                  <div className="flex-1 min-w-0">
                    <h3 className="ui-heading font-semibold text-foreground">{t('orderDetail.variantChange.title')}</h3>
                    <p className="text-sm text-foreground-secondary mt-1">
                      {t.rich('orderDetail.variantChange.proposal', {
                        product: order.pendingVariantChange.productName,
                        from: order.pendingVariantChange.oldVariantName || '—',
                        to: order.pendingVariantChange.newVariantName || '—',
                        b: bold,
                        s: struck,
                      })}
                    </p>
                    <p className="text-sm mt-1">
                      {order.pendingVariantChange.settlementType === 'refund'
                        ? t.rich('orderDetail.settlement.refund', {
                            amount: f.money(Math.abs(order.pendingVariantChange.priceDiff)),
                            b: bold,
                          })
                        : order.pendingVariantChange.settlementType === 'collect'
                          ? t.rich('orderDetail.settlement.collect', {
                              amount: f.money(Math.abs(order.pendingVariantChange.priceDiff)),
                              b: bold,
                            })
                          : order.pendingVariantChange.settlementType === 'cod_adjust'
                            ? t('orderDetail.variantChange.codAdjust')
                            : t('orderDetail.variantChange.noChange')}
                    </p>
                    {order.pendingVariantChange.settlementType === 'collect' && upiEnabled && (
                      <div className="mt-3 max-w-md">
                        <PaymentSections compact upi razorpay={isRazorpayEnabled} value={payChoice} onChange={setPayPick} />
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 mt-3">
                      <button
                        onClick={handleConfirmVariantChange}
                        disabled={vcrBusy}
                        className="ui-btn px-4 py-2 max-md:min-h-control text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg disabled:opacity-50"
                      >
                        {vcrBusy
                          ? t('orderDetail.processingShort')
                          : order.pendingVariantChange.settlementType === 'collect'
                            ? t('orderDetail.variantChange.confirmAndPay')
                            : t('orderDetail.variantChange.confirm')}
                      </button>
                      <button
                        onClick={handleRejectVariantChange}
                        disabled={vcrBusy}
                        className="px-4 py-2 max-md:min-h-control text-sm text-foreground-muted hover:text-foreground disabled:opacity-50"
                      >
                        {t('orderDetail.decline')}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Return Status Banners */}
            {order.status === 'return_requested' && (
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
                  <p className="text-orange-800 dark:text-orange-300 text-sm">{t('orderDetail.returnStatus.requested')}</p>
                </div>
              </div>
            )}

            {order.status === 'return_approved' && (
              <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                <p className="text-blue-800 dark:text-blue-300 text-sm font-medium">{t('orderDetail.returnStatus.approvedTitle')}</p>
                <p className="text-blue-700 dark:text-blue-300 text-sm mt-1">{t('orderDetail.returnStatus.approvedBody')}</p>
              </div>
            )}

            {order.status === 'return_received' && (
              <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                <p className="text-blue-800 dark:text-blue-300 text-sm">
                  {returnRequest?.type === 'replacement'
                    ? t('orderDetail.returnStatus.receivedReplacement')
                    : t('orderDetail.returnStatus.receivedRefund')}
                </p>
              </div>
            )}

            {order.status === 'return_rejected' && (
              <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg p-4">
                <p className="text-red-800 dark:text-red-300 text-sm font-medium">{t('orderDetail.returnStatus.rejected')}</p>
                {returnRequest?.admin_notes && (
                  <p className="text-red-700 dark:text-red-300 text-sm mt-1">{returnRequest.admin_notes}</p>
                )}
              </div>
            )}

            {order.status === 'returned' && (
              <div className="bg-purple-50 dark:bg-purple-900/30 border border-purple-200 dark:border-purple-800 rounded-lg p-4">
                <p className="text-purple-800 dark:text-purple-300 text-sm font-medium">{t('orderDetail.returnStatus.resolved')}</p>
                {returnRequest?.type === 'replacement' && returnRequest.replacement_order_id ? (
                  <p className="text-purple-700 dark:text-purple-300 text-sm mt-1">
                    {t.rich('orderDetail.returnStatus.replacementCreated', {
                      number: returnRequest.replacement_order_number || returnRequest.replacement_order_id.slice(0, 8),
                      link: chunks => (
                        <a
                          href={localize(`/account/orders/${returnRequest.replacement_order_id}`)}
                          className="underline font-medium"
                        >
                          {chunks}
                        </a>
                      ),
                    })}
                  </p>
                ) : nothingPaid ? (
                  <p className="text-purple-700 dark:text-purple-300 text-sm mt-1">{t('orderDetail.returnStatus.nothingOwed')}</p>
                ) : refundBreakdown && refundBreakdown.netRefund <= 0 && refundBreakdown.charge > 0 ? (
                  <p className="text-purple-700 dark:text-purple-300 text-sm mt-1">
                    {t('orderDetail.returnStatus.noRefund', {
                      charge: rupees(refundBreakdown.charge),
                      gross: rupees(refundBreakdown.grossRefund),
                    })}
                  </p>
                ) : refundSent === false ? (
                  <p className="text-purple-700 dark:text-purple-300 text-sm mt-1">
                    {!refundBreakdown
                      ? t('orderDetail.returnStatus.owedLater')
                      : refundBreakdown.charge > 0
                        ? t('orderDetail.returnStatus.owedLess', {
                            net: rupees(refundBreakdown.netRefund),
                            gross: rupees(refundBreakdown.grossRefund),
                            charge: rupees(refundBreakdown.charge),
                          })
                        : t('orderDetail.returnStatus.owed', { amount: rupees(refundBreakdown.netRefund) })}
                  </p>
                ) : refundBreakdown && refundBreakdown.charge > 0 ? (
                  <p className="text-purple-700 dark:text-purple-300 text-sm mt-1">
                    {t('orderDetail.returnStatus.netRefund', {
                      net: rupees(refundBreakdown.netRefund),
                      gross: rupees(refundBreakdown.grossRefund),
                      charge: rupees(refundBreakdown.charge),
                    })}
                  </p>
                ) : (
                  <p className="text-purple-700 dark:text-purple-300 text-sm mt-1">{t('orderDetail.returnStatus.refunded')}</p>
                )}
              </div>
            )}

            {/* Returned Items Summary — shown whenever a return request exists */}
            {returnRequest &&
              returnRequest.items &&
              returnRequest.items.length > 0 &&
              RETURN_STATUSES.includes(order.status) && (
                <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
                  <h3 className="ui-heading text-base font-semibold text-foreground mb-3">
                    {returnRequest.type === 'replacement'
                      ? t('orderDetail.returnedItems.replacementTitle')
                      : t('orderDetail.returnedItems.returnTitle')}
                    <span className="ms-2 text-sm font-normal text-foreground-secondary">
                      {returnRequest.type !== 'refund'
                        ? t('orderDetail.returnedItems.valueTotal', { amount: returnedTotal })
                        : refundBreakdown && refundBreakdown.charge > 0
                          ? t('orderDetail.returnedItems.refundLessCharge', {
                              gross: rupees(refundBreakdown.grossRefund),
                              charge: rupees(refundBreakdown.charge),
                              net: rupees(refundBreakdown.netRefund),
                            })
                          : t('orderDetail.returnedItems.refundTotal', { amount: refundTotal != null ? rupees(refundTotal) : returnedTotal })}
                    </span>
                  </h3>
                  <div className="divide-y divide-border-default border border-border-default rounded-lg overflow-hidden">
                    {returnRequest.items.map((item, idx) => (
                      <div
                        key={item.id ?? idx}
                        className="flex items-center justify-between px-3 py-2.5 bg-surface text-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-foreground truncate">{item.product_name}</p>
                          {item.variant_name && (
                            <p className="text-xs text-foreground-secondary"><bdi>{item.variant_name}</bdi></p>
                          )}
                        </div>
                        <div className="text-end flex-shrink-0 ms-4">
                          <p className="text-xs text-foreground-secondary">
                            {t('orderDetail.returnedItems.line', {
                              quantity: fmtQty(item.quantity),
                              price: rupees(parseFloat(String(item.unit_price))),
                            })}
                          </p>
                          <p className="font-medium text-foreground">{rupees(parseFloat(String(item.refund_amount)))}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {/* Return Request Form */}
            {showReturnForm && (
              <div className="bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg p-4 sm:p-6">
                <h3 className="ui-heading text-lg font-bold text-orange-900 dark:text-orange-300 mb-4">
                  {returnHeading}
                </h3>
                {returnError && (
                  <div className="mb-3 p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg text-red-800 dark:text-red-300 text-sm">
                    {returnError}
                  </div>
                )}
                <div className="space-y-4">
                  {canRefund && canReplace && (
                    <div>
                      <p className="text-sm font-medium text-foreground-secondary mb-2">{t('orderDetail.returnForm.question')}</p>
                      <div className="flex flex-wrap gap-x-5">
                        {(['refund', 'replacement'] as const)
                          .filter(kind => (kind === 'refund' ? canRefund : canReplace))
                          .map(kind => (
                            <label key={kind} className="flex min-h-11 items-center gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name="returnType"
                                value={kind}
                                checked={returnType === kind}
                                onChange={() => {
                                  setReturnType(kind)
                                  setReturnReason(r => (kind === 'refund' ? (withdrawalUntil && !r ? WITHDRAWAL : r) : r === WITHDRAWAL ? '' : r))
                                  setReturnSelectedItems({})
                                  setReturnQuantities({})
                                }}
                                className="accent-accent-500"
                              />
                              <span className="text-sm text-foreground capitalize">
                                {kind === 'refund' ? t('orderDetail.returnForm.refund') : t('orderDetail.returnForm.replacement')}
                              </span>
                            </label>
                          ))}
                      </div>
                    </div>
                  )}
                  <div>
                    <p className="text-sm font-medium text-foreground-secondary mb-2">
                      {t('orderDetail.returnForm.selectItems')} <span className="text-red-600 dark:text-red-400">*</span>
                    </p>
                    <div className="space-y-2">
                      {order.items.map(item => {
                        const deliveryDate = order.deliveredAt || order.updatedAt
                        const ts = deliveryDate ? new Date(deliveryDate).getTime() : 0
                        const eligible =
                          returnType === 'refund'
                            ? item.returnAllowed && Date.now() <= ts + item.returnWindowDays * 24 * 60 * 60 * 1000
                            : item.replacementAllowed &&
                              Date.now() <= ts + item.replacementWindowDays * 24 * 60 * 60 * 1000
                        if (!eligible) return null
                        const checked = !!returnSelectedItems[item.id]
                        const thumb =
                          item.products?.product_images?.find(img => img.is_primary)?.thumbnail_url ||
                          item.products?.product_images?.[0]?.thumbnail_url
                        const whole = Number(item.quantity)
                        const chosen = returnQuantities[item.id] ?? whole
                        // Pieces can go back in part; a weighed or measured line goes back whole.
                        const partial = Number.isInteger(whole) && whole > 1
                        const setChosen = (n: number) => setReturnQuantities(prev => ({ ...prev, [item.id]: Math.min(whole, Math.max(1, n)) }))
                        const lineSum =
                          returnType === 'refund' && returnableLines?.[item.id] != null ? lineRefund(returnableLines[item.id], whole, chosen) : null
                        return (
                          <div
                            key={item.id}
                            className={`rounded-lg border transition-colors ${
                              checked
                                ? 'border-accent-500 bg-accent-50 dark:bg-accent-900/20'
                                : 'border-border-secondary bg-surface hover:border-accent-400'
                            }`}
                          >
                          <label className="flex items-center gap-3 p-3 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={e => setReturnSelectedItems(prev => ({ ...prev, [item.id]: e.target.checked }))}
                              className="accent-accent-500 w-4 h-4 flex-shrink-0"
                            />
                            {thumb && (
                              <img src={thumb} alt="" className="w-10 h-10 object-cover rounded-md flex-shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-foreground truncate">{item.productName}</p>
                              {item.variantName && (
                                <p className="text-xs text-foreground-secondary">
                                  <bdi>{[item.variantName, item.subVariantName].filter(Boolean).join(' / ')}</bdi>
                                </p>
                              )}
                              <p className="text-xs text-foreground-muted">
                                {t('orderDetail.returnForm.itemLine', {
                                  quantity: fmtQty(item.quantity),
                                  price: region?.isIndia === false ? f.money(item.unitPrice) : f.money(item.unitPrice, { fractionDigits: 0 }),
                                })}
                              </p>
                            </div>
                            {checked && lineSum != null && <span className="shrink-0 text-sm font-medium text-foreground">{rupees(lineSum)}</span>}
                          </label>
                          {checked && partial && (
                            <div role="group" aria-label={item.productName} className="flex items-center gap-2 pe-3 ps-10 pb-3">
                              <button type="button" aria-label={tq('decrease')} disabled={chosen <= 1} onClick={() => setChosen(chosen - 1)} className={stepButton}>
                                <Minus className="w-4 h-4" aria-hidden />
                              </button>
                              <span aria-live="polite" className="min-w-8 text-center text-sm font-medium tabular-nums text-foreground">
                                {fmtQty(chosen)}
                              </span>
                              <button type="button" aria-label={tq('increase')} disabled={chosen >= whole} onClick={() => setChosen(chosen + 1)} className={stepButton}>
                                <Plus className="w-4 h-4" aria-hidden />
                              </button>
                            </div>
                          )}
                          </div>
                        )
                      })}
                    </div>
                    {formRefund && (
                      <p className="mt-3 text-sm font-medium text-foreground">
                        {formRefund.charge > 0
                          ? t('orderDetail.returnForm.refundLessCharge', {
                              gross: rupees(formRefund.gross),
                              charge: rupees(formRefund.charge),
                              net: rupees(formRefund.net),
                            })
                          : t('orderDetail.returnForm.refundTotal', { amount: rupees(formRefund.net) })}
                      </p>
                    )}
                    {wholeBack && <p className="mt-1 text-sm text-foreground-secondary">{t('orderDetail.returnForm.wholeWithdrawal')}</p>}
                  </div>
                  <div>
                    <label htmlFor="return-reason" className="block text-sm font-medium text-foreground-secondary mb-1">
                      {t('orderDetail.returnForm.reason')}
                    </label>
                    <CustomSelect
                      id="return-reason"
                      value={returnReason}
                      placeholder={t('orderDetail.returnForm.reasonPlaceholder')}
                      options={[
                        ...(withdrawing ? [{ value: WITHDRAWAL, label: t('orderDetail.returnForm.reasons.withdrawal') }] : []),
                        { value: 'defective', label: t('orderDetail.returnForm.reasons.defective') },
                        { value: 'wrong_item', label: t('orderDetail.returnForm.reasons.wrongItem') },
                        { value: 'not_as_described', label: t('orderDetail.returnForm.reasons.notAsDescribed') },
                        { value: 'damaged', label: t('orderDetail.returnForm.reasons.damaged') },
                        { value: 'other', label: t('orderDetail.returnForm.reasons.other') },
                      ]}
                      onChange={val => setReturnReason(val)}
                    />
                    {withdrawing && (
                      <p className="mt-1 text-xs text-foreground-muted">
                        {t.rich('orderDetail.returnForm.withdrawalNote', {
                          link: chunks => (
                            <LocaleLink href="/withdrawal" className="underline font-medium">
                              {chunks}
                            </LocaleLink>
                          ),
                        })}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="return-description" className="block text-sm font-medium text-foreground-secondary mb-1">
                      {t('orderDetail.returnForm.description')}{' '}
                      <span className="text-foreground-muted">{t('orderDetail.returnForm.optional')}</span>
                    </label>
                    <textarea
                      id="return-description"
                      value={returnDescription}
                      onChange={e => setReturnDescription(e.target.value)}
                      rows={3}
                      maxLength={500}
                      placeholder={t('orderDetail.returnForm.descriptionPlaceholder')}
                      className="ui-input w-full px-3 py-2 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm resize-none"
                    />
                    <p className="text-xs text-foreground-muted mt-1">{returnDescription.length}/500</p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-foreground-secondary mb-1">
                      {t('orderDetail.returnForm.photos')}{' '}
                      {withdrawalAsked ? (
                        <span className="text-foreground-muted">{t('orderDetail.returnForm.optional')}</span>
                      ) : (
                        <>
                          <span className="text-red-600 dark:text-red-400">*</span> <span className="text-foreground-muted">{t('orderDetail.returnForm.photosHint')}</span>
                        </>
                      )}
                    </label>
                    <div className="flex gap-2 flex-wrap">
                      {returnImagePreviews.map((src, i) => (
                        <div
                          key={i}
                          className="relative w-20 h-20 rounded-lg overflow-hidden border border-border-secondary"
                        >
                          <img src={src} alt="" className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => handleReturnImageRemove(i)}
                            aria-label={t('orderDetail.returnForm.removePhoto')}
                            title={t('orderDetail.returnForm.removePhoto')}
                            className="hit-44 absolute top-0.5 end-0.5 w-6 h-6 bg-black/60 rounded-full flex items-center justify-center text-white"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden />
                          </button>
                        </div>
                      ))}
                      {returnImages.length < 3 && (
                        <label className="w-20 h-20 flex flex-col items-center justify-center border-2 border-dashed border-border-secondary rounded-lg cursor-pointer hover:border-accent-400 transition-colors text-foreground-muted hover:text-accent-500">
                          <svg
                            className="w-6 h-6 mb-1"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={1.5}
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                          </svg>
                          <span className="text-xs">{t('orderDetail.returnForm.add')}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={handleReturnImageAdd}
                          />
                        </label>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={handleSubmitReturn}
                      disabled={isSubmittingReturn || photoMissing}
                      className="ui-btn flex-1 px-4 py-2.5 max-md:min-h-control bg-accent-500 hover:bg-accent-600 text-white rounded-lg font-semibold text-sm transition-colors disabled:bg-accent-300 disabled:cursor-not-allowed flex items-center justify-center"
                    >
                      {isSubmittingReturn ? (
                        <>
                          <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full me-2"></div>
                          {isUploadingImages ? t('orderDetail.returnForm.uploading') : t('orderDetail.submitting')}
                        </>
                      ) : photoMissing ? (
                        t('orderDetail.returnForm.photoMissing')
                      ) : (
                        t('orderDetail.returnForm.submit')
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowReturnForm(false)
                        setReturnError('')
                        setReturnImages([])
                        setReturnImagePreviews([])
                        setReturnSelectedItems({})
                        setReturnQuantities({})
                      }}
                      disabled={isSubmittingReturn}
                      className="ui-btn px-4 py-2.5 max-md:min-h-control bg-surface-elevated hover:bg-surface-secondary text-foreground-secondary rounded-lg font-medium text-sm border border-border-secondary transition-colors"
                    >
                      {t('orderDetail.returnForm.cancel')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Estimated Delivery */}
            {!['cancelled', 'returned'].includes(order.status) &&
              !order.isAllDigital &&
              (() => {
                const edd = resolveOrderEdd(order, locale)
                if (!edd) return null
                const { label, sub, color } = getEddDisplay(order, edd, t, locale, zone)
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
                    <div>
                      <p className={`text-sm font-semibold ${color}`}>{label}</p>
                      <p className="text-xs text-foreground-muted">{sub}</p>
                      {order.status !== 'delivered' && !RETURN_STATUSES.includes(order.status) && (
                        <DeliveryPromise speed={order.deliverySpeed} promiseAt={order.deliveryPromiseAt} className="text-xs font-medium text-accent-600 dark:text-accent-400 mt-0.5" />
                      )}
                    </div>
                  </div>
                )
              })()}

            {/* Tracking */}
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
                  <h3 className="ui-heading text-base font-semibold text-foreground">{t('orderDetail.shipmentTracking')}</h3>
                </div>
                <div className="p-4 sm:p-6">
                  <DelhiveryTracking
                    orderId={order.id}
                    apiBase="/api/orders"
                    promise={order.deliveryPromiseAt && order.deliverySpeed !== 'standard' ? { speed: order.deliverySpeed, at: order.deliveryPromiseAt } : null}
                  />
                </div>
              </div>
            )}

            {/* Return Shipment Tracking */}
            {RETURN_STATUSES.includes(order.status) && returnRequest?.rvp_awb_number && (
              <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default">
                <div className="px-4 sm:px-6 py-4 border-b border-border-default flex items-center gap-2">
                  <svg className="w-5 h-5 text-accent-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
                    />
                  </svg>
                  <h3 className="ui-heading text-base font-semibold text-foreground">{t('orderDetail.returnTracking')}</h3>
                </div>
                <div className="p-4 sm:p-6">
                  <DelhiveryTracking orderId={order.id} apiBase="/api/orders" trackPath="track-rvp" />
                </div>
              </div>
            )}

            {/* Order Items */}
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
              <h3 className="ui-heading text-lg font-bold text-foreground mb-4">
                {t('orderDetail.items.title', { count: order.items.length })}
              </h3>

              <div className="space-y-4">
                {order.items.map(item => {
                  const primaryImage =
                    item.products?.product_images?.find(img => img.is_primary) || item.products?.product_images?.[0]

                  return (
                    <div key={item.id} className="flex gap-4 pb-4 border-b border-border-default last:border-b-0">
                      <div className="relative w-20 h-20 flex-shrink-0 bg-surface-elevated rounded-lg overflow-hidden border border-border-default">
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
                          <LocaleLink
                            href={`/products/${item.products.slug}`}
                            className="font-medium text-foreground hover:text-accent-600 dark:hover:text-accent-400 block"
                          >
                            {item.productName}
                          </LocaleLink>
                        ) : (
                          <p className="font-medium text-foreground">{item.productName}</p>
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
                        <AddonLineList addons={addonRows(item.addons)} />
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
                                {t('orderDetail.items.accessGranted')}
                                {item.vaultUrl && (
                                  <>
                                    {' · '}
                                    <a
                                      href={item.vaultUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="underline hover:text-green-800 dark:hover:text-green-300"
                                    >
                                      {t('orderDetail.items.openInVault')}
                                    </a>
                                  </>
                                )}
                              </span>
                            ) : item.accessRevoked ? (
                              <span className="text-red-600 dark:text-red-400 font-medium">{t('orderDetail.items.accessRevoked')}</span>
                            ) : (
                              <span className="text-foreground-muted">{t('orderDetail.items.digitalPending')}</span>
                            )}
                          </p>
                        )}
                        {(() => {
                          const isFractional =
                            (item.buyMode && item.buyMode !== 'unit') || (item.buyUnit && item.buyUnit !== 'unit')
                          const unitLabel =
                            item.buyUnit && item.buyUnit !== 'unit'
                              ? item.buyUnit
                              : item.buyMode && item.buyMode !== 'unit'
                                ? item.buyMode
                                : null
                          const qtyDisplay = isFractional
                            ? Number(Number(item.quantity).toFixed(6)).toString()
                            : String(Math.round(Number(item.quantity)))
                          return (
                            <>
                              <p className="text-sm text-foreground-secondary mt-1">
                                {t('orderDetail.items.quantity', { quantity: qtyDisplay })}
                                {unitLabel ? (
                                  <>
                                    {' '}
                                    <UnitLabel label={unitLabel} />
                                  </>
                                ) : (
                                  ''
                                )}
                              </p>
                              <p className="text-sm font-semibold text-foreground mt-1">
                                {f.money(item.unitPrice)}
                                {unitLabel ? (
                                  <>
                                    {' '}
                                    / <UnitLabel label={unitLabel} />
                                  </>
                                ) : (
                                  ''
                                )}{' '}
                                x {qtyDisplay}
                                {unitLabel ? (
                                  <>
                                    {' '}
                                    <UnitLabel label={unitLabel} />
                                  </>
                                ) : (
                                  ''
                                )}{' '}
                                = {f.money(item.totalPrice)}
                              </p>
                            </>
                          )
                        })()}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Total */}
              <div className="mt-6 pt-4 border-t-2 border-border-default space-y-2">
                <div className="flex justify-between text-sm text-foreground-secondary">
                  <span>{t('orderDetail.totals.subtotal')}</span>
                  <span>{f.money(order.subtotal)}</span>
                </div>
                {order.taxAmount > 0 && !order.taxLines && (
                  <div className="flex justify-between text-sm text-foreground-muted">
                    <span>{t(region?.isIndia === false ? 'orderDetail.totals.inclTax' : 'orderDetail.totals.inclGst')}</span>
                    <span>{f.money(order.taxAmount)}</span>
                  </div>
                )}
                {order.discountAmount > 0 && (
                  <div className="flex justify-between text-sm text-green-600 dark:text-green-400 font-medium">
                    <span>{t('orderDetail.totals.discount')}</span>
                    <span>−{f.money(order.discountAmount)}</span>
                  </div>
                )}
                {order.shippingAmount > 0 && (
                  <div className="flex justify-between text-sm text-foreground-secondary">
                    <span>{t('orderDetail.totals.delivery')}</span>
                    <span>{f.money(order.shippingAmount)}</span>
                  </div>
                )}
                {(order.codFeeAmount ?? 0) > 0 && (
                  <div className="flex justify-between text-sm text-foreground-secondary">
                    <span>{t('orderDetail.totals.codFee')}</span>
                    <span>{f.money(order.codFeeAmount ?? 0)}</span>
                  </div>
                )}
                {(order.addonsAmount ?? 0) > 0 && (
                  <div className="flex justify-between text-sm text-foreground-secondary">
                    <span>{tAddons('summary')}</span>
                    <span>{f.money(order.addonsAmount ?? 0)}</span>
                  </div>
                )}
                <div className="space-y-2 text-sm empty:hidden">
                  <TaxRows tax={orderTax(order.taxLines, order.pricesIncludeTax)} place="above" />
                </div>
                <div className="flex justify-between items-center pt-2">
                  <span className="text-lg font-bold text-foreground">{t('orderDetail.totals.total')}</span>
                  <span className="text-2xl font-bold text-primary-600 dark:text-primary-400">
                    {f.money(order.totalAmount)}
                  </span>
                </div>
                <TaxRows tax={orderTax(order.taxLines, order.pricesIncludeTax)} place="below" />
                {order.taxAmount > 0 && !order.taxLines && <p className="text-xs text-foreground-muted">{t('orderDetail.totals.allTaxes')}</p>}
              </div>
            </div>

            {/* Rate Your Order */}
            {(order.status === 'delivered' || order.status === 'granted') && (
              <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <h3 className="ui-heading text-base font-bold text-foreground">{t('orderDetail.rate.title')}</h3>
                    <p className="text-sm text-foreground-muted mt-0.5">
                      {order.items.every(item => reviewMap[item.productId])
                        ? t('orderDetail.rate.allReviewed')
                        : t('orderDetail.rate.share')}
                    </p>
                  </div>
                  <button
                    onClick={() => setShowReviewModal(true)}
                    className="ui-btn flex-shrink-0 px-4 py-2 max-md:min-h-control rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold transition-colors"
                  >
                    {order.items.every(item => reviewMap[item.productId]) ? t('orderDetail.rate.edit') : t('orderDetail.rate.write')}
                  </button>
                </div>
                {order.items.some(item => reviewMap[item.productId]) && (
                  <div className="mt-4 pt-4 border-t border-border-default flex flex-wrap gap-3">
                    {order.items
                      .filter(item => reviewMap[item.productId])
                      .map(item => {
                        const r = reviewMap[item.productId]
                        return (
                          <div
                            key={item.productId}
                            className="flex items-center gap-2 text-xs text-foreground-secondary"
                          >
                            <span className="text-yellow-400 text-sm">
                              {'★'.repeat(r.rating)}
                              <span className="text-foreground-muted opacity-40">{'★'.repeat(5 - r.rating)}</span>
                            </span>
                            <span className="font-medium text-foreground truncate max-w-[140px]">
                              {item.productName}
                            </span>
                          </div>
                        )
                      })}
                  </div>
                )}
              </div>
            )}

            {Array.isArray((order as any).sharedNotes) && (order as any).sharedNotes.length > 0 && (
              <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
                <h3 className="ui-heading text-lg font-bold text-foreground mb-1">{t('orderDetail.sharedNotes.title')}</h3>
                <p className="text-xs text-foreground-muted mb-4">{t('orderDetail.sharedNotes.body')}</p>
                <div className="space-y-4">
                  {(order as any).sharedNotes.map((n: any) => (
                    <div key={n.id} className="border border-border-default rounded-lg p-4">
                      {n.title && <p className="font-semibold text-foreground">{n.title}</p>}
                      {n.body && <p className="text-sm text-foreground-secondary whitespace-pre-wrap mt-1">{n.body}</p>}
                      {n.attachments?.some((a: any) => a.kind === 'image') && (
                        <div className="flex flex-wrap gap-2 mt-3">
                          {n.attachments
                            .filter((a: any) => a.kind === 'image')
                            .map((a: any) => (
                              <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer">
                                <img
                                  src={a.thumbnailUrl || a.url}
                                  alt=""
                                  className="w-24 h-24 object-cover rounded-lg border border-border-default"
                                />
                              </a>
                            ))}
                        </div>
                      )}
                      {n.attachments
                        ?.filter((a: any) => a.kind === 'audio')
                        .map((a: any) => (
                          <audio key={a.id} controls preload="none" src={a.url} className="mt-3 w-full" />
                        ))}
                      <p className="text-[11px] text-foreground-muted mt-2">
                        {f.date(n.createdAt, {
                          year: 'numeric',
                          month: 'numeric',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Shipping Address */}
            {order.shippingAddress && (
              <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
                <h3 className="ui-heading text-lg font-bold text-foreground mb-4">
                  {order.isAllDigital ? t('orderDetail.address.billing') : t('orderDetail.address.shipping')}
                </h3>
                <div className="text-foreground-secondary">
                  <p className="font-semibold">{order.shippingAddress.full_name}</p>
                  <p className="mt-2"><bdi>{order.shippingAddress.address_line1}</bdi></p>
                  {order.shippingAddress.address_line2 && <p><bdi>{order.shippingAddress.address_line2}</bdi></p>}
                  {order.shippingAddress.landmark && (
                    <p className="text-foreground-secondary text-sm">
                      {t('orderDetail.address.landmark', { landmark: order.shippingAddress.landmark })}
                    </p>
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
                    <p className="mt-2 text-foreground-secondary">{t('orderDetail.address.phone', { phone: ltrText(order.shippingAddress.phone, locale) })}</p>
                  )}
                </div>
                <OrderAddressChange
                  orderId={order.id}
                  canChange={!!order.canChangeAddress && !order.isAllDigital}
                  request={order.addressChange ?? null}
                  currentAddress={order.shippingAddress}
                  onChanged={fetchOrder}
                />
              </div>
            )}

            {/* Order Notes */}
            {order.notes && (
              <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
                <h3 className="ui-heading text-lg font-bold text-foreground mb-2">{t('orderDetail.orderNotes')}</h3>
                <p className="text-foreground-secondary">{order.notes}</p>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row gap-4">
              <LocaleLink
                href="/account/orders"
                className="ui-btn flex-1 bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-2 rounded-lg font-semibold transition-colors text-center"
              >
                {t('orderDetail.viewAllOrders')}
              </LocaleLink>
              <LocaleLink
                href="/products"
                className="ui-btn flex-1 bg-surface-elevated text-foreground-secondary px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-2 rounded-lg border-2 border-border-secondary hover:bg-surface-secondary transition-colors text-center font-semibold"
              >
                {t('orderDetail.continueShopping')}
              </LocaleLink>
            </div>
          </div>
        </div>
      </div>
      <UpiManualDialog
        manual={upi.manual}
        busy={upi.busy}
        error={upi.error}
        onConfirm={upi.confirmUtr}
        onClose={() => {
          upi.dismissManual()
          setIsPayingNow(false)
          setVcrBusy(false)
        }}
      />
      {showReviewModal && (
        <ReviewModal
          items={order.items.map(item => ({
            productId: item.productId,
            productName: item.productName,
            productImage:
              item.products?.product_images?.find(img => img.is_primary)?.thumbnail_url ||
              item.products?.product_images?.[0]?.thumbnail_url ||
              null,
          }))}
          orderId={id}
          reviewMap={reviewMap}
          onClose={() => setShowReviewModal(false)}
          onSuccess={(productId, review) => {
            setReviewMap(prev => ({ ...prev, [productId]: review }))
          }}
        />
      )}
    </>
  )
}
