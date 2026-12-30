import 'server-only'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { checkPincodeServiceability } from '@/lib/shipping/delhivery'
import { defaultProvider } from '@/lib/shipping/providers'
import { zoneServiceability, type DeliveryCheck } from '@/lib/shipping/zone-check'

export type { DeliveryCheck } from '@/lib/shipping/zone-check'

/** Checkout gate: does the store deliver to this address (and take COD)? Outside India its shipping zones answer for
 *  the address's country; in India its default carrier answers for the pincode, as before. */
export async function checkoutServiceability(pin: string, opts: { cod?: boolean; country?: string | null } = {}): Promise<DeliveryCheck> {
  const zoned = await zoneServiceability(pin, opts.country)
  if (zoned) return zoned
  const provider = await defaultProvider()
  if (provider.id === 'delhivery') return checkPincodeServiceability(pin)
  const bv = await getBusinessValues()
  return provider.serviceability(pin, { originPin: bv.delhiveryOriginPincode, cod: !!opts.cod, weightKg: 0.5 })
}
