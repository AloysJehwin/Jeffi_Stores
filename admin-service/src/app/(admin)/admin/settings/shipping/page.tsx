import { notFound } from 'next/navigation'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { loadShippingZones } from '@/lib/shipping/zones-load'
import Ship24Card from '@/components/admin/integrations/Ship24Card'
import ShippingZonesClient from './ShippingZonesClient'

export const dynamic = 'force-dynamic'

// Stores outside India price delivery by these zones; an Indian store ships by its carriers and never sees the page.
export default async function ShippingZonesPage() {
  const region = await getStoreRegion()
  if (region.isIndia) notFound()
  const zones = await loadShippingZones()
  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
      <ShippingZonesClient initialZones={zones} storeCountry={region.country} currency={region.currency} />
      <Ship24Card />
    </div>
  )
}
