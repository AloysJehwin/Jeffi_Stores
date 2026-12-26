import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Wallet } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { getManualPay } from '../../api/manualPay'
import { moneyIn } from '../../lib/format'
import { Button, Notice, Text } from '../../ui'

/** The order page's way to the pay screen while a manual method payment (PayPal, Wise…) is not yet confirmed. */
export function ManualPayNotice({ orderId }: { orderId: string }) {
  const tr = useTranslations('mobile.manualPay')
  const bt = useTranslations('mobile.bankTransfer')
  const router = useRouter()
  // Answers 409 for an order not paid this way: nothing is shown.
  const { data } = useQuery({ queryKey: ['manual-pay', orderId], queryFn: () => getManualPay(orderId), retry: false })
  if (!data?.method) return null
  const { proof, order, method } = data
  const review = proof?.status === 'pending'
  if (!review && !data.canSubmit) return null
  const rejected = proof?.status === 'rejected'
  const text = review
    ? tr('card.review')
    : rejected
      ? tr('card.rejected', { reason: proof?.rejectReason ?? '' })
      : tr('card.waiting', { amount: moneyIn(order.total, order.currency), method: method.name })
  return (
    <Notice tone={rejected ? 'danger' : 'info'} icon={Wallet}>
      <Text className={rejected ? 'text-sm leading-5 text-red-700 dark:text-red-300' : 'text-sm leading-5 text-accent-800 dark:text-accent-200'}>{text}</Text>
      <View className="mt-3">
        <Button
          label={review ? bt('card.details') : rejected ? tr('card.resend') : tr('card.send')}
          variant={review ? 'outline' : 'primary'}
          size="md"
          block={false}
          onPress={() => router.push({ pathname: '/checkout/manual-pay', params: { orderId } })}
        />
      </View>
    </Notice>
  )
}
