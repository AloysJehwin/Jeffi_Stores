import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { requireStepUp } from '@/lib/auth/account-security'
import { hasScope } from '@/lib/auth/scopes'
import { revokeAdminCertificate, signOutAdminSessions } from '@/lib/auth/admin-certificates'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Revoke one of a member's certificates (a lost phone, say). Their other certificates stay live.
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string; certId: string }> }) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin || !hasScope(admin.role, admin.scopes, 'team:write')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 403 })
    }
    const stepUp = await requireStepUp(request, admin, 'team')
    if (stepUp) return stepUp

    const { id, certId } = await params
    const t = await getTranslations('admin.core')
    if (!UUID.test(id) || !UUID.test(certId)) return NextResponse.json({ error: t('api.users.certNotFound') }, { status: 404 })

    const result = await revokeAdminCertificate(id, certId, admin.email || admin.adminId)
    if (!result.ok) {
      return result.reason === 'last_owner_cert'
        ? NextResponse.json({ error: t('api.users.certLastOwner') }, { status: 409 })
        : NextResponse.json({ error: t('api.users.certNotFound') }, { status: 404 })
    }

    // Revoking your own other device keeps this session.
    await signOutAdminSessions(id, id === admin.adminId ? admin.sessionId : null).catch(() => 0)
    return NextResponse.json({ success: true })
  } catch (err) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.serverError') }, { status: 500 })
  }
}
