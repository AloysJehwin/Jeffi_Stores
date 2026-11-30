import 'server-only'
import { controlPlanePool, lookupTenantContextById } from '@/lib/tenant-registry'
import { queryOne } from '@/lib/shared/db'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { platformBrandName } from '@/lib/catalog/brand'
import { activeAdminByEmail, type AdminMobileRow, type AdminStore } from '@/lib/auth/admin-mobile'

// The certificate portal asks for a verified mobile number before the first download. A certificate
// belongs to one store (or the platform), so the admin and its number are read in that store.

export const certNeedsMobileCheck = () => process.env.CERTPORTAL_REQUIRE_MOBILE !== 'false'

export interface CertStore {
  store: AdminStore
  storeName: string
  admin: AdminMobileRow | null
}

/** Runs fn inside the store a certificate belongs to, with the active admin for the signed-in email. */
export async function inCertStore<T>(tenantId: string | null, storeName: string | null, email: string, fn: (c: CertStore) => Promise<T>): Promise<T | null> {
  const run = async () => fn({ store: tenantId, storeName: storeName || platformBrandName(), admin: await activeAdminByEmail(email) })
  if (!tenantId) return run()
  const ctx = await lookupTenantContextById(tenantId)
  return ctx ? runWithTenantContext(ctx, run) : null
}

/** The signed-in admin's certificate by serial, if it can still be downloaded. */
export async function downloadableCert(serial: string, email: string) {
  const { rows } = await controlPlanePool().query(
    `SELECT tenant_id::text, store_name, role FROM portal_certs
      WHERE serial = $1 AND lower(issued_to) = lower($2) AND revoked_at IS NULL AND expires_at > now() AND downloaded_at IS NULL`,
    [serial, email]
  )
  return (rows[0] as { tenant_id: string | null; store_name: string | null; role: string | null } | undefined) ?? null
}

/** Controller certificates (tenant_id NULL, role 'controller') belong to a controller member, not an admin: no mobile step. */
export const isControllerCert = (c: { role: string | null } | null | undefined) => c?.role === 'controller'

/** A controller certificate may only be downloaded by a member who can still sign in: active or onboarding, access not ended. */
export async function activeControllerMember(email: string): Promise<boolean> {
  const row = await queryOne(
    `SELECT 1 FROM controller_users
      WHERE lower(email) = lower($1) AND status IN ('active', 'onboarding') AND removed_at IS NULL AND suspended_at IS NULL
        AND (access_expires_at IS NULL OR access_expires_at > now())`,
    [email]
  )
  return !!row
}
