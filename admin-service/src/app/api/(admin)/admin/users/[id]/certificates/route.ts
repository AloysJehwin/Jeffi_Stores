import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { requireStepUp } from '@/lib/auth/account-security'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { certLabel, issueAdminCertificate, liveCertCount, MAX_LIVE_CERTS } from '@/lib/auth/admin-certificates'
import { sendCertInviteEmail } from '@/lib/email'
import { certPortalUrl } from '@/lib/tenancy/cert-delivery'

export const dynamic = 'force-dynamic'

// Issue another certificate to a member, for another device. Their existing certificates stay live.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin || !hasScope(admin.role, admin.scopes, 'team:write')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 403 })
    }
    const stepUp = await requireStepUp(request, admin, 'team')
    if (stepUp) return stepUp

    const { id } = await params
    const t = await getTranslations('admin.core')
    const body = await request.json().catch(() => null)
    const label = certLabel(body?.label)
    if (!label) return NextResponse.json({ error: t('api.users.certLabelInvalid') }, { status: 400 })

    const target = await queryOne<{ role: string; is_active: boolean; email: string; name: string }>(
      `SELECT a.role, a.is_active, u.email,
              COALESCE(NULLIF(TRIM(u.first_name || ' ' || u.last_name), ''), u.email) AS name
         FROM admins a
         JOIN users u ON u.id = a.user_id
        WHERE a.id = $1 AND a.role IS DISTINCT FROM 'service_account'`,
      [id]
    )
    if (!target) return NextResponse.json({ error: t('api.common.adminNotFound') }, { status: 404 })
    if (target.is_active === false) return NextResponse.json({ error: t('api.users.certInactive') }, { status: 409 })
    if ((await liveCertCount(id)) >= MAX_LIVE_CERTS)
      return NextResponse.json({ error: t('api.users.certLimit', { max: MAX_LIVE_CERTS }) }, { status: 409 })

    const cert = await issueAdminCertificate({ adminId: id, email: target.email, role: target.role, label })
    // Portal-only (#487): an invite to download it once; the p12 and its password never reach the browser.
    const mail = await sendCertInviteEmail(target.email, target.name, target.role)

    return NextResponse.json({
      success: true,
      emailSent: mail.success,
      portalUrl: certPortalUrl(),
      certificate: { id: cert.id, label, serialNumber: cert.serialNumber, expiresAt: cert.expiresAt.toISOString() },
    })
  } catch (err: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || t('api.common.serverError') }, { status: 500 })
  }
}
