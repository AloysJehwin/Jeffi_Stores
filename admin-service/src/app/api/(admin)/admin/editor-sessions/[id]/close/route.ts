import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { cancelSession, saveSession } from '@/lib/admin/editor-sessions'
import { zUuid } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await authenticateAdmin(req)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }

  const { id } = await params
  if (!zUuid.safeParse(id).success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.editorSessions.invalidId') }, { status: 400 })
  }

  const raw = await req.json().catch(() => null)
  const action = raw?.action
  if (action !== 'save' && action !== 'cancel') {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.editorSessions.actionRequired') }, { status: 400 })
  }

  const ok = action === 'save'
    ? await saveSession(id, admin.adminId)
    : await cancelSession(id, admin.adminId)

  if (!ok) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.editorSessions.closedOrMissing') }, { status: 404 })
  }
  return NextResponse.json({ success: true })
}
