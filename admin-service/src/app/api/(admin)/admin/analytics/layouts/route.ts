import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { canUseMeasure } from '@/lib/dashboards/catalog'
import { checkLayout, isAreaKey } from '@/lib/dashboards/layout'
import { deleteLayout, getLayouts, publishLayout, saveLayout } from '@/lib/dashboards/store'

export const dynamic = 'force-dynamic'

/** What the caller may read: the values set on a store layout's card they may not read stay hidden from them. */
const mayRead = (admin: { role: string; scopes: string[] }) => (m: string) => canUseMeasure(admin.role, admin.scopes, m)

// Page-area layouts: each admin's own, plus the store defaults an owner publishes (page_defaults:write).
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, null) // gate: own rows and the store defaults only
  if (admin instanceof NextResponse) return admin
  try {
    const layouts = await getLayouts(admin.adminId, mayRead(admin))
    return NextResponse.json({ ...layouts, canPublish: hasScope(admin.role, admin.scopes, 'page_defaults:write') })
  } catch (err) {
    console.error('[analytics] layouts', err)
    const t = await getTranslations('admin.analytics')
    return NextResponse.json({ error: t('api.loadFailed') }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const admin = await requireAdminScope(request, null) // gate: own row; the store default checks page_defaults:write below
  if (admin instanceof NextResponse) return admin
  const t = await getTranslations('admin.analytics')
  const body = await request.json().catch(() => null)
  const layout = checkLayout(body?.layout)
  if (!isAreaKey(body?.area) || !layout) return NextResponse.json({ error: t('api.badRequest') }, { status: 400 })
  const store = body.store === true
  if (store && !hasScope(admin.role, admin.scopes, 'page_defaults:write')) {
    return NextResponse.json({ error: t('api.noPublish') }, { status: 403 })
  }
  try {
    if (store) await publishLayout(admin.adminId, body.area, layout, mayRead(admin))
    else await saveLayout(admin.adminId, body.area, layout)
    return NextResponse.json({ ok: true, layout })
  } catch (err) {
    console.error('[analytics] save layout', err)
    return NextResponse.json({ error: t('api.saveFailed') }, { status: 500 })
  }
}

// ?area=<key>: back to the default for me; &store=1 removes the store default.
export async function DELETE(request: NextRequest) {
  const admin = await requireAdminScope(request, null) // gate: own row; the store default checks page_defaults:write below
  if (admin instanceof NextResponse) return admin
  const t = await getTranslations('admin.analytics')
  const area = request.nextUrl.searchParams.get('area')
  if (!isAreaKey(area)) return NextResponse.json({ error: t('api.badRequest') }, { status: 400 })
  const store = request.nextUrl.searchParams.get('store') === '1'
  if (store && !hasScope(admin.role, admin.scopes, 'page_defaults:write')) {
    return NextResponse.json({ error: t('api.noPublish') }, { status: 403 })
  }
  try {
    if (store) await publishLayout(admin.adminId, area, null)
    else await deleteLayout(admin.adminId, area)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[analytics] reset layout', err)
    return NextResponse.json({ error: t('api.saveFailed') }, { status: 500 })
  }
}
