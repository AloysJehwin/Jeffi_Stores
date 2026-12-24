import type { ReactNode } from 'react'
import { View } from 'react-native'
import { TriangleAlert } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { Button, Notice, Text } from '../../ui'
import type { Order } from './shared'
import { money } from '../../lib/format'

const bold = (chunks: ReactNode) => <Text className="font-bold">{chunks}</Text>
const struck = (chunks: ReactNode) => <Text className="line-through">{chunks}</Text>

/** "Cancel this order?" in place, with the request button and "Keep Order". */
export function CancelConfirm({ unpaidPending, busy, onConfirm, onKeep }: { unpaidPending: boolean; busy: boolean; onConfirm: () => void; onKeep: () => void }) {
  const tr = useTranslations('mobile.orders')
  return (
    <Notice tone="danger" title={unpaidPending ? tr('cancel.askNow') : tr('cancel.askRequest')}>
      <Text className="mt-0.5 text-sm leading-5 text-red-700 dark:text-red-300">
        {unpaidPending ? tr('cancel.bodyNow') : tr('cancel.bodyRequest')}
      </Text>
      <View className="mt-3 flex-row flex-wrap gap-2">
        <Button
          label={unpaidPending ? tr('cancel.yesNow') : tr('cancel.yesRequest')}
          loadingLabel={unpaidPending ? tr('cancel.cancelling') : tr('cancel.sending')}
          loading={busy}
          variant="destructive"
          size="sm"
          block={false}
          onPress={onConfirm}
        />
        <Button label={tr('cancel.keep')} variant="outline" size="sm" block={false} disabled={busy} onPress={onKeep} />
      </View>
    </Notice>
  )
}

function Actions({ confirmLabel, busy, onConfirm, onDecline }: { confirmLabel: string; busy: boolean; onConfirm: () => void; onDecline: () => void }) {
  const tr = useTranslations('mobile.orders')
  return (
    <View className="mt-3 flex-row flex-wrap gap-2">
      <Button label={confirmLabel} loadingLabel={tr('changes.processing')} loading={busy} size="sm" block={false} onPress={onConfirm} />
      <Button label={tr('changes.decline')} variant="ghost" size="sm" block={false} disabled={busy} onPress={onDecline} />
    </View>
  )
}

/** A store-proposed change to the order's lines, with its settlement. */
export function AdjustmentNotice({ order, busy, onConfirm, onDecline }: { order: Order; busy: boolean; onConfirm: () => void; onDecline: () => void }) {
  const tr = useTranslations('mobile.orders')
  const a = order.pendingAdjustment!
  const amt = money(Math.abs(Number(a.net_diff)), 'bare')
  const q = (n: number, u: string | null) => `${n}${u ? ` ${u}` : ''}`
  return (
    <Notice tone="warning" icon={TriangleAlert} title={a.status === 'awaiting_payment' ? tr('changes.awaitingTitle') : tr('changes.approvalTitle')}>
      <View className="mt-1.5 gap-1">
        {(a.lines || []).map((l, i) => (
          <Text key={i} className="text-sm text-foreground-secondary">
            {l.action === 'remove' ? (
              tr.rich('changes.remove', { name: l.old.name, qty: q(l.old.quantity, l.old.unit), s: struck })
            ) : l.action === 'quantity' ? (
              <>
                {l.old.name}: {q(l.old.quantity, l.old.unit)} → <Text className="font-bold">{q(l.new!.quantity, l.new!.unit)}</Text>
              </>
            ) : (
              <>
                <Text className="line-through">{l.old.name}</Text> → <Text className="font-bold">{l.new!.productName}</Text> ({q(l.new!.quantity, l.new!.unit)})
              </>
            )}
          </Text>
        ))}
      </View>
      <Text className="mt-2 text-sm text-foreground">
        {a.settlement_type === 'refund'
          ? tr.rich('changes.refund', { amount: amt, b: bold })
          : a.settlement_type === 'collect'
            ? tr.rich('changes.collect', { amount: amt, b: bold })
            : a.settlement_type === 'cod_adjust'
              ? tr.rich('changes.codTotal', { amount: money(a.new_total, 'bare'), b: bold })
              : tr('changes.noPayChange')}
      </Text>
      <Actions confirmLabel={a.settlement_type === 'collect' ? tr('changes.confirmPay', { amount: amt }) : tr('changes.confirmAll')} busy={busy} onConfirm={onConfirm} onDecline={onDecline} />
    </Notice>
  )
}

/** A store-proposed variant swap, with its settlement. */
export function VariantChangeNotice({ order, busy, onConfirm, onDecline }: { order: Order; busy: boolean; onConfirm: () => void; onDecline: () => void }) {
  const tr = useTranslations('mobile.orders')
  const vc = order.pendingVariantChange!
  return (
    <Notice tone="warning" icon={TriangleAlert} title={tr('changes.variantTitle')}>
      <Text className="mt-1 text-sm text-foreground-secondary">
        {tr.rich('changes.variantProposal', { product: vc.productName, from: vc.oldVariantName || '—', to: vc.newVariantName || '—', b: bold, s: struck })}
      </Text>
      <Text className="mt-1 text-sm text-foreground">
        {vc.settlementType === 'refund'
          ? tr.rich('changes.refund', { amount: money(Math.abs(vc.priceDiff), 'bare'), b: bold })
          : vc.settlementType === 'collect'
            ? tr.rich('changes.collect', { amount: money(Math.abs(vc.priceDiff), 'bare'), b: bold })
            : vc.settlementType === 'cod_adjust'
              ? tr('changes.variantCod')
              : tr('changes.noTotalChange')}
      </Text>
      <Actions confirmLabel={vc.settlementType === 'collect' ? tr('changes.confirmDifference') : tr('changes.confirmOne')} busy={busy} onConfirm={onConfirm} onDecline={onDecline} />
    </Notice>
  )
}
