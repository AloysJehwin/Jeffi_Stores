import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { markRead, markAllRead } from '@/lib/shared/admin-notify'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    if (body?.all === true) {
      await markAllRead(admin.adminId)
    } else if (Array.isArray(body?.ids)) {
      await markRead(body.ids.filter((id: unknown) => typeof id === 'string'))
    } else {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.notifications.idsOrAll') }, { status: 400 })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[notifications/read]', err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.failed') }, { status: 500 })
  }
}
