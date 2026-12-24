import { useState } from 'react'
import { View } from 'react-native'
import { Image } from 'expo-image'
import { CircleAlert, CircleCheck, Info, QrCode } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { Button, Notice, Text } from '../../ui'
import { money } from '../../lib/format'
import { PaymentSections } from '../checkout/PaymentSections'
import { BankTransferNotice } from './BankTransferNotice'
import { ManualPayNotice } from './ManualPayNotice'
import type { PayMethod } from '../checkout/checkoutStore'
import type { Order } from './shared'

/** Paid, waiting for payment (with the pay-by countdown) or failed, with the pay / retry button. */
export function PaymentNotices({
  order,
  razorpay,
  upi,
  countdown,
  autoCancelling,
  paying,
  onPay,
  store,
}: {
  order: Order
  razorpay: boolean
  /** The store collects UPI itself: a UPI section above Razorpay's other methods. */
  upi: boolean
  countdown: string | null
  autoCancelling: boolean
  paying: boolean
  onPay: (method: 'upi' | 'razorpay') => void
  store: { phone?: string | null; email?: string | null }
}) {
  const tr = useTranslations('mobile.orders')
  const [method, setMethod] = useState<PayMethod>(upi ? 'upi' : 'razorpay')
  const chosen = upi && method === 'upi' ? 'upi' : 'razorpay'
  const online = razorpay || upi
  const sections = upi ? <PaymentSections compact className="mt-3" value={method} onChange={setMethod} upi={upi} razorpay={razorpay} /> : null
  const notCancelled = order.status !== 'cancelled' && order.status !== 'cancel_requested'
  if (order.paymentStatus === 'paid') {
    return (
      <Notice tone="success" icon={CircleCheck}>
        {tr('payment.received')}
      </Notice>
    )
  }
  if (!notCancelled) return null
  // A transfer to the store, or one made through Razorpay on the web and not yet arrived.
  if (order.paymentMode === 'bank_transfer' || (order.paymentMode === 'razorpay' && order.paymentStatus === 'pending')) {
    return <BankTransferNotice orderId={order.id} />
  }
  // PayPal, Wise and the like: the pay screen has the payee and takes the payment details.
  if (order.paymentMode === 'manual_method') return <ManualPayNotice orderId={order.id} />
  const expired = tr('payment.expired')
  if (order.paymentStatus !== 'paid' && order.paymentMode === 'upi_qr' && order.razorpayQrImageUrl) {
    return (
      <Notice icon={QrCode}>
        <Text className="text-sm leading-5 text-accent-800 dark:text-accent-200">
          {tr('payment.scanQr', { amount: money(order.totalAmount, 'loose') })}
        </Text>
        <View className="mt-3 self-center rounded-xl bg-white p-2">
          <Image source={{ uri: order.razorpayQrImageUrl }} style={{ width: 220, height: 220 }} contentFit="contain" accessibilityLabel={tr('payment.qrA11y')} />
        </View>
      </Notice>
    )
  }
  if (order.paymentStatus === 'unpaid' && order.paymentMode !== 'cod' && online) {
    // A business order placed for manual payment: the team follows up, or it can be paid online now.
    const manual = order.paymentMode === 'manual'
    return (
      <Notice icon={Info}>
        <Text className="text-sm leading-5 text-accent-800 dark:text-accent-200">
          {manual ? tr('payment.manualOnline') : tr('payment.pendingOnline')}
        </Text>
        {countdown && <Text className="mt-2 text-sm font-bold text-accent-900 dark:text-accent-100">{tr('payment.timeLeft', { countdown })}</Text>}
        {autoCancelling ? (
          <Text className="mt-2 text-sm text-accent-800 dark:text-accent-200">{expired}</Text>
        ) : (
          <>
            {sections}
            <View className="mt-3">
              <Button label={tr('payment.pay', { amount: money(order.totalAmount, 'loose') })} loadingLabel={tr('payment.processing')} loading={paying} size="md" block={false} onPress={() => onPay(chosen)} />
            </View>
          </>
        )}
      </Notice>
    )
  }
  if (order.paymentStatus === 'unpaid' && !online) {
    const { phone, email } = store
    return (
      <Notice icon={Info}>
        {phone && email
          ? tr('payment.contactBoth', { phone, email })
          : phone
            ? tr('payment.contactPhone', { phone })
            : email
              ? tr('payment.contactEmail', { email })
              : tr('payment.contact')}
      </Notice>
    )
  }
  if (order.paymentStatus === 'failed' && online) {
    return (
      <Notice tone="danger" icon={CircleAlert}>
        <Text className="text-sm leading-5 text-red-700 dark:text-red-300">{tr('payment.failed')}</Text>
        {countdown && <Text className="mt-2 text-sm font-bold text-red-800 dark:text-red-200">{tr('payment.timeLeft', { countdown })}</Text>}
        {autoCancelling ? (
          <Text className="mt-2 text-sm text-red-700 dark:text-red-300">{expired}</Text>
        ) : (
          <>
            {sections}
            <View className="mt-3">
              <Button label={tr('payment.retry')} loadingLabel={tr('payment.processing')} loading={paying} variant="destructive" size="md" block={false} onPress={() => onPay(chosen)} />
            </View>
          </>
        )}
      </Notice>
    )
  }
  return null
}
