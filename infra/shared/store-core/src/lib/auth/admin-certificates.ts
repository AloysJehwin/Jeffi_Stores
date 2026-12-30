import 'server-only'
import crypto from 'crypto'
import { query } from '@/lib/shared/db'
import { isPlatformOwner } from '@/lib/auth/scopes'
import { generateClientCertificate } from '@/lib/tenancy/certificates'
import { issueTenantAdminCert, revokeTenantAdminCert } from '@/lib/tenancy/tenant-ca'
import { recordPortalCert, revokePortalCerts } from '@/lib/tenancy/portal-certs'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { platformBrandName } from '@/lib/catalog/brand'

// A member may hold several live certificates, one per device (laptop, phone). Each is issued, labelled and revoked
// on its own; the sign-in gate (admin-identity.ts) accepts any live one of theirs.

export const CERT_LABEL_MAX = 40
export const MAX_LIVE_CERTS = 5

/** The device label, trimmed, or null when empty, too long or not plain text. */
export function certLabel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const v = raw.trim().replace(/\s+/g, ' ')
  if (!v || v.length > CERT_LABEL_MAX || /[<>\u0000-\u001f]/.test(v)) return null
  return v
}

export interface IssuedAdminCert {
  id: string | null
  serialNumber: string
  commonName: string
  expiresAt: Date
  downloadToken: string
  p12Buffer: Buffer
  p12Password: string
}

/**
 * Issue a certificate to an admin and record it here and in the portal registry, where they download it once.
 * The caller sends the invite mail.
 */
export async function issueAdminCertificate(opts: { adminId: string; email: string; role: string; label?: string | null }): Promise<IssuedAdminCert> {
  // CN is the admin's email, sanitised for x509.
  const commonName = opts.email.replace(/[^a-zA-Z0-9._@-]/g, '_')

  // Issue from the RIGHT CA: on a tenant admin host nginx validates client certs against that tenant's OWN CA, so a
  // platform-CA cert would never authenticate. Platform host: platform CA. The tenant issuer has no downloadToken.
  const tenant = await resolveTenant().catch(() => null)
  let cert: Omit<IssuedAdminCert, 'id' | 'commonName'>
  if (tenant?.tenantId) {
    const c = await issueTenantAdminCert({ tenantId: tenant.tenantId, slug: tenant.slug, commonName, issuedTo: opts.email })
    cert = { serialNumber: c.serial, expiresAt: c.expiresAt, downloadToken: crypto.randomUUID(), p12Buffer: c.p12Buffer, p12Password: c.p12Password }
  } else {
    cert = await generateClientCertificate(commonName, opts.adminId)
  }

  const label = opts.label || null
  const values = [opts.adminId, cert.serialNumber, commonName, cert.expiresAt, cert.downloadToken, cert.p12Buffer, cert.p12Password]
  const inserted = await query<{ id: string }>(
    label
      ? `INSERT INTO admin_certificates (admin_id, serial_number, common_name, expires_at, download_token, p12_data, p12_password, label)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`
      : `INSERT INTO admin_certificates (admin_id, serial_number, common_name, expires_at, download_token, p12_data, p12_password)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    label ? [...values, label] : values
  )

  await recordPortalCert({
    tenantId: tenant?.tenantId ?? null,
    serial: cert.serialNumber,
    commonName,
    issuedTo: opts.email,
    role: opts.role,
    storeName: tenant?.displayName ?? platformBrandName(),
    p12Buffer: cert.p12Buffer,
    p12Password: cert.p12Password,
    expiresAt: cert.expiresAt,
    downloadToken: cert.downloadToken,
    label,
  })

  return { ...cert, id: inserted?.rows?.[0]?.id ?? null, commonName }
}

/** Live (not revoked, not expired) certificates an admin holds. */
export async function liveCertCount(adminId: string): Promise<number> {
  const r = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM admin_certificates WHERE admin_id = $1 AND is_revoked = false AND expires_at > now()`,
    [adminId]
  )
  return r?.rows?.[0]?.n ?? 0
}

export type RevokeCertResult = { ok: true; serial: string } | { ok: false; reason: 'not_found' | 'last_owner_cert' }

/** Revoke one of an admin's certificates here, in the portal registry and, on a store, in its CA registry. */
export async function revokeAdminCertificate(adminId: string, certId: string, revokedBy: string): Promise<RevokeCertResult> {
  const found = await query<{ serial_number: string; is_revoked: boolean; role: string; live_others: number }>(
    `SELECT ac.serial_number, ac.is_revoked, a.role,
            (SELECT count(*)::int FROM admin_certificates o
              WHERE o.admin_id = ac.admin_id AND o.id <> ac.id AND o.is_revoked = false AND o.expires_at > now()) AS live_others
       FROM admin_certificates ac
       JOIN admins a ON a.id = ac.admin_id
      WHERE ac.id = $1 AND ac.admin_id = $2`,
    [certId, adminId]
  )
  const row = found?.rows?.[0]
  if (!row) return { ok: false, reason: 'not_found' }
  // An owner keeps their last live certificate, so they cannot lock themselves out of the panel.
  if (!row.is_revoked && isPlatformOwner(row.role) && row.live_others === 0) return { ok: false, reason: 'last_owner_cert' }

  await query(`UPDATE admin_certificates SET is_revoked = true, revoked_at = now() WHERE id = $1 AND is_revoked = false`, [certId])
  await revokePortalCerts([row.serial_number])
  const tenant = await resolveTenant().catch(() => null)
  if (tenant?.tenantId) {
    // The store host checks this registry on every request, so the device is refused at once.
    await revokeTenantAdminCert(row.serial_number, revokedBy).catch(err => console.warn('[admin-certs] store CA revoke failed', (err as Error)?.message))
  }
  return { ok: true, serial: row.serial_number }
}

/**
 * Sessions do not record which certificate opened them, so a revoke signs the member out everywhere; their other
 * devices sign in again with their own certificates. `keepSessionId` spares the caller's own session.
 */
export async function signOutAdminSessions(adminId: string, keepSessionId?: string | null): Promise<number> {
  const { revokeAllForPrincipal, revokeSessionById } = await import('@/lib/auth/auth-sessions')
  if (!keepSessionId) return revokeAllForPrincipal('admin', adminId)
  const r = await query<{ id: string }>(
    `SELECT id::text FROM auth_sessions WHERE principal_type = 'admin' AND principal_id = $1 AND revoked_at IS NULL AND id <> $2`,
    [adminId, keepSessionId]
  )
  const ids = (r?.rows || []).map(s => s.id)
  for (const id of ids) await revokeSessionById(id, 'revoked')
  return ids.length
}
