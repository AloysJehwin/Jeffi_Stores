import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { REGION_KEYS, taxAddedAtCheckout } from '@jeffi/i18n'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { invalidateSiteControlsCache } from '@/lib/catalog/site-controls'
import { getStoreRegion, invalidateStoreRegionCache } from '@/lib/region/store-region-server'
import { withTransaction } from '@/lib/shared/db'
import { loadTaxRates } from '@/lib/tax/order-tax'
import { taxesInputSchema } from '@/lib/tax/rates'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { controlPlanePool } from '@/lib/tenant-registry'

export const dynamic = 'force-dynamic'

// Settings > Taxes (lib/tax), for stores outside India: an Indian store charges GST and gets a 404. PUT saves the
// switch, how prices are meant and the whole list of rates. A rate the page never loaded, or one deleted since, means
// someone else saved in between: 409, nothing changes.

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
  const { country, taxRegime, pricesIncludeTax } = await getStoreRegion()
  return NextResponse.json({ country, charge: taxRegime === 'simple', pricesIncludeTax: pricesIncludeTax ?? !taxAddedAtCheckout(country), rates: await loadTaxRates() })
}

const UPSERT = `INSERT INTO tax_rates (id, name, country, region, region_name, tax_class, rate, on_top, on_shipping, sort_order)
  VALUES (COALESCE($1::uuid, public.uuid_generate_v4()), $2, $3, $4, $5, $6, $7, $8, $9, $10)
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, country = EXCLUDED.country, region = EXCLUDED.region, region_name = EXCLUDED.region_name,
    tax_class = EXCLUDED.tax_class, rate = EXCLUDED.rate, on_top = EXCLUDED.on_top, on_shipping = EXCLUDED.on_shipping, sort_order = EXCLUDED.sort_order`

class RatesChanged extends Error {}

export async function PUT(request: NextRequest) {
  const denied = await guard(request, (role, scopes) => hasScope(role, scopes, 'settings:write'))
  if (denied) return denied
  const t = await getTranslations('admin.commerce')
  const parsed = taxesInputSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const code = String(issue?.message ?? '')
    const rate = issue?.path[0] === 'rates' && typeof issue.path[1] === 'number' ? issue.path[1] : null
    const error = t.has(`taxes.errors.${code}`) ? t(`taxes.errors.${code}`) : t('taxes.errors.invalid')
    return NextResponse.json({ error, rate }, { status: 400 })
  }
  const { charge, pricesIncludeTax, rates, loadedIds } = parsed.data
  const regime = charge ? 'simple' : 'none'
  try {
    await withTransaction(async client => {
      // One save at a time; checkouts still read the rates meanwhile.
      await client.query(`LOCK TABLE tax_rates IN EXCLUSIVE MODE`)
      const stored = new Set((await client.query<{ id: string }>(`SELECT id::text AS id FROM tax_rates`)).rows.map(r => r.id))
      const loaded = new Set(loadedIds)
      if ([...stored].some(id => !loaded.has(id)) || rates.some(r => r.id && !stored.has(r.id))) throw new RatesChanged()
      const kept = new Set(rates.flatMap(r => (r.id ? [r.id] : [])))
      const gone = loadedIds.filter(id => !kept.has(id))
      if (gone.length) await client.query(`DELETE FROM tax_rates WHERE id = ANY($1::uuid[])`, [gone])
      for (const [i, r] of rates.entries()) {
        await client.query(UPSERT, [r.id ?? null, r.name, r.country, r.region, r.regionName, r.taxClass, r.rate, r.onTop, r.onShipping, i])
      }
      await client.query(
        `INSERT INTO site_settings (key, value, updated_at)
         SELECT k, v, NOW() FROM unnest($1::text[], $2::text[]) AS s(k, v)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [[REGION_KEYS.taxRegime, REGION_KEYS.pricesIncludeTax], [regime, String(pricesIncludeTax)]]
      )
    })
  } catch (err) {
    if (err instanceof RatesChanged) return NextResponse.json({ error: t('taxes.errors.changed') }, { status: 409 })
    console.error('[taxes] save failed:', err)
    return NextResponse.json({ error: t('taxes.errors.saveFailed') }, { status: 500 })
  }
  invalidateSiteControlsCache()
  invalidateStoreRegionCache()
  // The platform keeps a copy of the store's region and writes it back when staff change the region.
  const tenantId = await resolveTenantId().catch(() => null)
  if (tenantId) {
    await controlPlanePool()
      .query(`UPDATE tenants SET tax_regime = $2, updated_at = now() WHERE id = $1`, [tenantId, regime])
      .catch(err => console.error('[taxes] platform copy failed:', err))
  }
  return NextResponse.json({ charge, pricesIncludeTax, rates: await loadTaxRates() })
}
