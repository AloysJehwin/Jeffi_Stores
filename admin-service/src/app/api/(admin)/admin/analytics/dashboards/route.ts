import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { canUseMeasure } from '@/lib/dashboards/catalog'
import { DEFAULT_SETTINGS, checkLayout, checkSettings, isAreaKey } from '@/lib/dashboards/layout'
import { MAX_DASHBOARDS, countDashboards, createDashboard, getDashboard, listDashboards } from '@/lib/dashboards/store'
import { templateByKey } from '@/lib/dashboards/templates'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'

// Analytics dashboards the caller owns or that were shared with them; ?pages=1: the boards of page sections instead.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'dashboard:read')
  if (admin instanceof NextResponse) return admin
  try {
    const pages = request.nextUrl.searchParams.get('pages') === '1'
    const may = (m: string) => canUseMeasure(admin.role, admin.scopes, m)
    return NextResponse.json({ dashboards: await listDashboards(admin.adminId, { pages, may }) })
  } catch (err) {
    console.error('[analytics] list dashboards', err)
    const t = await getTranslations('admin.analytics')
    return NextResponse.json({ error: t('api.loadFailed') }, { status: 500 })
  }
}

// A new dashboard of the caller's own: blank, from a template, or a copy of one they can see. With `area`, a board of
// that page section; a template then keeps only the kinds of cards the section shows (`kind`: KPI tiles or all).
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'dashboard:read') // gate: creates a private dashboard owned by the caller; sharing needs dashboard:write
  if (admin instanceof NextResponse) return admin
  const may = (m: string) => canUseMeasure(admin.role, admin.scopes, m)
  const t = await getTranslations('admin.analytics')
  const body = await request.json().catch(() => null)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > 80) return NextResponse.json({ error: t('api.nameLength') }, { status: 400 })
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 280) : ''
  if (body.area !== undefined && !isAreaKey(body.area)) return NextResponse.json({ error: t('api.badRequest') }, { status: 400 })
  const area: string | undefined = body.area
  const tiles = !!area && body.kind === 'kpis'
  try {
    if ((await countDashboards(admin.adminId)) >= MAX_DASHBOARDS) {
      return NextResponse.json({ error: t('api.limit', { count: MAX_DASHBOARDS }) }, { status: 409 })
    }
    let layout = checkLayout(body.layout) ?? { v: 1 as const, widgets: [] }
    let settings = body.settings ? checkSettings(body.settings) : DEFAULT_SETTINGS
    let templateKey: string | null = null
    if (typeof body.copyOf === 'string') {
      const src = await getDashboard(body.copyOf, admin.adminId, may)
      if (!src) return NextResponse.json({ error: t('api.notFound') }, { status: 404 })
      layout = src.layout
      settings = src.settings
      templateKey = src.templateKey
    } else if (typeof body.template === 'string') {
      const tpl = templateByKey(body.template)
      if (!tpl) return NextResponse.json({ error: t('api.badRequest') }, { status: 400 })
      // Only the widgets whose measures this admin may see, and the store's country has.
      const { isIndia } = await getStoreRegion()
      const fits = (w: (typeof tpl.layout.widgets)[number]) => (!tiles || w.type === 'tile') && (w.series ?? []).every((s) => canUseMeasure(admin.role, admin.scopes, s.measure, isIndia))
      layout = { v: 1, widgets: tpl.layout.widgets.filter(fits) }
      templateKey = tpl.key
    }
    const id = await createDashboard(admin.adminId, { name, description, layout, settings, templateKey, area })
    return NextResponse.json({ dashboard: await getDashboard(id, admin.adminId, may) }, { status: 201 })
  } catch (err) {
    console.error('[analytics] create dashboard', err)
    return NextResponse.json({ error: t('api.saveFailed') }, { status: 500 })
  }
}
