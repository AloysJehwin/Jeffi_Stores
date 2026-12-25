import { useTranslations } from 'use-intl'
import { useStoreRegion } from '../stores/regionStore'
import { Text } from '../ui'

/** Beside a price of a store abroad that charges its own tax: that it holds the tax, or with `onTop` that checkout adds it. */
export default function TaxNote({ className, onTop = false }: { className?: string; onTop?: boolean }) {
  const t = useTranslations('common.tax')
  const region = useStoreRegion()
  if (region.isIndia || region.taxRegime !== 'simple') return null
  if (region.pricesIncludeTax === false && !onTop) return null
  return <Text className={className}>{region.pricesIncludeTax === false ? t('atCheckout') : t('included')}</Text>
}
