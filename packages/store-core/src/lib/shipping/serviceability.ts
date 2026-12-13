import 'server-only'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { checkPincodeServiceability, type PincodeServiceability } from '@/lib/shipping/delhivery'
import { defaultProvider } from '@/lib/shipping/providers'

/** Checkout gate: does the store's default carrier deliver to this pincode (and take COD)? */
export async function checkoutServiceability(pin: string, opts: { cod?: boolean } = {}): Promise<PincodeServiceability> {
  const provider = await defaultProvider()
  if (provider.id === 'delhivery') return checkPincodeServiceability(pin)
  const bv = await getBusinessValues()
  return provider.serviceability(pin, { originPin: bv.delhiveryOriginPincode, cod: !!opts.cod, weightKg: 0.5 })
}
