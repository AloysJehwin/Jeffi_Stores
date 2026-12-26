import { NextRequest, NextResponse } from 'next/server'
import { resolveCheckoutEdd } from '@/lib/shipping/edd-resolve'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { isCountryCode } from '@/lib/shared/address-formats'

// Product cards, product pages and the checkout preview all resolve their EDD here, with the same
// resolveCheckoutEdd + store settings the order-commit paths use.
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const pin = sp.get('pin') ?? ''
  const handling = parseInt(sp.get('handlingDays') ?? '')
  const extraDays = parseInt(sp.get('extraDays') ?? '0') || 0
  // Abroad the address's zone dates it: only a two-letter country code is taken.
  const country = sp.get('country')
  const store = await getBusinessValues().catch(() => null)
  const edd = await resolveCheckoutEdd({
    pin,
    store,
    handlingDays: Number.isFinite(handling) ? handling : undefined,
    extraDays,
    country: isCountryCode(country) ? country.trim().toUpperCase() : undefined,
  })
  return NextResponse.json({ edd })
}
