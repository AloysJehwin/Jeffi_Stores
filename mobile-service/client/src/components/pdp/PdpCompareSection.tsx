import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { Check, Columns3, ImageIcon } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { Badge, Button, Card, ListRow, ModalSheet, Text, TextButton } from '../../ui'
import { cardPrice } from '../../lib/pack'
import { getTranslations } from '../../i18n'
import { currentRegion } from '../../stores/regionStore'
import { useTokens } from '../../theme'
import PackNote from '../product/PackNote'
import type { SoldPack } from '../../../../../infra/shared/api-contracts/src/sold-as'

// Mirror of controller-service components/visitor/PdpCompareSection.tsx (scrollable table at the mobile breakpoint).

export interface CompareItem {
  id: string
  name: string
  slug: string
  price: number
  /** price is the lowest of its options. */
  hasVariants?: boolean
  /** Sold only by the pack: price and mrp are one pack's. */
  pack?: SoldPack
  mrp: number | null
  image: string | null
  brandName: string | null
  categoryId: string | null
  [key: string]: any
}

// A product enum in the app's language; a value we don't know shows as stored.
function enumText(kind: 'condition' | 'warrantyType', value: string): string {
  const tr = getTranslations('mobile.product')
  const key = `compare.${kind}.${value}`
  return /^[a-z_]+$/.test(value) && tr.has(key) ? tr(key) : value
}

function warrantyText(p: CompareItem): string | null {
  if (p.warranty_months == null) return null
  const tr = getTranslations('mobile.specs')
  const span = tr('months', { count: Number(p.warranty_months) })
  return p.warranty_type ? `${span} (${enumText('warrantyType', p.warranty_type)})` : span
}

function hazardText(p: CompareItem): string | null {
  const tr = getTranslations('mobile.specs')
  return [p.fragile && tr('flag.fragile'), p.hazardous && tr('flag.hazardous'), p.flammable && tr('flag.flammable')].filter(Boolean).join(', ') || null
}

// Each id has a heading under compare.row.
// i18n-keys: mobile.product.compare.row.*
// i18n-keys: mobile.product.compare.condition.*
// i18n-keys: mobile.product.compare.warrantyType.*
const EXTRA_SPEC_ROWS: { id: string; key: (p: CompareItem) => string | null }[] = [
  { id: 'material', key: p => p.material ?? null },
  { id: 'finish', key: p => p.finish ?? null },
  { id: 'variant', key: p => p.variant_type ?? null },
  { id: 'condition', key: p => (p.condition != null ? enumText('condition', p.condition) : null) },
  { id: 'color', key: p => p.color ?? null },
  { id: 'weight', key: p => (p.weight != null ? `${p.weight} ${p.weight_unit ?? 'kg'}` : null) },
  { id: 'netWeight', key: p => (p.net_weight_grams != null ? `${p.net_weight_grams} g` : null) },
  { id: 'volume', key: p => (p.volume_ml != null ? `${p.volume_ml} ml` : null) },
  { id: 'origin', key: p => p.country_of_origin ?? null },
  { id: 'warranty', key: warrantyText },
  { id: 'compliance', key: p => p.compliance_standard ?? null },
  { id: 'safetyRating', key: p => p.safety_rating ?? null },
  { id: 'certifications', key: p => (p.certifications as string[] | null)?.join(', ') || null },
  { id: 'hazards', key: hazardText },
  // Indian codes: other stores show neither row.
  { id: 'hsnCode', key: p => (currentRegion().isIndia ? (p.hsn_code ?? null) : null) },
  { id: 'gst', key: p => (currentRegion().isIndia && p.gst_percentage != null ? `${parseFloat(String(p.gst_percentage))}%` : null) },
]

const LABEL_W = 96
const MIN_TABLE_W = 480

function Thumb({ p, size, current = false }: { p: CompareItem; size: number; current?: boolean }) {
  const t = useTokens()
  return (
    <View
      className={`overflow-hidden rounded-xl bg-surface-secondary ${current ? 'border-2 border-accent-400' : 'border border-border-default'}`}
      style={{ width: size, height: size }}
    >
      {p.image ? (
        <Image recyclingKey={p.image} source={{ uri: p.image }} style={{ flex: 1, margin: 4 }} contentFit="contain" accessibilityLabel={p.name} />
      ) : (
        <View className="h-full w-full items-center justify-center">
          <ImageIcon size={size / 2.7} strokeWidth={1} color={t.foregroundMuted} />
        </View>
      )}
    </View>
  )
}

export default function PdpCompareSection({ currentProduct, relatedProducts }: { currentProduct: CompareItem; relatedProducts: CompareItem[] }) {
  const router = useRouter()
  const tr = useTranslations('mobile.product')
  const [slots, setSlots] = useState<CompareItem[]>([currentProduct, ...relatedProducts.slice(0, 2)])
  const [swapSlot, setSwapSlot] = useState<number | null>(null)
  // The sheet keeps the last slot's options while it slides away.
  const [shownSlot, setShownSlot] = useState<number | null>(null)
  if (swapSlot != null && swapSlot !== shownSlot) setShownSlot(swapSlot)
  const [width, setWidth] = useState(0)

  const openCompare = () => router.push({ pathname: '/compare', params: { ids: slots.map(p => p.id).join(',') } })
  const specRows = EXTRA_SPEC_ROWS.filter(row => slots.some(p => row.key(p) != null))
  const allOptions = [currentProduct, ...relatedProducts]
  const tableW = Math.max(MIN_TABLE_W, width)
  const colW = (tableW * Math.floor(80 / slots.length)) / 100
  const swapOptions = shownSlot == null ? [] : allOptions.filter(o => !slots.some((s, si) => si !== shownSlot && s.id === o.id))

  const row = (id: string, values: (string | null)[], bold = false) => (
    <View key={id} className="flex-row border-t border-border-default">
      <View style={{ width: LABEL_W }} className="justify-center py-2.5 pr-3">
        <Text className="text-[11px] font-extrabold uppercase tracking-wider text-foreground-muted">{tr(`compare.row.${id}`)}</Text>
      </View>
      {values.map((val, i) => {
        const isDiff = i > 0 && val !== values[0]
        return (
          <View key={slots[i].id} style={{ width: colW }} className="justify-center px-2 py-2.5">
            {val == null ? (
              <Text className="text-center text-xs text-foreground-muted">—</Text>
            ) : (
              <Text
                className={`text-center text-xs ${isDiff ? 'font-medium text-amber-600 dark:text-amber-400' : `text-foreground ${bold ? 'font-medium' : ''}`}`}
              >
                {val}
              </Text>
            )}
          </View>
        )
      })}
    </View>
  )

  return (
    <Card className="mb-6 p-5" padded={false}>
      <View className="mb-5 flex-row items-center justify-between gap-2">
        <Text accessibilityRole="header" className="flex-1 font-display text-xl font-extrabold text-foreground">
          {tr('compare.title')}
        </Text>
        <TextButton label={tr('compare.full')} onPress={openCompare} />
      </View>

      <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ marginHorizontal: -8 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 8 }}>
          <View style={{ width: tableW }}>
            <View className="flex-row">
              <View style={{ width: LABEL_W }} />
              {slots.map((p, i) => {
                const isCurrent = i === 0
                const discount = p.mrp && p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0
                return (
                  <View key={p.id} style={{ width: colW }} className="items-center px-2 pb-4">
                    <View className="mb-2">
                      <Thumb p={p} size={64} current={isCurrent} />
                    </View>
                    {isCurrent ? (
                      <Text numberOfLines={2} className="mb-1 text-center text-xs font-semibold leading-snug text-foreground">
                        {p.name}
                      </Text>
                    ) : (
                      <Pressable accessibilityRole="link" hitSlop={4} onPress={() => router.push(`/product/${p.slug}`)}>
                        <Text numberOfLines={2} className="mb-1 text-center text-xs font-semibold leading-snug text-foreground">
                          {p.name}
                        </Text>
                      </Pressable>
                    )}
                    <View className="mb-1 flex-row flex-wrap items-baseline justify-center">
                      <Text className="text-sm font-bold text-primary-600 dark:text-primary-400">{cardPrice(p.price, p, price => tr('price.from', { price }))}</Text>
                      {discount > 0 ? <Text className="ml-1 text-[11px] font-semibold text-green-600 dark:text-green-400">{tr('price.off', { percent: discount })}</Text> : null}
                    </View>
                    <PackNote pack={p.pack} className="mb-1 text-center" />
                    {isCurrent ? (
                      <Badge label={tr('compare.viewing')} tone="accent" size="sm" />
                    ) : (
                      <TextButton label={tr('compare.change')} accessibilityLabel={tr('compare.changeName', { name: p.name })} onPress={() => setSwapSlot(i)} className="self-center" />
                    )}
                  </View>
                )
              })}
            </View>
            {row('brand', slots.map(p => p.brandName), true)}
            {specRows.map(r => row(r.id, slots.map(p => r.key(p))))}
          </View>
        </ScrollView>
      </View>

      <View className="mt-4 items-center">
        <Button label={tr('compare.viewFull')} icon={Columns3} size="md" block={false} onPress={openCompare} />
      </View>

      <ModalSheet open={swapSlot != null} onClose={() => setSwapSlot(null)} title={tr('compare.with')}>
        <View className="-mx-5">
          {swapOptions.map(o => {
            const current = o.id === slots[shownSlot ?? 0]?.id
            return (
              <ListRow
                key={o.id}
                title={o.name}
                subtitle={cardPrice(o.price, o, price => tr('price.from', { price }))}
                leading={<Thumb p={o} size={40} />}
                trailing={current ? <CurrentTick /> : null}
                chevron={false}
                onPress={() => {
                  setSlots(prev => prev.map((p, i) => (i === shownSlot ? o : p)))
                  setSwapSlot(null)
                }}
                className={current ? 'bg-accent-50 dark:bg-accent-900/20' : undefined}
              />
            )
          })}
        </View>
      </ModalSheet>
    </Card>
  )
}

function CurrentTick() {
  const t = useTokens()
  return <Check size={18} strokeWidth={2.5} color={t.accent500} />
}
