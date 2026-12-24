import { View } from 'react-native'
import { Image } from 'expo-image'
import { useTranslations } from 'use-intl'
import { Button, Card, Checkbox, Divider, Heading, Label, Notice, Radio, SelectField, Text, TextField } from '../../ui'
import { DAY, fmtQty, returnReasons, thumbOf, type Order, type ReturnRequest } from './shared'
import { money } from '../../lib/format'

/** The items of an open return or replacement request. */
export function ReturnItems({ returnRequest }: { returnRequest: ReturnRequest }) {
  const tr = useTranslations('mobile.returns')
  const items = returnRequest.items ?? []
  const total = money(items.reduce((s, i) => s + parseFloat(String(i.refund_amount)), 0), 'loose')
  return (
    <Card>
      <Heading>{returnRequest.type === 'replacement' ? tr('itemsReplacement') : tr('itemsReturned')}</Heading>
      <Text className="mt-0.5 text-sm text-foreground-secondary">
        {returnRequest.type === 'refund' ? tr('totalRefund', { amount: total }) : tr('totalValue', { amount: total })}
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

/** The return / replacement request form: type, items, reason and a description. */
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
              return (
                <Checkbox key={item.id} checked={checked} onChange={on => onToggle(item.id, on)}>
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
                  </View>
                </Checkbox>
              )
            })}
          </View>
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
