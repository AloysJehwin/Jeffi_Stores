import { NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { requireStepUp, resetAdminFactors } from '@/lib/auth/account-security'
import { query, queryOne } from '@/lib/shared/db'
import { NextRequest } from 'next/server'
import { hasScope, roleMayHold, TEAM_ROLES } from '@/lib/auth/scopes'
import { assignableScopeKeys } from '@/lib/auth/scopes-server'
import { resolveRequestTenantId } from '@/lib/tenancy/request-tenant'
import { revokeAllForPrincipal } from '@/lib/auth/auth-sessions'
import { revokePortalCerts } from '@/lib/tenancy/portal-certs'
import { clearAdminMobile } from '@/lib/auth/admin-mobile'

// Free the admin's drafts for others to claim: all of them, or (scoped) only the types they can
// no longer write. Best effort; the sweep also frees locks held by inactive admins.
async function releaseDrafts(id: string, actorId: string, scoped?: { role: string; scopes: string[] }) {
  try {
    const dl = await import('@/lib/admin/draft-locks')
    const actor = { adminId: actorId }
    if (scoped) await dl.releaseLocksOutOfScope(id, scoped.role, scoped.scopes, actor)
    else await dl.releaseLocksOfAdmin(id, actor)
  } catch {
    /* lock store unavailable */
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin || !hasScope(admin.role, admin.scopes, 'team:write')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 403 })
    }
    const stepUp = await requireStepUp(request, admin, 'team')
    if (stepUp) return stepUp

    const { id } = await params
    const body = await request.json()
    const { scopes, role, is_active, reset_mfa, reset_mobile, idle_timeout_minutes } = body

    // The admin is asked for a number again before their next certificate download.
    if (reset_mobile === true) {
      const target = await queryOne('SELECT id FROM admins WHERE id = $1', [id])
      if (!target) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.common.adminNotFound') }, { status: 404 })
      }
      await clearAdminMobile(await resolveRequestTenantId(), id)
      return NextResponse.json({ success: true })
    }

    // Lost factors: the owner resets them (always behind a fresh confirmation); the admin sets new ones at sign-in.
    if (reset_mfa === true) {
      const confirm = await requireStepUp(request, admin, 'security')
      if (confirm) return confirm
      return await resetAdminFactors(request, admin, id)
    }

    const updates: string[] = []
    const values: any[] = []
    let i = 1

    if (role !== undefined && !(TEAM_ROLES as readonly string[]).includes(role)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.users.invalidRole') }, { status: 400 })
    }
    // Scopes stay within the role the admin will have (roleMayHold); a role change alone drops those above it.
    const current = role !== undefined || scopes !== undefined
      ? await queryOne<{ role: string; scopes: unknown }>('SELECT role, scopes FROM admins WHERE id = $1', [id])
      : null
    const nextRole = String(role ?? current?.role ?? '')

    if (scopes !== undefined) {
      const allowed = await assignableScopeKeys(await resolveRequestTenantId())
      if (!Array.isArray(scopes) || scopes.some((s: string) => !allowed.includes(s) || !roleMayHold(nextRole, s))) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.users.invalidScopes') }, { status: 400 })
      }
      updates.push(`scopes = $${i++}`)
      values.push(JSON.stringify(scopes))
    } else if (role !== undefined && Array.isArray(current?.scopes)) {
      updates.push(`scopes = $${i++}`)
      values.push(JSON.stringify((current!.scopes as string[]).filter(s => roleMayHold(nextRole, s))))
    }

    if (role !== undefined) {
      updates.push(`role = $${i++}`)
      values.push(role)
    }

    if (is_active !== undefined) {
      updates.push(`is_active = $${i++}`)
      values.push(is_active)
    }

    if (idle_timeout_minutes !== undefined) {
      // null clears the per-admin override (falls back to the default); otherwise must be one of
      // the allowed choices.
      const { ADMIN_IDLE_TIMEOUT_CHOICES } = await import('@/lib/auth/auth-sessions')
      if (idle_timeout_minutes !== null && !ADMIN_IDLE_TIMEOUT_CHOICES.includes(idle_timeout_minutes)) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.users.invalidIdleTimeout') }, { status: 400 })
      }
      updates.push(`idle_timeout_minutes = $${i++}`)
      values.push(idle_timeout_minutes)
    }

    if (updates.length === 0) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.noFields') }, { status: 400 })
    }

    values.push(id)
    const updated = await queryOne(
      `UPDATE admins SET ${updates.join(', ')} WHERE id = $${i} RETURNING id, role, scopes, is_active`,
      values
    )

    if (!updated) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.adminNotFound') }, { status: 404 })
    }

    // Role/scopes are snapshotted onto auth_sessions at login; if they changed here the
    // live sessions are stale. Revoke them so the admin re-logs-in with a fresh snapshot.
    // Best-effort: never let a revoke failure break the update response.
    if (role !== undefined || scopes !== undefined) {
      await revokeAllForPrincipal('admin', id).catch(() => {})
    }

    if (is_active === false) {
      const revoked = await query<{ serial_number: string }>(
        `UPDATE admin_certificates SET is_revoked = true, revoked_at = NOW()
          WHERE admin_id = $1 AND is_revoked = false RETURNING serial_number`,
        [id]
      )
      // Mirror into the central portal registry so certificate.jeffistores.in refuses these serials.
      await revokePortalCerts((revoked.rows || []).map(r => r.serial_number))
      await clearAdminMobile(await resolveRequestTenantId(), id).catch(() => {})
      await releaseDrafts(id, admin.adminId)
    } else if (role !== undefined || scopes !== undefined) {
      await releaseDrafts(id, admin.adminId, {
        role: String(updated.role ?? ''),
        scopes: Array.isArray(updated.scopes) ? updated.scopes : [],
      })
    }

    return NextResponse.json({ success: true, admin: updated })
  } catch (err) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.serverError') }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin || !hasScope(admin.role, admin.scopes, 'team:write')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 403 })
    }
    const stepUp = await requireStepUp(request, admin, 'team')
    if (stepUp) return stepUp

    const { id } = await params

    if (id === admin.adminId) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.users.deleteSelf') }, { status: 400 })
    }

    // Read the serials before the hard delete so the central registry can be revoked for them —
    // otherwise a deleted admin's cert stays downloadable from the portal.
    const certRows = await query<{ serial_number: string }>(
      'SELECT serial_number FROM admin_certificates WHERE admin_id = $1',
      [id]
    )
    await query('DELETE FROM admin_certificates WHERE admin_id = $1', [id])
    await revokePortalCerts((certRows.rows || []).map(r => r.serial_number))
    // Before the delete: the FK would only null the owner, without a lock event or session cleanup.
    await releaseDrafts(id, admin.adminId)
    await clearAdminMobile(await resolveRequestTenantId(), id).catch(() => {})

    const deleted = await queryOne('DELETE FROM admins WHERE id = $1 RETURNING id, user_id', [id])

    if (!deleted) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.adminNotFound') }, { status: 404 })
    }

    if (deleted.user_id) {
      await query('DELETE FROM users WHERE id = $1', [deleted.user_id])
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.serverError') }, { status: 500 })
  }
}
