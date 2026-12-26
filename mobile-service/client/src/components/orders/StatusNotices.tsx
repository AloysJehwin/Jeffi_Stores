import { useRouter } from 'expo-router'
import { CircleCheck, CircleX, Clock, Info, PackageCheck } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { Notice, Text } from '../../ui'
import { money } from '../../lib/format'
import type { Order, RefundBreakdown, ReturnRequest } from './shared'

const sum = (n: number | string) => money(parseFloat(String(n)), 'loose2')

/** The cancellation and return status notes for the order's current status. `refundSent` false: a refund still owed; `nothingPaid`: nothing is. */
export function StatusNotices({
  order,
  returnRequest,
  refundBreakdown,
  refundSent,
  nothingPaid,
}: {
  order: Order
  returnRequest: ReturnRequest | null
  refundBreakdown: RefundBreakdown
  refundSent?: boolean | null
  nothingPaid?: boolean
}) {
  const router = useRouter()
  const tr = useTranslations('mobile.returns')
  const trOrders = useTranslations('mobile.orders')
  switch (order.status) {
    case 'cancel_requested':
      return (
        <Notice tone="warning" icon={Clock}>
          {trOrders('cancel.pendingNotice')}
        </Notice>
      )
    case 'return_requested':
      return (
        <Notice tone="warning" icon={Clock}>
          {tr('status.requested')}
        </Notice>
      )
    case 'return_approved':
      return (
        <Notice icon={Info} title={tr('status.approvedTitle')}>
          {tr('status.approvedBody')}
        </Notice>
      )
    case 'return_received':
      return (
        <Notice icon={PackageCheck}>{returnRequest?.type === 'replacement' ? tr('status.receivedReplacement') : tr('status.receivedRefund')}</Notice>
      )
    case 'return_rejected':
      return (
        <Notice tone="danger" icon={CircleX} title={tr('status.rejectedTitle')}>
          {returnRequest?.admin_notes || undefined}
        </Notice>
      )
    case 'returned':
      return (
        <Notice tone="success" icon={CircleCheck} title={tr('status.resolvedTitle')}>
          {returnRequest?.type === 'replacement' && returnRequest.replacement_order_id ? (
            <Text className="mt-0.5 text-sm leading-5 text-green-800 dark:text-green-300">
              {tr.rich('status.replacementCreated', {
                number: returnRequest.replacement_order_number || returnRequest.replacement_order_id.slice(0, 8),
                link: chunks => (
                  <Text accessibilityRole="link" className="font-semibold underline" onPress={() => router.push(`/orders/${returnRequest.replacement_order_id}`)}>
                    {chunks}
                  </Text>
                ),
              })}
            </Text>
          ) : nothingPaid ? (
            tr('status.nothingOwed')
          ) : refundBreakdown && refundBreakdown.netRefund <= 0 && refundBreakdown.charge > 0 ? (
            tr('status.chargeOnly', { charge: sum(refundBreakdown.charge), gross: sum(refundBreakdown.grossRefund) })
          ) : refundSent === false ? (
            !refundBreakdown ? (
              tr('status.owedLater')
            ) : refundBreakdown.charge > 0 ? (
              tr('status.owedLess', { net: sum(refundBreakdown.netRefund), gross: sum(refundBreakdown.grossRefund), charge: sum(refundBreakdown.charge) })
            ) : (
              tr('status.owed', { amount: sum(refundBreakdown.netRefund) })
            )
          ) : refundBreakdown && refundBreakdown.charge > 0 ? (
            tr('status.refundedLess', { net: sum(refundBreakdown.netRefund), gross: sum(refundBreakdown.grossRefund), charge: sum(refundBreakdown.charge) })
          ) : (
            tr('status.refunded')
          )}
        </Notice>
      )
    default:
      return null
  }
}
