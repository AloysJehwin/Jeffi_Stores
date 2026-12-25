import { Linking, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Clock, Eye, KeyRound, X } from 'lucide-react-native'
import { Undo2 } from '../../ui/dir-icons'
import { useTranslations } from 'use-intl'
import { fmtDate } from '../../lib/format'
import { orderStatusLabel } from '../account/ui'
import { Badge, BodySmall, Button, Card, statusTone, Text, Title } from '../../ui'
import { CANCELLABLE_STATUSES, type Order } from './shared'
import { ltr } from '../../i18n/bidi'

const capitalWords = (s: string) => s.replace(/\b\w/g, c => c.toUpperCase())

/** Order number, placed date, status and payment badges, and the order's actions. */
export default function OrderHeader({
  order,
  unpaidPending,
  returnLabel,
  showReturn,
  returnWindowExpired,
  limitReached,
  invoiceUrl,
  onCancel,
  onReturn,
}: {
  order: Order
  unpaidPending: boolean
  returnLabel: string
  showReturn: boolean
  returnWindowExpired: boolean
  limitReached: boolean
  invoiceUrl: string | null
  onCancel: () => void
  onReturn: () => void
}) {
  const router = useRouter()
  const tr = useTranslations('mobile.orders')
  const trReturns = useTranslations('mobile.returns')
  // i18n-keys: mobile.orders.paymentStatus.*
  const payment = tr.has(`paymentStatus.${order.paymentStatus}`) ? tr(`paymentStatus.${order.paymentStatus}`) : capitalWords(order.paymentStatus)
  const cancellable = CANCELLABLE_STATUSES.includes(order.status) && !order.hasDigital
  const vault = order.hasDigital && !!order.vaultUrl
  const hasActions = cancellable || showReturn || vault || !!invoiceUrl
  return (
    <Card>
      <Title>{tr('header.orderNumber', { number: ltr(order.orderNumber) })}</Title>
      {!!order.originalOrderId && !!order.originalOrderNumber && (
        <Text className="mt-0.5 text-sm text-foreground-secondary">
          {tr.rich('header.replacementFor', {
            number: order.originalOrderNumber,
            link: chunks => (
              <Text accessibilityRole="link" className="font-semibold text-accent-600 underline dark:text-accent-400" onPress={() => router.push(`/orders/${order.originalOrderId}`)}>
                {chunks}
              </Text>
            ),
          })}
        </Text>
      )}
      <BodySmall className="mt-1">
        {tr('header.placedOn', {
          date: fmtDate(order.createdAt, { day: 'numeric', month: 'long', year: 'numeric' }),
          time: fmtDate(order.createdAt, { hour: '2-digit', minute: '2-digit' }),
        })}
      </BodySmall>

      <View className="mt-4 flex-row flex-wrap gap-2">
        <Badge label={orderStatusLabel(order.status)} tone={statusTone(order.status)} />
        <Badge label={tr('header.payment', { status: payment })} tone={statusTone(order.paymentStatus)} />
        {returnWindowExpired && <Badge label={trReturns('badges.windowClosed')} icon={Clock} />}
        {limitReached && <Badge label={trReturns('badges.limitReached')} icon={Clock} tone="progress" />}
      </View>

      {hasActions && (
        <View className="mt-4 flex-row flex-wrap gap-2">
          {showReturn && <Button label={returnLabel} icon={Undo2} variant="outline" size="sm" block={false} onPress={onReturn} />}
          {!!invoiceUrl && <Button label={tr('header.viewInvoice')} icon={Eye} variant="secondary" size="sm" block={false} onPress={() => Linking.openURL(invoiceUrl)} />}
          {vault && <Button label={tr('header.vault')} icon={KeyRound} variant="secondary" size="sm" block={false} onPress={() => Linking.openURL(order.vaultUrl!)} />}
          {cancellable && <Button label={unpaidPending ? tr('cancel.order') : tr('cancel.request')} icon={X} variant="destructive" size="sm" block={false} onPress={onCancel} />}
        </View>
      )}
    </Card>
  )
}
