import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { listAdminNotifications } from '@/lib/shared/admin-notify'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request, { passive: true })
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { items, unreadCount } = await listAdminNotifications(admin.role, admin.scopes, 30, admin.adminId)
    return NextResponse.json({ items, unreadCount })
  } catch (err) {
    console.error('[notifications]', err)
    return NextResponse.json({ error: await adminApi('failed') }, { status: 500 })
  }
}
