import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { checkLayout, checkSettings } from '@/lib/dashboards/layout'
import { deleteDashboard, getDashboard, updateDashboard, type DashboardPatch } from '@/lib/dashboards/store'
import type { DashboardAccess } from '@/lib/dashboards/types'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'dashboard:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const t = await getTranslations('admin.analytics')
  if (!UUID.test(id)) return NextResponse.json({ error: t('api.notFound') }, { status: 404 })
  try {
    const dashboard = await getDashboard(id, admin.adminId)
    if (!dashboard) return NextResponse.json({ error: t('api.notFound') }, { status: 404 })
    return NextResponse.json({ dashboard })
  } catch (err) {
    console.error('[analytics] get dashboard', err)
    return NextResponse.json({ error: t('api.loadFailed') }, { status: 500 })
  }
}

// Owners and editors change content; team access needs the owner and dashboard:write.
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'dashboard:read') // gate: updateDashboard allows owners and editors only
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const t = await getTranslations('admin.analytics')
  if (!UUID.test(id)) return NextResponse.json({ error: t('api.notFound') }, { status: 404 })
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: t('api.badRequest') }, { status: 400 })
  const patch: DashboardPatch = {}
  if ('name' in body) {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name || name.length > 80) return NextResponse.json({ error: t('api.nameLength') }, { status: 400 })
    patch.name = name
  }
  if (typeof body.description === 'string') patch.description = body.description.trim().slice(0, 280)
  if ('layout' in body) {
    const layout = checkLayout(body.layout)
    if (!layout) return NextResponse.json({ error: t('api.badRequest') }, { status: 400 })
    patch.layout = layout
  }
  if ('settings' in body) patch.settings = checkSettings(body.settings)
  if ('teamAccess' in body) {
    if (!(['none', 'view', 'edit'] as DashboardAccess[]).includes(body.teamAccess)) {
      return NextResponse.json({ error: t('api.badRequest') }, { status: 400 })
    }
    if (body.teamAccess !== 'none' && !hasScope(admin.role, admin.scopes, 'dashboard:write')) {
      return NextResponse.json({ error: t('api.noShare') }, { status: 403 })
    }
    patch.teamAccess = body.teamAccess
  }
  try {
    const res = await updateDashboard(id, admin.adminId, patch)
    if (res === 'not_found') return NextResponse.json({ error: t('api.notFound') }, { status: 404 })
    if (res === 'forbidden') return NextResponse.json({ error: t('api.forbidden') }, { status: 403 })
    return NextResponse.json({ dashboard: await getDashboard(id, admin.adminId) })
  } catch (err) {
    console.error('[analytics] update dashboard', err)
    return NextResponse.json({ error: t('api.saveFailed') }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'dashboard:read') // gate: deleteDashboard allows the owner only
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const t = await getTranslations('admin.analytics')
  if (!UUID.test(id)) return NextResponse.json({ error: t('api.notFound') }, { status: 404 })
  try {
    const res = await deleteDashboard(id, admin.adminId)
    if (res === 'not_found') return NextResponse.json({ error: t('api.notFound') }, { status: 404 })
    if (res === 'forbidden') return NextResponse.json({ error: t('api.forbidden') }, { status: 403 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[analytics] delete dashboard', err)
    return NextResponse.json({ error: t('api.saveFailed') }, { status: 500 })
  }
}
