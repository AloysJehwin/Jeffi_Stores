import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany } from '@/lib/shared/db'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { enabledProviders } from '@/lib/shipping/providers'
import { loadSameDaySettings, saveSameDaySettings } from '@/lib/shipping/same-day'
import { SAME_DAY_DEFAULTS, sameDaySettingsSchema } from '@/lib/shipping/same-day-settings'

export const dynamic = 'force-dynamic'

// Site Controls > Same-day delivery. Settings live in site_settings.same_day_delivery (JSON).

async function gate(request: NextRequest): Promise<NextResponse | null> {
  const admin = await authenticateAdmin(request)
  const t = await getTranslations('admin.core')
  if (!admin) return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'settings:write')) return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  return null
}

type WarehouseOption = { id: string; name: string; pincode: string | null; is_default: boolean; delhivery_synced: boolean }

async function warehouseOptions(): Promise<WarehouseOption[]> {
  return queryMany<WarehouseOption>(
    `SELECT w.id, w.name, w.pincode, w.is_default,
            EXISTS (SELECT 1 FROM warehouse_provider_locations l
                     WHERE l.warehouse_id = w.id AND l.provider = 'delhivery' AND l.status = 'synced') AS delhivery_synced
       FROM warehouses w WHERE w.is_active ORDER BY w.is_default DESC, w.name`
  ).catch(() => [])
}

export async function GET(request: NextRequest) {
  const denied = await gate(request)
  if (denied) return denied
  const tenantId = (await resolveTenantId()) ?? undefined
  const [settings, warehouses, carriers] = await Promise.all([
    loadSameDaySettings(),
    warehouseOptions(),
    enabledProviders(tenantId).catch(() => []),
  ])
  return NextResponse.json({
    settings,
    defaults: SAME_DAY_DEFAULTS,
    warehouses,
    delhiveryConnected: carriers.some(p => p.id === 'delhivery'),
  })
}

export async function PUT(request: NextRequest) {
  const denied = await gate(request)
  if (denied) return denied
  const t = await getTranslations('admin.core')
  const body = await request.json().catch(() => null)
  const parsed = sameDaySettingsSchema.safeParse(body?.settings)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || t('api.sameDay.invalidSettings') }, { status: 400 })
  }
  const s = parsed.data
  if (s.warehouseId && !(await warehouseOptions()).some(w => w.id === s.warehouseId)) {
    return NextResponse.json({ error: t('api.sameDay.unknownWarehouse') }, { status: 400 })
  }
  await saveSameDaySettings(s)
  return NextResponse.json({ ok: true, settings: s })
}
