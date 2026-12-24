import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import https from 'https'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { zoneServiceability } from '@/lib/shipping/zone-check'

export const dynamic = 'force-dynamic'

function httpsGet(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    https
      .get(url, res => {
        let data = ''
        res.on('data', chunk => {
          data += chunk
        })
        res.on('end', () => resolve(data))
      })
      .on('error', reject)
  })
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

  try {
    const raw = await httpsGet(`https://api.postalpincode.in/pincode/${pincode}`)
    const data = JSON.parse(raw)
    const entry = data?.[0]

    if (!entry || entry.Status !== 'Success' || !entry.PostOffice?.length) {
      return NextResponse.json({ serviceable: false, message: t('errors.shipping.pinNotFound') })
    }

    const first = entry.PostOffice[0]
    const location = `${first.Name}, ${first.District}, ${first.State}`
    return NextResponse.json({
      serviceable: true,
      message: t('errors.shipping.deliveryAvailable', { location }),
    })
  } catch {
    return NextResponse.json({ serviceable: false, message: t('errors.shipping.checkFailed') })
  }
}
