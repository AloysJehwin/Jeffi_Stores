'use client'

import { useTranslations } from 'next-intl'
import { Card } from '@/components/admin/kit'
import SellingUnits from '@/components/admin/SellingUnits'
import type { OptionUnits } from '@/lib/catalog/option-units'
import { pricesDiffer, shownVariants, soldLines } from './product-view'

/** The units the product sells in: said here once when every variant has the same, else on each variant's line in the table. */
export function SellingUnitsCard({ p, units }: { p: any; units: OptionUnits }) {
  const t = useTranslations('admin.commerce')
  if (!units.shared)
    return (
      <Card>
        <p className="text-sm text-foreground-secondary">{t('products.view.units.different')}</p>
      </Card>
    )
  const variants = shownVariants(p)
  return (
    <Card title={t('products.view.sections.sellingUnits')} hint={variants.length ? t('products.view.units.same', { count: variants.length }) : undefined}>
      <SellingUnits
        units={units.units}
        price={p.has_variants ? p.variant_min_price : p.base_price}
        from={pricesDiffer(soldLines(variants))}
        stock={p.has_variants ? null : p.inventory_quantity}
      />
    </Card>
  )
}
