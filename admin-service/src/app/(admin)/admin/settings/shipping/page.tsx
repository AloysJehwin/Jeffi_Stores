import { notFound } from 'next/navigation'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { loadShippingZones } from '@/lib/shipping/zones-load'
import ShippingZonesClient from './ShippingZonesClient'

export const dynamic = 'force-dynamic'

// Stores outside India price delivery by these zones; an Indian store ships by its carriers and never sees the page.
export default async function ShippingZonesPage() {
  const region = await getStoreRegion()
  if (region.isIndia) notFound()
  const zones = await loadShippingZones()
  return <ShippingZonesClient initialZones={zones} storeCountry={region.country} currency={region.currency} />
}
