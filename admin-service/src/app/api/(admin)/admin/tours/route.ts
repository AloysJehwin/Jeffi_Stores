import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { TOURS, ALL_TOURS, autoStartApplies } from '@/lib/admin/tours'
import { getProgress, setProgress, resetProgress, adminDates } from '@/lib/admin/tours/progress'

export const dynamic = 'force-dynamic'

// Self-service: every handler reads and writes only the signed-in admin's own rows (scope null, like saved views).
const fail = async (key: 'failed' | 'invalidRequest' | 'invalidJson', status: number) => {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t(`api.common.${key}`) }, { status })
}

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, null)
  if (admin instanceof NextResponse) return admin
  try {
    const [progress, dates, controls] = await Promise.all([getProgress(admin.adminId), adminDates(admin.adminId), getSiteControls()])
    const autoStart = autoStartApplies({ enabled: controls.flags.pageToursEnabled, now: new Date(), ...dates })
    return NextResponse.json({ progress, autoStart })
  } catch (err) {
    console.error('[tours] load', err)
    return fail('failed', 500)
  }
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, null)
  if (admin instanceof NextResponse) return admin
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail('invalidJson', 400)
  const { tourId, version, status } = body as Record<string, unknown>
  const known = tourId === ALL_TOURS || TOURS.some(t => t.id === tourId)
  if (
    !known ||
    typeof tourId !== 'string' ||
    !Number.isInteger(version) ||
    (version as number) < 1 ||
    (version as number) > 32767 ||
    (status !== 'completed' && status !== 'dismissed') ||
    (tourId === ALL_TOURS && status !== 'dismissed')
  ) {
    return fail('invalidRequest', 400)
  }
  try {
    await setProgress(admin.adminId, tourId, version as number, status)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[tours] save', err)
    return fail('failed', 500)
  }
}

// Restart all tours: forgets every finished or dismissed tour, and the opt-out.
export async function DELETE(request: NextRequest) {
  const admin = await requireAdminScope(request, null)
  if (admin instanceof NextResponse) return admin
  try {
    await resetProgress(admin.adminId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[tours] reset', err)
    return fail('failed', 500)
  }
}
