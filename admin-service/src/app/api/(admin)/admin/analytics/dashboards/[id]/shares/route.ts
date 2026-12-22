import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { MAX_SHARES, getDashboard, getShares, setShares, teamMembers } from '@/lib/dashboards/store'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Who a dashboard is shared with by name, and the team members it could be shared with. Owner only.
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'dashboard:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const t = await getTranslations('admin.analytics')
  if (!UUID.test(id)) return NextResponse.json({ error: t('api.notFound') }, { status: 404 })
  try {
    const doc = await getDashboard(id, admin.adminId)
    if (!doc) return NextResponse.json({ error: t('api.notFound') }, { status: 404 })
    if (!doc.mine) return NextResponse.json({ error: t('api.forbidden') }, { status: 403 })
    const [shares, members] = await Promise.all([getShares(id), teamMembers(admin.adminId)])
    return NextResponse.json({ shares, members, teamAccess: doc.teamAccess })
  } catch (err) {
    console.error('[analytics] shares', err)
    return NextResponse.json({ error: t('api.loadFailed') }, { status: 500 })
  }
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'dashboard:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const t = await getTranslations('admin.analytics')
  if (!UUID.test(id)) return NextResponse.json({ error: t('api.notFound') }, { status: 404 })
  const body = await request.json().catch(() => null)
  if (!Array.isArray(body?.shares) || body.shares.length > MAX_SHARES) return NextResponse.json({ error: t('api.badRequest') }, { status: 400 })
  const shares: { adminId: string; access: 'view' | 'edit' }[] = []
  for (const s of body.shares) {
    if (!s || typeof s.adminId !== 'string' || !UUID.test(s.adminId) || (s.access !== 'view' && s.access !== 'edit')) {
      return NextResponse.json({ error: t('api.badRequest') }, { status: 400 })
    }
    if (s.adminId !== admin.adminId) shares.push({ adminId: s.adminId, access: s.access })
  }
  try {
    const doc = await getDashboard(id, admin.adminId)
    if (!doc) return NextResponse.json({ error: t('api.notFound') }, { status: 404 })
    if (!doc.mine) return NextResponse.json({ error: t('api.forbidden') }, { status: 403 })
    await setShares(id, shares)
    return NextResponse.json({ shares: await getShares(id) })
  } catch (err) {
    console.error('[analytics] set shares', err)
    return NextResponse.json({ error: t('api.saveFailed') }, { status: 500 })
  }
}
