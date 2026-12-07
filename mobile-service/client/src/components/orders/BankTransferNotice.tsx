import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Landmark } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { getBankTransfer } from '../../api/bankTransfer'
import { Button, Notice, Text } from '../../ui'
import { money } from '../cart/lines'

/** The order page's way to the proof screen while a bank transfer is not yet confirmed. */
export function BankTransferNotice({ orderId }: { orderId: string }) {
  const tr = useTranslations('mobile.bankTransfer')
  const router = useRouter()
  // Answers 409 for an order not paid this way: nothing is shown.
  const { data } = useQuery({ queryKey: ['bank-transfer', orderId], queryFn: () => getBankTransfer(orderId), retry: false })
  if (!data) return null
  const { proof, order } = data
  const razorpay = data.via === 'razorpay' && order.paymentStatus === 'pending' && order.status !== 'cancelled'
  const review = razorpay || proof?.status === 'pending'
  if (!review && !data.canSubmit) return null
  const rejected = proof?.status === 'rejected'
  const text = review
    ? tr(razorpay ? 'card.razorpay' : 'card.review')
    : rejected
      ? tr('card.rejected', { reason: proof?.rejectReason ?? '' })
      : tr('card.waiting', { amount: money(order.total) })
  return (
    <Notice tone={rejected ? 'danger' : 'info'} icon={Landmark}>
      <Text className={rejected ? 'text-sm leading-5 text-red-700 dark:text-red-300' : 'text-sm leading-5 text-accent-800 dark:text-accent-200'}>{text}</Text>
      <View className="mt-3">
        <Button
          label={review ? tr('card.details') : rejected ? tr('card.resend') : tr('card.send')}
          variant={review ? 'outline' : 'primary'}
          size="md"
          block={false}
          onPress={() => router.push({ pathname: '/checkout/bank-transfer', params: { orderId } })}
        />
      </View>
    </Notice>
  )
}
