import { Fragment, useState, type ReactNode } from 'react'
import { announcesReduction } from '../../lib/prior-price'
import PriorPriceText from '../product/PriorPriceText'
import PackNote from '../product/PackNote'
import { Pressable, ScrollView, View } from 'react-native'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ImageIcon } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { Button, Card, Checkbox, Text } from '../../ui'
import { canAddDirectly, purchasableNow, sumPrices } from './pdp'
import { addPdpToCart, getAffinity } from '../../api/pdp'
import { money } from '../../lib/format'
import { cardPrice } from '../../lib/pack'
import { useAuthStore } from '../../stores/authStore'
import { showToast } from '../../stores/toastStore'
import { useStoreRegion } from '../../stores/regionStore'
import { useTokens } from '../../theme'
import type { CardProduct } from '../../types/home'
import TaxNote from '../TaxNote'

// Mirror of controller-service components/visitor/pdp/FrequentlyBoughtTogether.tsx at the mobile breakpoint.

function Thumb({ product, dimmed }: { product: CardProduct; dimmed: boolean }) {
  const t = useTokens()
  const img = product.primaryImage
  return (
    <View className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-border-default bg-surface ${dimmed ? 'opacity-40' : ''}`}>
      {img?.image_url ? (
        <Image recyclingKey={img.thumbnail_url || img.image_url}
          source={{ uri: img.thumbnail_url || img.image_url }}
          placeholder={img.blurhash ? { blurhash: img.blurhash } : undefined}
          style={{ flex: 1, margin: 4 }}
          contentFit="contain"
        />
      ) : (
        <View className="h-full w-full items-center justify-center">
          <ImageIcon size={24} strokeWidth={1} color={t.foregroundMuted} />
        </View>
      )}
    </View>
  )
}

export default function FrequentlyBoughtTogether({
  current,
  launchDate,
  discontinueDate,
  gstEnabled,
  onChooseOptions,
}: {
  current: CardProduct
  launchDate?: string | null
  discontinueDate?: string | null
  gstEnabled: boolean
  onChooseOptions: () => void
}) {
  const router = useRouter()
  const tr = useTranslations('mobile.product')
  const qc = useQueryClient()
  const user = useAuthStore(s => s.user)
  const { data: others = [] } = useQuery({ queryKey: ['pdp-affinity', 'bought', current.id], queryFn: () => getAffinity('bought', current.id, 3) })
  const [unchecked, setUnchecked] = useState<Set<string>>(() => new Set())
  const [adding, setAdding] = useState(false)
  const { timeZone } = useStoreRegion()

  if (others.length === 0) return null

  const currentAddable = canAddDirectly(current) && purchasableNow(launchDate, discontinueDate, timeZone)
  const isAddable = (p: CardProduct) => (p.id === current.id ? currentAddable : canAddDirectly(p))
  const items = [current, ...others]
  const picked = items.filter(p => isAddable(p) && !unchecked.has(p.id))
  const total = sumPrices(picked)
  const showBuyBox = others.some(canAddDirectly)

  const toggle = (id: string) =>
    setUnchecked(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const addSelected = async () => {
    if (picked.length === 0) return
    if (!user) return router.push('/(auth)/login')
    setAdding(true)
    let added = 0
    let failure: string | null = null
    for (const p of picked) {
      try {
        await addPdpToCart({ productId: p.id, quantity: 1 })
        added++
      } catch (err) {
        failure ??= err instanceof Error && err.message ? `${p.name}: ${err.message}` : tr('bought.notAdded', { name: p.name })
      }
    }
    setAdding(false)
    qc.invalidateQueries({ queryKey: ['cart'] })
    if (!failure) showToast(tr('bought.added', { count: added }), 'success')
    else showToast(added > 0 ? tr('bought.partial', { added, total: picked.length, failure }) : failure, 'error')
  }

  const open = (slug: string) => router.push(`/product/${slug}`)

  return (
    <Card className="mb-6 p-5" padded={false}>
      <Text accessibilityRole="header" className="mb-4 font-display text-xl font-extrabold text-foreground">
        {tr('bought.title')}
      </Text>
      <View className="gap-5">
        <View className="min-w-0">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-4" contentContainerStyle={{ alignItems: 'center', gap: 8, paddingBottom: 4 }}>
            {items.map((p, i) => (
              <Fragment key={p.id}>
                {i > 0 ? <Text className="shrink-0 text-lg font-semibold text-foreground-muted">+</Text> : null}
                {p.id === current.id ? (
                  <Thumb product={p} dimmed={isAddable(p) && unchecked.has(p.id)} />
                ) : (
                  <Pressable onPress={() => open(p.slug)} accessibilityRole="link" accessibilityLabel={p.name} className="shrink-0">
                    <Thumb product={p} dimmed={isAddable(p) && unchecked.has(p.id)} />
                  </Pressable>
                )}
              </Fragment>
            ))}
          </ScrollView>

          <View>
            {items.map(p => {
              const isCurrent = p.id === current.id
              const addable = isAddable(p)
              const body: ReactNode = (
                <View className="min-w-0 flex-1">
                  {isCurrent ? (
                    <Text className="text-sm leading-snug text-foreground">
                      {tr.rich('bought.thisItem', {
                        strong: chunks => <Text className="font-semibold">{chunks}</Text>,
                        name: p.name,
                      })}
                    </Text>
                  ) : (
                    <Text accessibilityRole="link" onPress={() => open(p.slug)} className="text-sm leading-snug text-foreground">
                      {p.name}
                    </Text>
                  )}
                  <View className="mt-0.5 flex-row flex-wrap items-baseline gap-x-2">
                    <Text className="text-sm font-semibold text-foreground">
                      {cardPrice(p.displayPrice, p, price => tr('price.from', { price }))}
                    </Text>
                    {p.mrp != null && p.mrp > p.displayPrice ? (
                      <Text className="text-xs text-foreground-muted line-through">{money(p.mrp)}</Text>
                    ) : null}
                    <PackNote pack={p.pack} className="w-full" />
                    {announcesReduction(p.displayPrice, p.mrp, p.discountPct) ? <PriorPriceText compact prior={p.priorPrice} className="w-full" /> : null}
                    {p.hasVariants ? (
                      <Text accessibilityRole="button" onPress={() => (isCurrent ? onChooseOptions() : open(p.slug))} className="text-xs font-semibold text-accent-600 dark:text-accent-400">
                        {isCurrent ? tr('variant.chooseAbove') : tr('variant.chooseOptions')}
                      </Text>
                    ) : Number(p.effectiveStock) <= 0 ? (
                      <Text className="text-xs font-medium text-red-600 dark:text-red-400">{tr('stock.outShort')}</Text>
                    ) : !addable ? (
                      <Text className="text-xs font-medium text-foreground-muted">{tr('stock.unavailable')}</Text>
                    ) : null}
                  </View>
                </View>
              )
              return addable ? (
                <Checkbox key={p.id} checked={!unchecked.has(p.id)} onChange={() => toggle(p.id)}>
                  {body}
                </Checkbox>
              ) : (
                <View key={p.id} className="min-h-[44px] flex-row items-start gap-3 py-2">
                  <View className="w-[22px]" />
                  {body}
                </View>
              )
            })}
          </View>
        </View>

        {showBuyBox ? (
          <View className="rounded-field border border-border-default bg-surface p-4">
            <Text className="text-sm text-foreground-secondary">{tr('bought.totalFor', { count: picked.length })}</Text>
            <Text className="text-2xl font-bold text-primary-600 dark:text-primary-400">{money(total)}</Text>
            {gstEnabled ? <Text className="text-[11px] text-foreground-muted">{tr('price.inclTaxes')}</Text> : null}
            <TaxNote className="text-[11px] text-foreground-muted" />
            <Button
              label={tr('bought.addSelected')}
              loading={adding}
              loadingLabel={tr('cart.adding')}
              disabled={picked.length === 0}
              size="md"
              onPress={addSelected}
              className="mt-3"
            />
          </View>
        ) : null}
      </View>
    </Card>
  )
}
