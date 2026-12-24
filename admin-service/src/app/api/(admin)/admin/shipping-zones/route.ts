import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { withTransaction } from '@/lib/shared/db'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { loadShippingZones } from '@/lib/shipping/zones-load'
import { zonesInputSchema } from '@/lib/shipping/zones'

export const dynamic = 'force-dynamic'

// Settings > Shipping zones (lib/shipping/zones), for stores outside India: an Indian store ships by its carriers
// and gets a 404. PUT replaces the whole list in the order sent; a zone left out is deleted.

async function guard(request: NextRequest, allowed: (role: string, scopes: string[]) => boolean): Promise<NextResponse | null> {
  const admin = await authenticateAdmin(request)
  const t = await getTranslations('admin.core')
  if (!admin) return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  if (!allowed(admin.role, admin.scopes)) return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  if ((await getStoreRegion()).isIndia) return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
  return null
}

export async function GET(request: NextRequest) {
  const denied = await guard(request, (role, scopes) => hasScope(role, scopes, 'settings:read'))
  if (denied) return denied
  const { country, currency } = await getStoreRegion()
  return NextResponse.json({ zones: await loadShippingZones(), country, currency })
}

const UPSERT = `INSERT INTO shipping_zones
    (id, name, countries, postcodes, sort_order, base_rate, weight_bands, free_shipping_threshold, transit_days_min, transit_days_max, is_active)
  VALUES (COALESCE($1::uuid, public.uuid_generate_v4()), $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11)
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, countries = EXCLUDED.countries, postcodes = EXCLUDED.postcodes,
    sort_order = EXCLUDED.sort_order, base_rate = EXCLUDED.base_rate, weight_bands = EXCLUDED.weight_bands,
    free_shipping_threshold = EXCLUDED.free_shipping_threshold, transit_days_min = EXCLUDED.transit_days_min,
    transit_days_max = EXCLUDED.transit_days_max, is_active = EXCLUDED.is_active`

export async function PUT(request: NextRequest) {
  const denied = await guard(request, (role, scopes) => hasScope(role, scopes, 'settings:write'))
  if (denied) return denied
  const t = await getTranslations('admin.commerce')
  const parsed = zonesInputSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const code = String(issue?.message ?? '')
    const zone = issue?.path[0] === 'zones' && typeof issue.path[1] === 'number' ? issue.path[1] : null
    const error = t.has(`shippingZones.errors.${code}`) ? t(`shippingZones.errors.${code}`) : t('shippingZones.errors.invalid')
    return NextResponse.json({ error, zone }, { status: 400 })
  }
  const zones = parsed.data.zones
  try {
    await withTransaction(async client => {
      const kept = zones.flatMap(z => (z.id ? [z.id] : []))
      await client.query(`DELETE FROM shipping_zones WHERE NOT (id = ANY($1::uuid[]))`, [kept])
      for (const [i, z] of zones.entries()) {
        const bands = [...z.weightBands].sort((a, b) => a.upToKg - b.upToKg)
        await client.query(UPSERT, [
          z.id ?? null, z.name, z.countries, z.postcodes, i, z.baseRate ?? 0, JSON.stringify(bands),
          z.freeThreshold ?? null, z.transitDaysMin ?? null, z.transitDaysMax ?? null, z.isActive,
        ])
      }
    })
  } catch (err) {
    console.error('[shipping-zones] save failed:', err)
    return NextResponse.json({ error: t('shippingZones.errors.saveFailed') }, { status: 500 })
  }
  return NextResponse.json({ zones: await loadShippingZones() })
}
