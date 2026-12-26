import { useTranslations } from 'next-intl'
import { unitsInForce } from '@jeffi/api-contracts/src/selling-units'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useUnitWords } from '@/hooks/useUnitWords'
import type { ProductUnitRow } from '@/lib/catalog/option-units'
import { Field } from '@/components/admin/kit'
import { FieldGrid, Row } from './CollapsibleCard'
import { deriveSellableItems, monthlyEquivalentLabel, pickSubscriptionPrice, subscriptionSavingsPct, type SellableItem } from '@/lib/subscriptions/sellable'
import { SUBSCRIPTION_INTERVALS, SUBSCRIPTION_INTERVAL_LABELS, isSubscriptionInterval } from '@/lib/subscriptions/intervals'
import { variantSubsShown } from './product-view'
import Ltr from '@/components/ui/Ltr'

export function SubscriptionDetails({ p, variants }: { p: any; variants: any[] }) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const words = useUnitWords()
  // Prices are for one piece; beneath stands what the shop bills when it sells them by the pack.
  const perPack = (it: SellableItem, price: number | null) => {
    const sum = p.is_digital ? null : words.packPrice(unitsInForce<ProductUnitRow>(p.product_units ?? [], it.variantId, it.subVariantId)[0], price)
    return sum && <span className="block text-[10px] text-foreground-secondary">{sum}</span>
  }
  const intervals: string[] = Array.isArray(p.subscription_intervals) ? p.subscription_intervals : []
  const offered = SUBSCRIPTION_INTERVALS.filter(i => intervals.includes(i))
  const subsByVariant: Record<string, any[]> = {}
  for (const v of variants) subsByVariant[String(v.id)] = variantSubsShown(v)
  const items = deriveSellableItems({
    hasVariants: !!p.has_variants,
    product: {
      name: p.name,
      sku: p.sku,
      price: p.base_price,
      subscription_price: p.subscription_price,
      subscription_prices: p.subscription_prices,
    },
    variants: variants.map(v => ({
      ...v,
      sub_variant_type_on: variantSubsShown(v).length > 0,
    })),
    subVariantsByVariant: subsByVariant,
  })
  return (
    <div className="space-y-3">
      <FieldGrid>
        <Row
          label={t('products.view.subscription.billingIntervals')}
          wide
          value={intervals.map(i => (isSubscriptionInterval(i) ? SUBSCRIPTION_INTERVAL_LABELS[i] : i)).join(', ') || '—'}
        />
        <Field label={t('products.view.subscription.billingCycles')} value={p.subscription_total_cycles ?? t('products.view.subscription.untilCancelled')} />
        <Field label={t('products.view.subscription.minimumCycles')} value={p.subscription_min_cycles ?? '—'} />
      </FieldGrid>
      <div className="overflow-x-auto">
        <table className="table-stack w-full text-xs tabular-nums">
          <thead>
            <tr className="text-foreground-muted">
              <th className="py-1.5 pe-2 text-start font-semibold">{t('products.view.subscription.item')}</th>
              <th className="py-1.5 px-2 text-end font-semibold">{t('products.view.subscription.oneTime')}</th>
              {offered.map(iv => (
                <th key={iv} className="py-1.5 px-2 text-end font-semibold">
                  {SUBSCRIPTION_INTERVAL_LABELS[iv]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {items.map(it => (
              <tr key={it.key}>
                <td className="py-1.5 pe-2 text-foreground">
                  {it.name}
                  {it.sku && <span className="block break-all font-mono text-[10px] text-foreground-muted"><Ltr>{it.sku}</Ltr></span>}
                </td>
                <td data-label={t('products.view.subscription.oneTime')} className="py-1.5 px-2 text-end text-foreground">{it.oneTimePrice != null ? f.money(it.oneTimePrice) : '—'}{perPack(it, it.oneTimePrice)}</td>
                {offered.map(iv => {
                  const sub = pickSubscriptionPrice(it.subscriptionPrices, it.subscriptionPrice, iv)
                  const pct = sub != null && it.oneTimePrice != null ? subscriptionSavingsPct(it.oneTimePrice, sub) : 0
                  const perMonth = sub != null ? monthlyEquivalentLabel(iv, sub) : null
                  return (
                    <td key={iv} data-label={SUBSCRIPTION_INTERVAL_LABELS[iv]} className="py-1.5 px-2 text-end text-foreground" data-testid={`sub-price-${iv}`}>
                      {sub != null ? f.money(sub) : <span className="text-foreground-muted">{t('products.view.subscription.sameAsOneTime')}</span>}
                      {sub != null && perPack(it, sub)}
                      {(perMonth || pct > 0) && (
                        <span className="block text-[10px] text-foreground-muted">
                          {[perMonth, pct > 0 ? t('products.view.pctOff', { pct }) : null].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
