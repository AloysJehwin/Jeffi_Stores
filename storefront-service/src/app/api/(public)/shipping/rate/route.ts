import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { parseBody, zIndianPin, zCurrency, zPostal } from '@/lib/shared/validate'
import { computeShippingRate } from '@/lib/shipping/shipping-rate'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { addressFormat, countryCodeFor } from '@/lib/shared/address-formats'
import { withApiErrors } from '@storefront/lib/api-messages'

const postSchema = z.object({
  destinationPin: zIndianPin,
  cartItems: z.array(z.unknown()).min(1, 'cartItems must have at least one item'),
  subtotal: zCurrency.optional(),
})
const abroadSchema = z.object({ cartItems: z.array(z.unknown()).min(1, 'cartItems must have at least one item'), subtotal: zCurrency.optional() })

async function post(request: NextRequest) {
  const t = await getTranslations('checkout')
  try {
    const { destinationPin, cartItems, subtotal, isCod, country } = await request.json()

    const region = await getStoreRegion().catch(() => INDIA_REGION)
    if (!region.isIndia) {
      // Outside India destinationPin is any postcode, checked for the address's country (the store's own when none is
      // sent), and the store's zones price it. A country whose addresses may leave it out is priced without one.
      const destination = country == null || country === '' ? region.country : countryCodeFor(String(country))
      if (!destination) return NextResponse.json({ error: t('zones.invalidCountry') }, { status: 400 })
      const raw = String(destinationPin ?? '').trim()
      const postcode = raw === '' && !addressFormat(destination).required.includes('postcode') ? { success: true as const, data: '' } : zPostal(destination).safeParse(raw)
      if (!postcode.success) return NextResponse.json({ error: t('zones.invalidPostcode') }, { status: 400 })
      const abroad = parseBody(abroadSchema, { cartItems, subtotal })
      if (!abroad.ok) return abroad.response
      return NextResponse.json(await computeShippingRate({ destinationPin: postcode.data, country: destination, cartItems, subtotal, isCod }))
    }

    if (!destinationPin || !/^\d{6}$/.test(destinationPin)) {
      return NextResponse.json({ error: t('errors.shipping.invalidDestination') }, { status: 400 })
    }

    const parsed = parseBody(postSchema, { destinationPin, cartItems, subtotal })
    if (!parsed.ok) return parsed.response

    const result = await computeShippingRate({ destinationPin, cartItems, subtotal, isCod })
    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof Error && err.message === 'No valid cart items') {
      return NextResponse.json({ error: t('errors.shipping.noItems') }, { status: 400 })
    }
    return NextResponse.json({ error: t('errors.checkout.serverError') }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
