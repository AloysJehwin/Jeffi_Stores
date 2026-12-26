import { useEffect, useRef, useState, type RefObject } from 'react'
import PriorPriceText from '../product/PriorPriceText'
import { announcesReduction } from '../../lib/prior-price'
import { Linking, View, type HostInstance } from 'react-native'
import { useRouter } from 'expo-router'
import { Check, CircleCheck, CircleX, FileText, ShoppingCart, Zap } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { Badge, Button, Chip, ChipGroup, ListRow, ModalSheet, Text } from '../../ui'
import QuantityInput, { InCartQtyHint } from './QuantityInput'
import { OptionChips } from './OptionChips'
import { MODE_LABELS, type ProductPurchase } from './useProductPurchase'
import { unitText } from './pdp'
import { listAddresses } from '../../api/addresses'
import { getEddForPin } from '../../api/pdp'
import { addressCountry, townLine } from '../../lib/addressLines'
import { currentRegion, useStoreIsIndia } from '../../stores/regionStore'
import { resolveEdd } from '../../lib/edd'
import { optionDelivery } from '../../lib/option-delivery'
import { fmtDate, inr, money, shortDate } from '../../lib/format'
import { SITE_URL } from '../../lib/links'
import { useAuthStore } from '../../stores/authStore'
import { status, useTokens } from '../../theme'
import type { Address } from '../../types'
import TaxNote from '../TaxNote'

// Mirror of controller-service components/visitor/ProductActions.tsx at the mobile breakpoint.

export default function ProductActions({
  p,
  digital,
  delivered,
  alreadyOwned,
  vaultUrl,
  isCodAllowed,
  handlingDays,
  extraDeliveryDays,
  gstEnabled,
  launchDate,
  optionsRef,
  buyRef,
  onRequestQuote,
}: {
  p: ProductPurchase
  digital: boolean
  /** False for a digital product, also where the app sells none (`digital` follows the store's switch). */
  delivered: boolean
  alreadyOwned: boolean
  vaultUrl: string | null
  isCodAllowed: boolean
  handlingDays: number
  extraDeliveryDays: number
  gstEnabled: boolean
  launchDate: string | null
  optionsRef: RefObject<HostInstance | null>
  buyRef: RefObject<HostInstance | null>
  /** An approved business account can ask for a quote instead of buying. */
  onRequestQuote?: () => void
}) {
  const router = useRouter()
  const t = useTokens()
  const tr = useTranslations('mobile.product')
  const trDelivery = useTranslations('mobile.delivery')
  const user = useAuthStore(s => s.user)
  // An imported product can carry the flag abroad, where nobody pays the courier in cash.
  const cod = useStoreIsIndia() && isCodAllowed
  const [showAllVariants, setShowAllVariants] = useState(false)
  const [showAllSubs, setShowAllSubs] = useState(false)
  const [edd, setEdd] = useState<string | null>(null)
  const [addresses, setAddresses] = useState<Address[]>([])
  const [selectedPin, setSelectedPin] = useState<string | null>(null)
  const [showAddressPicker, setShowAddressPicker] = useState(false)
  // The picked variant / sub-variant adds its own days (and a once-per-line charge) to the product's.
  const option = optionDelivery(p.selectedVariant, p.selectedSubVariant)
  const eddDays = extraDeliveryDays + option.extraDays

  useEffect(() => {
    let live = true
    if (!user) {
      resolveEdd(false, handlingDays, eddDays).then(v => {
        if (live && v) setEdd(v)
      })
      return () => {
        live = false
      }
    }
    listAddresses()
      .then(list => {
        if (!live) return null
        setAddresses(list)
        setSelectedPin(list.find(a => a.is_default)?.postal_code ?? list[0]?.postal_code ?? null)
        return resolveEdd(true, handlingDays, eddDays)
      })
      .then(v => {
        if (live && v) setEdd(v)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [user])

  const pickAddress = (pin: string) => {
    setSelectedPin(pin)
    setShowAddressPicker(false)
    // Abroad the picked address's country finds the zone that dates it.
    const region = currentRegion()
    const picked = region.isIndia ? null : addresses.find(a => a.postal_code === pin)
    getEddForPin(pin, handlingDays, eddDays, picked ? addressCountry(picked, region.country) : null).then(v => {
      if (v) setEdd(v)
    })
  }

  const optionInit = useRef(true)
  useEffect(() => {
    if (optionInit.current) {
      optionInit.current = false
      return
    }
    if (selectedPin) pickAddress(selectedPin)
    else
      resolveEdd(!!user, handlingDays, eddDays).then(v => {
        if (v) setEdd(v)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eddDays])

  const storeType = p.variants.find(v => v.variant_type)?.variant_type || p.storeVariantType
  const selectType = storeType ? tr('variant.select', { type: storeType }) : tr('variant.selectDefault')
  const selectLabel = p.hasMultipleModes
    ? p.selectedMode === 'unit'
      ? selectType
      : p.selectedMode === 'weight'
        ? tr('variant.selectWeight')
        : tr('variant.selectLength')
    : selectType
  const subs = p.selectedVariant?.sub_variants ?? []
  const unitLabel = p.effectiveUnitLabel
  const disabledBase = !p.isActive || p.effectiveStock === 0 || p.isPreLaunch || p.isDiscontinued

  return (
    <View className="gap-4">
      {p.hasVariants ? (
        <View ref={optionsRef} collapsable={false} className="gap-3">
          {p.hasMultipleModes ? (
            <View>
              <Text className="mb-2 text-sm font-medium text-foreground-secondary">{tr('variant.buyBy')}</Text>
              <ChipGroup>
                {p.pricingTypes.map(pt => (
                  <Chip key={pt} label={MODE_LABELS[pt] || pt} selected={p.selectedMode === pt} onPress={() => p.setSelectedMode(pt)} />
                ))}
              </ChipGroup>
            </View>
          ) : null}

          <View>
            <Text className="mb-2 text-sm font-medium text-foreground-secondary">{selectLabel}</Text>
            <OptionChips
              options={p.modeVariants.map(v => ({ id: v.id, name: v.variant_name, stock_status: v.stock_status }))}
              selectedId={p.selectedVariantId}
              onSelect={p.setSelectedVariantId}
              showAll={showAllVariants}
              onToggle={() => setShowAllVariants(s => !s)}
            />
          </View>

          {subs.length > 0 ? (
            <View>
              <Text className="mb-2 text-sm font-medium text-foreground-secondary">
                {p.subVariantType ? tr('variant.select', { type: p.subVariantType }) : tr('variant.selectSub')}
              </Text>
              <OptionChips
                options={subs.map(s => ({ id: s.id, name: s.sub_variant_name, stock_status: s.stock_status }))}
                selectedId={p.selectedSubVariantId}
                onSelect={p.setSelectedSubVariantId}
                showAll={showAllSubs}
                onToggle={() => setShowAllSubs(s => !s)}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Price block: big price per base unit, selling-unit line, total, savings, tax note. */}
      <View className="rounded-field bg-surface p-5">
        <View className="mb-1 flex-row flex-wrap items-baseline gap-2">
          <Text className="text-4xl font-bold text-primary-600 dark:text-primary-400">{money(p.effectivePrice)}</Text>
          {p.showPerUnit ? <Text className="text-sm text-foreground-secondary">/ {unitText(p.perUnitLabel)}</Text> : null}
          {p.effectiveMrp && p.effectiveMrp > p.effectivePrice ? (
            <Text className="text-xl text-foreground-muted line-through">{money(p.effectiveMrp)}</Text>
          ) : null}
        </View>
        {announcesReduction(p.effectivePrice, p.effectiveMrp, p.discountPct) ? <PriorPriceText prior={p.priorPrice} className="mb-2" /> : null}
        {p.showPerBasePrice ? (
          <Text className="mb-1 text-base font-semibold text-foreground">
            {money(p.effectivePrice * p.unitFactor)} / {unitText(unitLabel)}
            <Text className="text-xs font-normal text-foreground-muted">
              {'  '}(1 {unitText(unitLabel)} = {p.unitFactor} {unitText(p.baseUnitLabel ?? unitLabel)} × {money(p.effectivePrice)})
            </Text>
          </Text>
        ) : null}
        <View className="mb-2 flex-row flex-wrap items-center gap-2">
          <Text className="text-sm text-foreground-secondary">
            {tr('price.total', { quantity: p.quantity, unit: unitText(unitLabel) })}
          </Text>
          <Text className="text-base font-semibold text-foreground">{money(p.effectivePrice * p.unitFactor * p.quantity)}</Text>
        </View>
        {p.mrpDiscount > 0 ? (
          <View className="mb-2 flex-row flex-wrap items-center gap-2">
            {p.businessPct > 0 ? <Badge label={tr('price.businessOff', { percent: p.businessPct })} tone="brand" /> : null}
            <Badge label={tr('price.off', { percent: p.mrpDiscount })} tone="accent" />
            <Text className="text-sm text-foreground-secondary">
              {tr('price.youSave', { amount: money((p.effectiveMrp! - p.effectivePrice) * p.unitFactor * p.quantity) })}
            </Text>
          </View>
        ) : null}
        {gstEnabled ? (
          <Text className="text-xs text-foreground-muted">
            {p.gstPercentage ? tr('price.inclTaxesGst', { rate: p.gstPercentage }) : tr('price.inclTaxes')}
          </Text>
        ) : null}
        <TaxNote onTop digital={!delivered} className="text-xs text-foreground-muted" />
      </View>

      <View>
        <View className="mb-2 flex-row items-center justify-between gap-4">
          <Text className="text-sm font-medium text-foreground-secondary">
            {unitLabel && p.effectiveUnitKey !== 'unit' ? tr('quantity.labelUnit', { unit: unitText(unitLabel) }) : tr('quantity.label')}
          </Text>
          <View className="shrink items-end">
            {p.effectiveStock > 0 ? (
              <View className="flex-row flex-wrap items-center justify-end gap-2">
                <View className="flex-row items-center gap-1.5">
                  <CircleCheck size={20} color={status.success} />
                  <Text className="font-semibold text-green-700 dark:text-green-400">{tr('stock.in')}</Text>
                </View>
                {cod ? <Badge label="COD" tone="warning" size="sm" /> : null}
              </View>
            ) : (
              <View className="flex-row items-center justify-end gap-2">
                <CircleX size={20} color={status.danger} />
                <Text className="font-semibold text-red-700 dark:text-red-400">{tr('stock.out')}</Text>
              </View>
            )}
            {edd && p.effectiveStock > 0 ? (
              <Text className="text-right text-xs text-foreground-secondary">
                {trDelivery.rich('deliverBy', {
                  date: shortDate(edd),
                  strong: chunks => <Text className="font-medium text-foreground">{chunks}</Text>,
                })}
                {user && selectedPin ? (
                  <>
                    {' · '}
                    <Text className="font-medium">{selectedPin}</Text>
                    {addresses.length > 0 ? (
                      <Text onPress={() => setShowAddressPicker(true)} accessibilityRole="link" className="font-semibold text-accent-600 dark:text-accent-400">
                        {' '}{trDelivery('change')}
                      </Text>
                    ) : null}
                  </>
                ) : null}
              </Text>
            ) : null}
            {p.effectiveStock > 0 && !digital && option.extraDays > 0 ? (
              <Text className="text-right text-xs text-foreground-secondary">{trDelivery('option.shipsLater', { days: option.extraDays })}</Text>
            ) : null}
            {p.effectiveStock > 0 && !digital && option.extraCharge > 0 ? (
              <Text className="text-right text-xs text-foreground-secondary">{trDelivery('option.extraCharge', { amount: inr(option.extraCharge) })}</Text>
            ) : null}
          </View>
        </View>

        <ModalSheet open={showAddressPicker} onClose={() => setShowAddressPicker(false)} title={trDelivery('deliverTo')}>
          <View className="-mx-5">
            {addresses.map((a, i) => (
              <ListRow
                key={a.id ?? i}
                title={a.full_name}
                subtitle={addressCountry(a, currentRegion().country) === 'IN' ? `${a.city}, ${a.state} – ${a.postal_code}` : townLine(a, currentRegion().country)}
                trailing={a.postal_code === selectedPin ? <Check size={18} strokeWidth={2.5} color={t.accent500} /> : null}
                chevron={false}
                onPress={() => pickAddress(a.postal_code)}
              />
            ))}
          </View>
        </ModalSheet>

        {!digital ? (
          <View className="gap-1">
            <QuantityInput
              dimension={p.dimension}
              quantity={p.quantity}
              quantityRaw={p.quantityRaw}
              unitLabel={unitLabel}
              effectiveStock={p.effectiveStock}
              qtyStep={p.qtyStep}
              qtyMin={p.qtyMin}
              qtyMax={p.qtyMax}
              onChange={p.setQty}
            />
            <InCartQtyHint cap={p.cartCap} unitLabel={unitLabel} adding={p.quantity} />
          </View>
        ) : null}
      </View>

      {p.isPreLaunch && launchDate ? (
        <View className="rounded-field bg-amber-50 px-4 py-3 dark:bg-amber-900/20">
          <Text className="text-sm font-medium text-amber-600 dark:text-amber-400">
            {tr('comingSoon', { date: fmtDate(launchDate, { day: 'numeric', month: 'short', year: 'numeric' }) })}
          </Text>
        </View>
      ) : null}
      {p.isDiscontinued ? (
        <View className="rounded-field bg-surface-secondary px-4 py-3">
          <Text className="text-sm font-medium text-foreground-muted">{tr('discontinued')}</Text>
        </View>
      ) : null}

      <View ref={buyRef} collapsable={false} className="gap-3">
        {alreadyOwned ? (
          <Button label={tr('openVault')} onPress={() => Linking.openURL(vaultUrl || `${SITE_URL}/api/vault/handoff`)} />
        ) : (
          <>
            <Button
              label={tr('buyNow')}
              icon={Zap}
              loading={p.isBuyingNow}
              loadingLabel={tr('processing')}
              disabled={disabledBase}
              haptics
              onPress={p.handleBuyNow}
            />
            {!digital ? (
              <Button
                label={p.cartCap.full ? tr('cart.maxInCart') : tr('cart.add')}
                icon={ShoppingCart}
                variant="outline"
                loading={p.isAddingToCart}
                loadingLabel={tr('cart.adding')}
                disabled={disabledBase || p.addBlocked}
                haptics
                onPress={p.handleAddToCart}
              />
            ) : null}
            {p.inCart && !digital ? <Button label={tr('cart.view')} icon={ShoppingCart} variant="ghost" size="md" onPress={() => router.push('/(tabs)/cart')} /> : null}
            {onRequestQuote && !digital ? <Button label={tr('requestQuote')} icon={FileText} variant="outline" onPress={onRequestQuote} /> : null}
          </>
        )}
      </View>
    </View>
  )
}
