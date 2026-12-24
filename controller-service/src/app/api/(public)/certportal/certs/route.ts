import { NextRequest, NextResponse } from 'next/server'
import { controlPlanePool } from '@/lib/tenant-registry'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { verifyPortalToken, PORTAL_COOKIE } from '@/lib/auth/portal-session'
import { certNeedsMobileCheck, inCertStore } from '@controller/lib/auth/cert-mobile'
import { maskMobile } from '@/lib/auth/admin-mobile'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// List the signed-in admin's certificates. Matches strictly on the verified Google email
// (lower(issued_to) = lower(email)); an account with no matching certs gets an empty list. No blob
// or password is returned here — only status, so the list is safe to render.
export async function GET(request: NextRequest) {
  const session = await verifyPortalToken(request.cookies.get(PORTAL_COOKIE)?.value).catch(() => null)
  if (!session) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })

  const { rows } = await controlPlanePool().query(
    `SELECT serial, tenant_id::text, common_name, role, store_name, expires_at, downloaded_at, revoked_at, label
       FROM portal_certs
      WHERE lower(issued_to) = lower($1)
      ORDER BY created_at DESC`,
    [session.email]
  )

  // A certificate that can still be downloaded first needs the admin's mobile number verified in its store, where a code
  // can reach it: not outside India.
  const mobiles = new Map<string, { needsMobile: boolean; mobileHint: string | null }>()
  if (certNeedsMobileCheck())
    for (const r of rows as any[]) {
      if (r.role === 'controller') continue
      const key = r.tenant_id ?? 'platform'
      if (r.downloaded_at || r.revoked_at || mobiles.has(key)) continue
      const m = await inCertStore(r.tenant_id, r.store_name, session.email, async ({ admin, asksMobile }) => ({
        needsMobile: asksMobile && !admin?.mobile_verified_at,
        mobileHint: admin?.mobile_verified_at ? maskMobile(admin.mobile) : null,
      })).catch(() => null)
      mobiles.set(key, m ?? { needsMobile: true, mobileHint: null })
    }

  // The admin panel each certificate opens: a store's own admin.<domain> once its bought domain is live, else
  // admin-<slug>.<root>; the platform's certificates open admin.<root>.
  const tenantIds = [...new Set((rows as any[]).map(r => r.tenant_id).filter(Boolean))]
  const hosts = new Map<string, string>()
  const zones = new Map<string, string>()
  if (tenantIds.length) {
    const { rows: tenants } = await controlPlanePool().query(
      `SELECT t.id::text, t.slug, t.time_zone,
              (SELECT cd.domain FROM tenant_custom_domains cd
                WHERE cd.tenant_id = t.id AND cd.domain LIKE 'admin.%' AND cd.status = 'verified'
                ORDER BY cd.created_at LIMIT 1) AS admin_domain
         FROM tenants t WHERE t.id = ANY($1::uuid[])`,
      [tenantIds]
    )
    for (const t of tenants) {
      hosts.set(t.id, t.admin_domain || `admin-${t.slug}.${ROOT_DOMAIN}`)
      if (t.time_zone) zones.set(t.id, t.time_zone)
    }
  }

  const now = Date.now()
  const certs = rows.map((r: any) => {
    const expired = new Date(r.expires_at).getTime() <= now
    const status = r.revoked_at ? 'revoked' : expired ? 'expired' : r.downloaded_at ? 'downloaded' : 'available'
    return {
      serial: r.serial,
      commonName: r.common_name,
      label: r.label ?? null,
      role: r.role,
      storeName: r.store_name,
      adminHost: r.role === 'controller' ? controllerHost() : r.tenant_id ? hosts.get(r.tenant_id) ?? null : platformAdminHost(),
      isController: r.role === 'controller',
      expiresAt: r.expires_at,
      downloadedAt: r.downloaded_at,
      // A store's certificate is dated on its clock; Jeffi's own read on Indian time.
      timeZone: r.tenant_id ? zones.get(r.tenant_id) ?? null : null,
      status,
      needsMobile: status === 'available' && r.role !== 'controller' && !!mobiles.get(r.tenant_id ?? 'platform')?.needsMobile,
      mobileHint: mobiles.get(r.tenant_id ?? 'platform')?.mobileHint ?? null,
    }
  })

  return NextResponse.json({ email: session.email, name: session.name, certs })
}

function controllerHost(): string {
  try {
    if (process.env.CONTROLLER_PUBLIC_URL) return new URL(process.env.CONTROLLER_PUBLIC_URL).host
  } catch {}
  return `controller.${ROOT_DOMAIN}`
}

function platformAdminHost(): string {
  try {
    if (process.env.ADMIN_BASE_URL) return new URL(process.env.ADMIN_BASE_URL).host
  } catch {}
  return `admin.${ROOT_DOMAIN}`
}
