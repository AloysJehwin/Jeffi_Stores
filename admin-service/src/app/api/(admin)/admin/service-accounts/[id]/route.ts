import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query, queryOne } from '@/lib/shared/db'
import { revokeServiceAccountKeys } from '@/lib/auth/api-tokens'
import { resolveRequestTenantId } from '@/lib/tenancy/request-tenant'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'service_accounts:read')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }

  const { id } = await params
  const sa = await queryOne(
    `SELECT id, name, common_name, allowed_scopes, is_revoked, revoked_at,
            p12_downloaded, created_at, last_used_at
     FROM service_accounts WHERE id = $1`,
    [id]
  )
  if (!sa) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
  }
  return NextResponse.json(sa)
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'service_accounts:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }

  const { id } = await params
  const existing = await queryOne<{ id: string; is_revoked: boolean }>(
    `SELECT id, is_revoked FROM service_accounts WHERE id = $1`,
    [id]
  )
  if (!existing) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
  }
  if (existing.is_revoked) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.serviceAccounts.alreadyRevoked') }, { status: 409 })
  }

  await query(
    `UPDATE service_accounts
     SET is_revoked = true, revoked_at = NOW(), p12_data = NULL, p12_password = NULL
     WHERE id = $1`,
    [id]
  )
  await revokeServiceAccountKeys(await resolveRequestTenantId(), id).catch(() => 0)
  return NextResponse.json({ ok: true })
}
