import { View } from 'react-native'
import { Image } from 'expo-image'
import { useTranslations } from 'use-intl'
import { Button, Card, Checkbox, Divider, Heading, Label, Notice, Radio, SelectField, Stepper, Text, TextField } from '../../ui'
import { DAY, fmtQty, returnReasons, thumbOf, type Order, type ReturnRequest } from './shared'
import { money } from '../../lib/format'
import { lineRefund, returnRefund } from '../../../../../infra/shared/api-contracts/src/return-refund'

/** The items of an open return or replacement request. */
export function ReturnItems({
  returnRequest,
  refundBreakdown,
}: {
  returnRequest: ReturnRequest
  /** The refund as the server will settle it, the return charge taken off. */
  refundBreakdown?: { grossRefund: number; charge: number; netRefund: number } | null
}) {
  const tr = useTranslations('mobile.returns')
  const items = returnRequest.items ?? []
  const total = money(items.reduce((s, i) => s + parseFloat(String(i.refund_amount)), 0), 'loose')
  const charged = returnRequest.type === 'refund' && !!refundBreakdown && refundBreakdown.charge > 0
  return (
    <Card>
      <Heading>{returnRequest.type === 'replacement' ? tr('itemsReplacement') : tr('itemsReturned')}</Heading>
      <Text className="mt-0.5 text-sm text-foreground-secondary">
        {charged
          ? tr('totalRefundLessCharge', {
              gross: money(refundBreakdown!.grossRefund, 'loose2'),
              charge: money(refundBreakdown!.charge, 'loose2'),
              net: money(refundBreakdown!.netRefund, 'loose2'),
            })
          : returnRequest.type === 'refund'
            ? tr('totalRefund', { amount: total })
            : tr('totalValue', { amount: total })}
      </Text>
      <View className="mt-3 overflow-hidden rounded-field bg-surface">
        {items.map((item, idx) => (
          <View key={item.id ?? idx}>
            {idx > 0 ? <Divider /> : null}
            <View className="flex-row items-center justify-between px-3 py-2.5">
              <View className="flex-1">
                <Text className="text-sm font-semibold text-foreground" numberOfLines={1}>
                  {item.product_name}
                </Text>
                {!!item.variant_name && <Text className="text-xs text-foreground-secondary">{item.variant_name}</Text>}
              </View>
              <View className="ml-4 items-end">
                <Text className="text-xs text-foreground-secondary">
                  {tr('line', { qty: fmtQty(item.quantity), price: money(parseFloat(String(item.unit_price)), 'loose') })}
                </Text>
                <Text className="text-sm font-semibold text-foreground">{money(parseFloat(String(item.refund_amount)), 'loose')}</Text>
              </View>
            </View>
          </View>
        ))}
      </View>
    </Card>
  )
}

/** The return / replacement request form: type, items and how many of each, reason and a description. */
export function ReturnForm({
  order,
  title,
  canRefund,
  canReplace,
  deliveryTs,
  returnType,
  onType,
  selected,
  onToggle,
  quantities,
  onQuantity,
  lineSums,
  charge,
  reason,
  onReason,
  description,
  onDescription,
  error,
  submitting,
  onSubmit,
  onCancel,
}: {
  order: Order
  title: string
  canRefund: boolean
  canReplace: boolean
  deliveryTs: number
  returnType: 'refund' | 'replacement'
  onType: (t: 'refund' | 'replacement') => void
  selected: Record<string, boolean>
  onToggle: (itemId: string, on: boolean) => void
  /** How many of a line go back; a line not in here goes back whole. */
  quantities: Record<string, number>
  onQuantity: (itemId: string, n: number) => void
  /** What each line gives back when all of it is returned, from the server. */
  lineSums: Record<string, number> | null
  /** Kept back from a refund once per return. */
  charge: number
  reason: string
  onReason: (v: string) => void
  description: string
  onDescription: (v: string) => void
  error: string
  submitting: boolean
  onSubmit: () => void
  onCancel: () => void
}) {
  const tr = useTranslations('mobile.returns')
  const common = useTranslations('common')
  // The refund as the server will store it: the chosen part of each line, at most what the order cost.
  const lines =
    returnType === 'refund' && lineSums
      ? order.items
          .filter(i => selected[i.id] && lineSums[i.id] != null)
          .map(i => lineRefund(lineSums[i.id], Number(i.quantity), quantities[i.id] ?? Number(i.quantity)))
      : []
  const refund = lines.length ? returnRefund(lines, charge, order.totalAmount) : null
  return (
    <Card>
      <Heading className="mb-4">{title}</Heading>
      {!!error && (
        <Notice tone="danger" className="mb-4">
          {error}
        </Notice>
      )}
      <View className="gap-4">
        {canRefund && canReplace && (
          <View>
            <Label>{tr('form.whatLike')}</Label>
            <View accessibilityRole="radiogroup" className="flex-row gap-6">
              {(['refund', 'replacement'] as const).map(rt => (
                <Radio key={rt} selected={returnType === rt} onSelect={() => onType(rt)} label={rt === 'refund' ? tr('form.refund') : tr('form.replacement')} />
              ))}
            </View>
          </View>
        )}
        <View>
          <Label required>{tr('form.selectItems')}</Label>
          <View className="overflow-hidden rounded-field bg-surface px-3">
            {order.items.map(item => {
              const eligible =
                returnType === 'refund'
                  ? item.returnAllowed && Date.now() <= deliveryTs + item.returnWindowDays * DAY
                  : item.replacementAllowed && Date.now() <= deliveryTs + item.replacementWindowDays * DAY
              if (!eligible) return null
              const checked = !!selected[item.id]
              const thumb = thumbOf(item)
              const whole = Number(item.quantity)
              const chosen = quantities[item.id] ?? whole
              // Pieces can go back in part; a weighed or measured line goes back whole.
              const partial = Number.isInteger(whole) && whole > 1
              const choose = (n: number) => onQuantity(item.id, Math.min(whole, Math.max(1, Math.round(n) || 1)))
              const lineSum = returnType === 'refund' && lineSums?.[item.id] != null ? lineRefund(lineSums[item.id], whole, chosen) : null
              return (
                <View key={item.id}>
                <Checkbox checked={checked} onChange={on => onToggle(item.id, on)}>
                  <View className="flex-row items-center gap-3">
                    {thumb && <Image recyclingKey={thumb} source={{ uri: thumb }} style={{ width: 40, height: 40, borderRadius: 10 }} contentFit="cover" />}
                    <View className="flex-1">
                      <Text className="text-sm font-semibold text-foreground" numberOfLines={1}>
                        {item.productName}
                      </Text>
                      {!!item.variantName && (
                        <Text className="text-xs text-foreground-secondary">
                          {item.variantName}
                          {item.subVariantName ? ` / ${item.subVariantName}` : ''}
                        </Text>
                      )}
                      <Text className="text-xs text-foreground-muted">
                        {tr('form.itemMeta', { qty: fmtQty(item.quantity), price: money(item.unitPrice, 'bare0') })}
                      </Text>
                    </View>
                    {checked && lineSum != null && <Text className="text-sm font-semibold text-foreground">{money(lineSum, 'loose2')}</Text>}
                  </View>
                </Checkbox>
                {checked && partial && (
                  <View className="pb-2 pl-9">
                    <Stepper
                      inputKey={`${item.id}:${chosen}`}
                      defaultValue={String(chosen)}
                      itemName={item.productName}
                      onEndEditing={e => choose(Number(e.nativeEvent.text))}
                      onDecrement={() => choose(chosen - 1)}
                      onIncrement={() => choose(chosen + 1)}
                      canDecrement={chosen > 1}
                      canIncrement={chosen < whole}
                    />
                  </View>
                )}
                </View>
              )
            })}
          </View>
          {refund && (
            <Text className="mt-2 text-sm font-semibold text-foreground">
              {refund.charge > 0
                ? tr('form.refundLessCharge', { gross: money(refund.gross, 'loose2'), charge: money(refund.charge, 'loose2'), net: money(refund.net, 'loose2') })
                : tr('form.refundTotal', { amount: money(refund.net, 'loose2') })}
            </Text>
          )}
        </View>
        <SelectField label={tr('form.reason')} value={reason} placeholder={tr('form.reasonPlaceholder')} options={returnReasons()} onChange={onReason} />
        <TextField
          label={tr('form.description')}
          value={description}
          onChangeText={onDescription}
          multiline
          maxLength={500}
          placeholder={tr('form.descriptionPlaceholder')}
          helper={`${description.length}/500`}
        />
        <View className="flex-row gap-3">
          <View className="flex-1">
            <Button label={common('actions.cancel')} variant="secondary" size="md" disabled={submitting} onPress={onCancel} />
          </View>
          <View className="flex-1">
            <Button label={tr('form.submit')} loadingLabel={tr('form.submitting')} loading={submitting} size="md" onPress={onSubmit} />
          </View>
        </View>
      </View>
    </Card>
  )
}
