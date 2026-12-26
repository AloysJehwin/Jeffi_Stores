import { Linking, View } from 'react-native'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { ImageOff } from 'lucide-react-native'
import { taxLineName } from '@jeffi/i18n'
import { useLocale, useTranslations } from 'use-intl'
import WarningBadges from '../cart/WarningBadges'
import { useTokens } from '../../theme'
import { Badge, Caption, CardSegment, cn, Divider, Heading, Text } from '../../ui'
import { money } from '../../lib/format'
import { useStoreIsIndia } from '../../stores/regionStore'
import { thumbOf, unitText, type Order, type OrderItem } from './shared'
import { ltr } from '../../i18n/bidi'

function Item({ item }: { item: OrderItem }) {
  const router = useRouter()
  const t = useTokens()
  const tr = useTranslations('mobile.orders')
  const thumb = thumbOf(item)
  const isFractional = (item.buyMode && item.buyMode !== 'unit') || (item.buyUnit && item.buyUnit !== 'unit')
  const unitLabel = item.buyUnit && item.buyUnit !== 'unit' ? item.buyUnit : item.buyMode && item.buyMode !== 'unit' ? item.buyMode : null
  const qtyDisplay = isFractional ? Number(Number(item.quantity).toFixed(6)).toString() : String(Math.round(Number(item.quantity)))
  const u = unitText(unitLabel)
  return (
    <View className="flex-row gap-4">
      <View className="h-20 w-20 items-center justify-center overflow-hidden rounded-xl bg-surface" importantForAccessibility="no-hide-descendants">
        {thumb ? <Image source={{ uri: thumb }} recyclingKey={thumb} accessible={false} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : <ImageOff size={28} color={t.foregroundMuted} />}
      </View>
      <View className="flex-1">
        <Text accessibilityRole={item.products?.slug ? 'link' : undefined} className="text-[15px] font-semibold text-foreground" onPress={item.products?.slug ? () => router.push(`/product/${item.products!.slug}`) : undefined}>
          {item.productName}
        </Text>
        {(!!item.variantName || !!item.subVariantName) && (
          <View className="mt-1 flex-row flex-wrap gap-1">
            {!!item.variantName && <Badge label={item.variantName} tone="accent" size="sm" />}
            {!!item.subVariantName && <Badge label={item.subVariantName} size="sm" />}
          </View>
        )}
        <WarningBadges fragile={item.products?.fragile} hazardous={item.products?.hazardous} flammable={item.products?.flammable} size="xs" />
        {item.isDigital && (
          <Text className="mt-1 text-xs">
            {item.accessGranted ? (
              <Text className="font-medium text-green-700 dark:text-green-400">
                {tr('items.accessGranted')}
                {!!item.vaultUrl && (
                  <>
                    {' · '}
                    <Text accessibilityRole="link" className="underline" onPress={() => Linking.openURL(item.vaultUrl!)}>
                      {tr('items.openVault')}
                    </Text>
                  </>
                )}
              </Text>
            ) : item.accessRevoked ? (
              <Text className="font-medium text-red-600 dark:text-red-400">{tr('items.accessRevoked')}</Text>
            ) : (
              <Text className="text-foreground-muted">{tr('items.digital')}</Text>
            )}
          </Text>
        )}
        <Text className="mt-1 text-sm text-foreground-secondary">
          {tr('items.quantity', { qty: u ? `${qtyDisplay} ${u}` : qtyDisplay })}
        </Text>
        <Text className="mt-1 text-sm font-semibold text-foreground">
          {money(item.unitPrice, 'currency')}
          {u ? ` / ${u}` : ''} x {qtyDisplay}
          {u ? ` ${u}` : ''} = {money(item.totalPrice, 'currency')}
        </Text>
      </View>
    </View>
  )
}

function Line({ label, value, tone = 'secondary' }: { label: string; value: string; tone?: 'secondary' | 'muted' | 'success' }) {
  const colour = tone === 'success' ? 'font-medium text-green-600 dark:text-green-400' : tone === 'muted' ? 'text-foreground-muted' : 'text-foreground-secondary'
  return (
    <View className="flex-row justify-between">
      <Text className={cn('text-sm', colour)}>{label}</Text>
      <Text className={cn('text-sm', colour)}>{value}</Text>
    </View>
  )
}

// The items card is sliced into list rows (OrderItemsTop, OrderItemRow per item, OrderTotals) so the
// order page can render its items through a FlatList.

export function OrderItemsTop({ order }: { order: Order }) {
  const tr = useTranslations('mobile.orders')
  return (
    <CardSegment position="top" className="px-4 pb-4 pt-4">
      <Heading>{tr('items.title', { count: order.items.length })}</Heading>
    </CardSegment>
  )
}

export function OrderItemRow({ item, index }: { item: OrderItem; index: number }) {
  return (
    <CardSegment className="gap-4 px-4">
      {index > 0 ? <Divider className="mt-4" /> : null}
      <Item item={item} />
    </CardSegment>
  )
}

export function OrderTotals({ order }: { order: Order }) {
  const tr = useTranslations('mobile.orders')
  const taxTr = useTranslations('common.tax')
  const locale = useLocale()
  const isIndia = useStoreIsIndia()
  const taxLines = order.taxLines ?? []
  return (
    <CardSegment position="bottom" className="px-4 pb-4">
      <Divider className="mb-4 mt-5" />
      <View className="gap-2">
        <Line label={tr('items.subtotal')} value={money(order.subtotal, 'currency')} />
        {order.taxAmount > 0 && !order.taxLines && <Line label={isIndia ? tr('items.inclGst') : tr('items.inclTax')} value={money(order.taxAmount, 'currency')} tone="muted" />}
        {order.discountAmount > 0 && <Line label={tr('items.discount')} value={ltr(`−${money(order.discountAmount, 'currency')}`)} tone="success" />}
        {(order.businessDiscountAmount ?? 0) > 0 && <Line label={tr('items.businessDiscount')} value={ltr(`−${money(order.businessDiscountAmount ?? 0, 'currency')}`)} tone="success" />}
        {order.shippingAmount > 0 && <Line label={tr('items.delivery')} value={money(order.shippingAmount, 'currency')} />}
        {(order.codFeeAmount ?? 0) > 0 && <Line label={tr('items.codFee')} value={money(order.codFeeAmount ?? 0, 'currency')} />}
        {order.pricesIncludeTax === false && taxLines.map(l => <Line key={`${l.name} ${l.rate}`} label={taxLineName(l, locale)} value={money(l.amount, 'currency')} />)}
        <View className="flex-row items-center justify-between pt-2">
          <Text className="text-lg font-bold text-foreground">{tr('items.total')}</Text>
          <Text className="font-display text-2xl font-extrabold text-primary-600 dark:text-primary-400">{money(order.totalAmount, 'currency')}</Text>
        </View>
        {order.pricesIncludeTax !== false &&
          taxLines.map(l => <Line key={`${l.name} ${l.rate}`} label={taxTr('including', { tax: taxLineName(l, locale) })} value={money(l.amount, 'currency')} tone="muted" />)}
        {order.taxAmount > 0 && isIndia && <Caption>{tr('items.taxInclusive')}</Caption>}
      </View>
    </CardSegment>
  )
}
