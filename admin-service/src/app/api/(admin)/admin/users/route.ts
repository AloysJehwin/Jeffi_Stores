import { NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { requireStepUp } from '@/lib/auth/account-security'
import { createAdminUser } from '@/lib/auth/auth'
import { issueAdminCertificate } from '@/lib/auth/admin-certificates'
import { sendAdminCertificateEmail } from '@/lib/email'
import { NextRequest } from 'next/server'
import { hasScope, roleMayHold, TEAM_ROLES } from '@/lib/auth/scopes'
import { assignableScopeKeys } from '@/lib/auth/scopes-server'
import { resolveRequestTenantId } from '@/lib/tenancy/request-tenant'

export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin || !hasScope(admin.role, admin.scopes, 'team:write')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 403 })
    }
    const stepUp = await requireStepUp(request, admin, 'team')
    if (stepUp) return stepUp

    const body = await request.json()
    const { email, first_name, last_name, role, scopes } = body

    if (!email || !first_name || !last_name) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.users.missingFields') }, { status: 400 })
    }

    if (role && !(TEAM_ROLES as readonly string[]).includes(role)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.users.roleAdminOrModerator') }, { status: 400 })
    }

    if (scopes && !Array.isArray(scopes)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.users.scopesArray') }, { status: 400 })
    }
    if (scopes) {
      // Not ALL_SCOPE_KEYS: a tenant owner is super_admin, so validating against the platform's
      // full set let them grant control-plane scopes the UI does not offer.
      const allowed = await assignableScopeKeys(await resolveRequestTenantId())
      for (const scope of scopes) {
        if (!allowed.includes(scope) || !roleMayHold(role || 'admin', scope)) {
          const t = await getTranslations('admin.core')
          return NextResponse.json({ error: t('api.users.invalidScope', { scope }) }, { status: 400 })
        }
      }
    }

    const result = await createAdminUser({
      email,
      first_name,
      last_name,
      role: role || 'admin',
      scopes: scopes || [],
    })

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    const cert = await issueAdminCertificate({ adminId: result.admin!.id, email, role: role || 'admin' })

    const emailResult = await sendAdminCertificateEmail(
      email,
      `${first_name} ${last_name}`.trim() || email,
      cert.p12Buffer,
      cert.p12Password,
      cert.serialNumber,
      cert.expiresAt.toISOString(),
      role || 'admin'
    )

    // Portal-only (#487): the p12/password are NEVER returned to the browser; the new admin
    // fetches the cert once from certificate.jeffistores.in. Response carries only non-secret metadata.
    const { certPortalUrl } = await import('@/lib/tenancy/cert-delivery')
    return NextResponse.json({
      success: true,
      emailSent: emailResult.success,
      admin: {
        id: result.admin!.id,
        email,
        role: role || 'admin',
        scopes: scopes || [],
      },
      portalInvite: true,
      portalUrl: certPortalUrl(),
      certificate: {
        serialNumber: cert.serialNumber,
        expiresAt: cert.expiresAt.toISOString(),
      },
    })
  } catch (err: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || t('api.common.serverError') }, { status: 500 })
  }
}
