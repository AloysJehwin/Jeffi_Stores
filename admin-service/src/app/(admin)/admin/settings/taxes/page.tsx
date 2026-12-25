import { notFound } from 'next/navigation'
import { REGION_KEYS } from '@jeffi/i18n'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { queryMany } from '@/lib/shared/db'
import { loadTaxRates } from '@/lib/tax/order-tax'
import TaxesClient from './TaxesClient'

export const dynamic = 'force-dynamic'

// The tax a store outside India charges; an Indian store charges GST and never sees the page.
export default async function TaxesPage() {
  const region = await getStoreRegion()
  if (region.isIndia) notFound()
  // Read as stored: the region leaves out how prices are meant while no tax is charged.
  const [rates, rows] = await Promise.all([
    loadTaxRates(),
    queryMany<{ key: string; value: string | null }>(`SELECT key, value FROM site_settings WHERE key = ANY($1)`, [['business_vat_id', REGION_KEYS.pricesIncludeTax]]),
  ])
  const stored = new Map(rows.map(r => [r.key, r.value?.trim() ?? '']))
  const included = stored.get(REGION_KEYS.pricesIncludeTax)
  return (
    <TaxesClient
      initialRates={rates}
      charge={region.taxRegime === 'simple'}
      pricesIncludeTax={included ? included === 'true' : undefined}
      storeCountry={region.country}
      taxId={stored.get('business_vat_id') ?? ''}
    />
  )
}
