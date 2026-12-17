import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope, roleMayHold, ALL_SCOPE_KEYS } from '@/lib/auth/scopes'
import { assignableScopeKeys } from '@/lib/auth/scopes-server'
import { ensureServiceAccountAdmin } from '@/lib/auth/admin-principal'
import { clientInfoFrom, issueServiceAccountKey } from '@/lib/auth/api-tokens'
import { query } from '@/lib/shared/db'
import { listServiceAccounts } from '@/lib/auth/service-accounts-list'
import { generateClientCertificate } from '@/lib/tenancy/certificates'
import { issueTenantAdminCert } from '@/lib/tenancy/tenant-ca'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { resolveRequestTenantId } from '@/lib/tenancy/request-tenant'

export const dynamic = 'force-dynamic'

// Every caller, a service account's certificate included, through the principal (plan-narrowed scopes).
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'service_accounts:read')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }

  return NextResponse.json({ service_accounts: await listServiceAccounts() })
}

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'service_accounts:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }

  let body: { name?: string; allowed_scopes?: string[] }
  try {
    body = await request.json()
  } catch {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.invalidJson') }, { status: 400 })
  }

  const name = (body.name || '').trim()
  if (!name || name.length < 2 || name.length > 80) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.serviceAccounts.nameLength') }, { status: 400 })
  }
  if (!/^[a-z0-9-_]+$/.test(name)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json(
      { error: t('api.serviceAccounts.nameCharacters') },
      { status: 400 }
    )
  }

  if (body.allowed_scopes != null && (!Array.isArray(body.allowed_scopes) || body.allowed_scopes.some(s => typeof s !== 'string'))) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.serviceAccounts.scopesArray') }, { status: 400 })
  }
  const allowedScopes: string[] = [...new Set(body.allowed_scopes ?? [])]
  // Known, sold by this store's plan, and held by the creator: a service account is never wider than its maker.
  const assignable = await assignableScopeKeys(await resolveRequestTenantId())
  // A service account stops at Manager level (roleMayHold).
  const unknown = allowedScopes.filter(s => !ALL_SCOPE_KEYS.includes(s) || !assignable.includes(s) || !roleMayHold('service_account', s))
  if (unknown.length) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.serviceAccounts.invalidScope', { scopes: unknown.join(', ') }) }, { status: 400 })
  }
  const beyond = allowedScopes.filter(s => !hasScope(admin.role, admin.scopes, s))
  if (beyond.length) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.serviceAccounts.scopesNotHeld', { scopes: beyond.join(', ') }) }, { status: 403 })
  }

  const cn = `svc-${name}`

  // Issue from the tenant's own CA on a tenant host (else the service-account cert can't
  // authenticate against the tenant admin's mTLS), platform CA otherwise. Normalise the two
  // issuers' return shapes into { serialNumber, p12Buffer, p12Password }.
  let cert: { serialNumber: string; p12Buffer: Buffer; p12Password: string }
  try {
    const tenant = await resolveTenant().catch(() => null)
    if (tenant?.tenantId) {
      const c = await issueTenantAdminCert({
        tenantId: tenant.tenantId,
        slug: tenant.slug,
        commonName: cn,
        issuedTo: cn,
      })
      cert = { serialNumber: c.serial, p12Buffer: c.p12Buffer, p12Password: c.p12Password }
    } else {
      cert = await generateClientCertificate(cn, 'service-account')
    }
  } catch {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.serviceAccounts.certFailed') }, { status: 500 })
  }

  const { rows } = await query(
    `INSERT INTO service_accounts
       (name, serial_number, common_name, allowed_scopes, p12_data, p12_password, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, name, common_name, allowed_scopes, created_at`,
    [name, cert.serialNumber, cn, allowedScopes, cert.p12Buffer, cert.p12Password, admin.adminId]
  )

  const created = rows[0]
  // Its admins row now; first use creates it otherwise.
  await ensureServiceAccountAdmin({ id: created.id, name: created.name, allowed_scopes: allowedScopes }).catch(() => null)
  // Its API key for the public host (/v1/admin); shown once, like the .p12 password.
  const key = await issueServiceAccountKey({
    tenantId: await resolveRequestTenantId(),
    serviceAccountId: created.id,
    name: created.name,
    host: clientInfoFrom(request).host,
  }).catch(() => null)
  return NextResponse.json(
    {
      id: created.id,
      name: created.name,
      common_name: created.common_name,
      allowed_scopes: created.allowed_scopes,
      created_at: created.created_at,
      p12_password: cert.p12Password,
      download_url: `/api/admin/service-accounts/${created.id}/download`,
      api_key: key?.token ?? null,
      api_key_prefix: key?.prefix ?? null,
    },
    { status: 201, headers: { 'cache-control': 'no-store' } }
  )
}
