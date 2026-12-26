import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import https from 'https'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { zoneServiceability } from '@/lib/shipping/zone-check'
import { checkoutServiceability } from '@/lib/shipping/serviceability'
import { enabledProviders } from '@/lib/shipping/providers'

export const dynamic = 'force-dynamic'

function httpsGet(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    https
      .get(url, { signal: AbortSignal.timeout(5000) }, res => {
        let data = ''
        res.on('data', chunk => {
          data += chunk
        })
        res.on('end', () => resolve(data))
        res.on('error', reject)
      })
      .on('error', reject)
  })
}

/** What India Post calls the PIN: '' when there is none like it, null when it can't be asked. */
async function placeOf(pincode: string): Promise<string | null> {
  try {
    const entry = JSON.parse(await httpsGet(`https://api.postalpincode.in/pincode/${pincode}`))?.[0]
    if (!entry || entry.Status !== 'Success' || !entry.PostOffice?.length) return ''
    const { Name, District, State } = entry.PostOffice[0]
    return [...new Set([Name, District, State].map(s => String(s ?? '').trim()).filter(Boolean))].join(', ')
  } catch {
    return null
  }
}

export async function GET(req: NextRequest) {
  const t = await getTranslations('checkout')
  const params = new URL(req.url).searchParams
  const pincode = params.get('pincode') ?? ''

  // Outside India the store's zones answer for the postcode and country (the store's own by default); India Post knows
  // nothing there.
  if (!(await getStoreRegion().catch(() => INDIA_REGION)).isIndia) {
    const zoned = await zoneServiceability(params.get('postcode') ?? pincode, params.get('country'))
    if (zoned?.serviceable) return NextResponse.json({ serviceable: true, message: t('zones.deliversHere') })
    return NextResponse.json({ serviceable: false, message: zoned?.miss === 'area' ? t('zones.areaNotServed') : t('zones.countryNotServed') })
  }

  if (!/^\d{6}$/.test(pincode)) {
    return NextResponse.json({ serviceable: false, message: t('errors.shipping.enterPin') })
  }

  // The store's courier decides, as at the checkout; India Post only names the place.
  const [place, service] = await Promise.all([placeOf(pincode), checkoutServiceability(pincode).catch(() => null)])
  const no = (message: string) => NextResponse.json({ serviceable: false, message })
  if (place === '') return no(t('errors.shipping.pinNotFound'))
  if (service?.serviceable)
    return NextResponse.json({ serviceable: true, message: t('errors.shipping.deliveryAvailable', { location: place ?? pincode }) })
  if ((await enabledProviders().catch(() => null))?.length === 0) return no(t('checkoutScreen.noCourier'))
  return no(!service || service.error ? t('errors.shipping.checkFailed') : t('checkoutScreen.notServiceable'))
}
